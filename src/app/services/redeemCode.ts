/**
 * Coupon redemption — backend authority for inline checklist item 6.
 *
 * The focused redeem card calls redeemCouponCode, which runs the atomic
 * public.redeem_coupon RPC: validate the code, one redemption per user
 * per code, increment the counter, credit the profile and write the
 * ledger row together, or nothing. The card only ever reports what the
 * database returned; a failure changes no balance.
 */

export interface RedeemSuccess {
  amount: number;
  creditBalance: number;
}

export type RedeemResult =
  | { ok: true; value: RedeemSuccess }
  | { ok: false; message: string };

export function normalizeCouponCode(raw: string): string {
  return (raw || "").trim().toUpperCase().slice(0, 64);
}

/** Map the RPC's stable error keys to one honest sentence for the card. */
export function redeemErrorMessage(raw: unknown): string {
  const text = typeof raw === "string" ? raw : "";
  if (text.includes("already_redeemed")) return "You have already redeemed this code, so your balance is unchanged.";
  if (text.includes("expired_code")) return "That code has expired, so your balance is unchanged.";
  if (text.includes("exhausted_code")) return "That code has reached its redemption limit, so your balance is unchanged.";
  if (text.includes("inactive_code") || text.includes("invalid_code")) return "That code is not valid, so your balance is unchanged.";
  if (text.includes("not_signed_in")) return "Sign in first, then redeem your code here.";
  return "Redemption could not be completed, so your balance is unchanged. Please retry.";
}

export function parseRedeemReceipt(data: unknown): RedeemSuccess | null {
  if (!data || typeof data !== "object") return null;
  const amount = (data as { amount?: unknown }).amount;
  const creditBalance = (data as { credit_balance?: unknown }).credit_balance;
  if (typeof amount !== "number" || typeof creditBalance !== "number") return null;
  if (!Number.isFinite(amount) || !Number.isFinite(creditBalance) || amount <= 0) return null;
  return { amount, creditBalance };
}

export async function redeemCouponCode(rawCode: string): Promise<RedeemResult> {
  const code = normalizeCouponCode(rawCode);
  if (!code) return { ok: false, message: "Enter the code exactly as you received it." };
  try {
    const { getSupabaseClient } = await import("../backend/supabaseClient");
    const supabase = getSupabaseClient();
    if (!supabase) return { ok: false, message: redeemErrorMessage("") };
    const { data, error } = await (supabase as any).rpc("redeem_coupon", { p_code: code });
    if (error) return { ok: false, message: redeemErrorMessage(error.message || "") };
    const value = parseRedeemReceipt(data);
    if (!value) return { ok: false, message: redeemErrorMessage("") };
    return { ok: true, value };
  } catch {
    return { ok: false, message: redeemErrorMessage("") };
  }
}
