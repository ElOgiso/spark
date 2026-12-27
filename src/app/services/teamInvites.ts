/**
 * Team invites — backend authority for inline checklist item 6.
 *
 * Invites are email-bound rows (migration 20261227204600): the brand owner
 * creates one for an email and a role, and whoever signs in with that exact
 * email accepts it from the invite card and becomes a brand member. Spark
 * sends no email, so the receipt says the invite is waiting and the owner
 * shares Spark with them. Members read the brand, editors can update the
 * brand row; productions and publishing stay owner-only for now.
 */

export type InviteRole = "viewer" | "editor";

export interface BrandInvite {
  id: string;
  brandId: string;
  brandName?: string;
  email: string;
  role: InviteRole;
  status: string;
  expiresAt: string;
}

export type InviteResult =
  | { ok: true; invite: BrandInvite }
  | { ok: false; message: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normaliseInviteEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  return EMAIL_RE.test(email) ? email : null;
}

export function parseBrandInvite(data: unknown): BrandInvite | null {
  if (!data || typeof data !== "object") return null;
  const row = data as Record<string, unknown>;
  if (
    typeof row.id !== "string" || !row.id ||
    typeof row.brand_id !== "string" || !row.brand_id ||
    typeof row.email !== "string" || !row.email ||
    (row.role !== "viewer" && row.role !== "editor") ||
    typeof row.status !== "string" ||
    typeof row.expires_at !== "string"
  ) return null;
  return {
    id: row.id,
    brandId: row.brand_id,
    email: row.email,
    role: row.role,
    status: row.status,
    expiresAt: row.expires_at,
  };
}

export function inviteReceipt(invite: BrandInvite, brandName?: string): string {
  const where = brandName ? " to " + brandName : "";
  const until = new Date(invite.expiresAt);
  const untilText = Number.isNaN(until.getTime())
    ? ""
    : " It expires " + until.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) + ".";
  return (
    "Done — invite saved for " + invite.email + where + " as " + invite.role +
    ". Spark sends no email: share Spark with them, and when they sign in with " +
    "that email this card lets them accept." + untilText
  );
}

export function inviteFailureMessage(raw: unknown): string {
  const text = typeof raw === "string" ? raw : "";
  if (text.includes("already_invited")) return "That email already has a pending invite to this brand, so nothing changed.";
  if (text.includes("already_member")) return "That email is already a member of this brand, so nothing changed.";
  if (text.includes("own_email")) return "That is your own email. Invite someone else.";
  if (text.includes("bad_email")) return "That email does not look right. Check it and retry.";
  if (text.includes("not_brand_owner")) return "Only the brand owner can invite to it, so nobody was invited.";
  if (text.includes("invite_expired")) return "That invite has expired. Ask the owner to invite you again.";
  if (text.includes("wrong_email")) return "That invite belongs to a different email than the one you are signed in with.";
  if (text.includes("invite_not_pending")) return "That invite is no longer pending, so nothing changed.";
  return "The invite could not be saved, so nobody was invited. Please retry.";
}

async function inviteClient(): Promise<{ supabase: any; userId: string; email: string } | null> {
  const { getSupabaseClient } = await import("../backend/supabaseClient");
  const supabase: any = getSupabaseClient();
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  const userId = data?.user?.id;
  const email = typeof data?.user?.email === "string" ? data.user.email.toLowerCase() : "";
  return typeof userId === "string" && userId ? { supabase, userId, email } : null;
}

/** Brands the signed-in user owns (only owners can invite). */
export async function listOwnedBrands(): Promise<{ id: string; name: string; label: string }[]> {
  try {
    const ctx = await inviteClient();
    if (!ctx) return [];
    const { data, error } = await ctx.supabase
      .from("brands").select("id,name,created_at").eq("owner_id", ctx.userId).order("created_at");
    if (error || !Array.isArray(data)) return [];
    const rows = data.filter((b: any) => b && typeof b.id === "string")
      .map((b: any) => ({ id: b.id, name: typeof b.name === "string" && b.name ? b.name : "Your brand", created: b.created_at }));
    // Duplicate brand names (signed-in QC: four "Draft Brand") would make
    // the picker meaningless, so same-name brands carry their created date.
    const counts = new Map<string, number>();
    for (const r of rows) counts.set(r.name, (counts.get(r.name) || 0) + 1);
    return rows.map((r) => {
      const when = typeof r.created === "string" ? new Date(r.created) : null;
      const label = (counts.get(r.name) || 0) > 1 && when && !Number.isNaN(when.getTime())
        ? r.name + " · created " + when.toLocaleDateString("en-GB", { day: "numeric", month: "short" })
        : r.name;
      return { id: r.id, name: r.name, label };
    });
  } catch { return []; }
}

/** Pending invites the user sent, plus invites waiting for their email. */
export async function listBrandInvites(): Promise<{ sent: BrandInvite[]; waiting: BrandInvite[] }> {
  try {
    const ctx = await inviteClient();
    if (!ctx) return { sent: [], waiting: [] };
    const { data, error } = await ctx.supabase
      .from("brand_invites")
      .select("id,brand_id,email,role,status,expires_at,invited_by")
      .eq("status", "pending").order("created_at", { ascending: false });
    if (error || !Array.isArray(data)) return { sent: [], waiting: [] };
    const sent: BrandInvite[] = []; const waiting: BrandInvite[] = [];
    for (const row of data) {
      const invite = parseBrandInvite(row);
      if (!invite) continue;
      if ((row as any).invited_by === ctx.userId) sent.push(invite);
      else if (invite.email === ctx.email) waiting.push(invite);
    }
    if (waiting.length) {
      const { data: brands } = await ctx.supabase
        .from("brands").select("id,name").in("id", waiting.map((i) => i.brandId));
      // A pending invitee cannot read the brand yet under RLS; name stays
      // unset then and the card says "a brand" rather than inventing one.
      if (Array.isArray(brands)) for (const invite of waiting) {
        const brand = brands.find((b: any) => b?.id === invite.brandId);
        if (brand && typeof brand.name === "string") invite.brandName = brand.name;
      }
    }
    return { sent, waiting };
  } catch { return { sent: [], waiting: [] }; }
}

export async function createBrandInvite(
  brandId: string, emailInput: string, role: InviteRole,
): Promise<InviteResult> {
  const email = normaliseInviteEmail(emailInput);
  if (!email) return { ok: false, message: inviteFailureMessage("bad_email") };
  try {
    const ctx = await inviteClient();
    if (!ctx) return { ok: false, message: "Sign in first, then invite here." };
    const { data, error } = await ctx.supabase.rpc("create_brand_invite", {
      p_brand: brandId, p_email: email, p_role: role,
    });
    const invite = parseBrandInvite(data);
    if (error || !invite || invite.status !== "pending") {
      return { ok: false, message: inviteFailureMessage(error?.message) };
    }
    return { ok: true, invite };
  } catch { return { ok: false, message: inviteFailureMessage("") }; }
}

export async function acceptBrandInvite(
  inviteId: string,
): Promise<{ ok: true; role: InviteRole } | { ok: false; message: string }> {
  try {
    const ctx = await inviteClient();
    if (!ctx) return { ok: false, message: "Sign in with the invited email first." };
    const { data, error } = await ctx.supabase.rpc("accept_brand_invite", { p_invite: inviteId });
    const role = data && typeof data === "object" ? (data as any).role : null;
    if (error || (role !== "viewer" && role !== "editor")) {
      return { ok: false, message: inviteFailureMessage(error?.message) };
    }
    return { ok: true, role };
  } catch { return { ok: false, message: inviteFailureMessage("") }; }
}

export async function revokeBrandInvite(inviteId: string): Promise<boolean> {
  try {
    const ctx = await inviteClient();
    if (!ctx) return false;
    const { data, error } = await ctx.supabase
      .from("brand_invites").update({ status: "revoked" })
      .eq("id", inviteId).eq("status", "pending").select("id,status").maybeSingle();
    return !error && data?.status === "revoked";
  } catch { return false; }
}
