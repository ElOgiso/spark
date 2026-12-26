/**
 * Library persistence for a finished inline voiceover. The provider
 * transport returns a data URL that dies with the chat card, so after
 * settle the audio bytes are uploaded to the existing "Spark" storage
 * bucket under the brand (same client-upload pattern as character
 * sheets / location plates in workspaceSync) and recorded in
 * media_assets via createProductionAsset (uploaded_by = brandId, the
 * key listMediaAssetsByBrandId reads). Never throws: generation is
 * already paid for, so a save failure returns null and the card says
 * so honestly instead of failing the result.
 */

function promptKey(prompt: string): string {
  let h = 0;
  for (let i = 0; i < prompt.length; i++) h = (h * 31 + prompt.charCodeAt(i)) >>> 0;
  return h.toString(16);
}

export function voiceLibraryStoragePath(brandId: string, script: string, nowMs: number): string {
  return `brands/${brandId}/voice/voice-${nowMs}-${promptKey(script)}.mp3`;
}

export function decodeAudioDataUrl(
  url: string,
): { mimeType: string; bytes: Uint8Array } | null {
  const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec((url || "").trim());
  if (!match || !match[2]) return null;
  try {
    const binary = atob(match[3]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    if (!bytes.length) return null;
    return { mimeType: match[1] || "audio/mpeg", bytes };
  } catch {
    return null;
  }
}

export interface VoiceLibraryDeps {
  upload: (storagePath: string, blob: Blob, mimeType: string) => Promise<boolean>;
  sign: (storagePath: string) => Promise<string | null>;
  createAsset: (values: Record<string, unknown>) => Promise<boolean>;
}

async function defaultVoiceLibraryDeps(): Promise<VoiceLibraryDeps | null> {
  const { getSupabaseClient } = await import("../../backend/supabaseClient");
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  return {
    upload: async (storagePath, blob, mimeType) => {
      const { error } = await supabase.storage
        .from("Spark")
        .upload(storagePath, blob, { contentType: mimeType, upsert: false });
      if (error) console.warn("[studioVoiceSubmit] Library upload notice:", error);
      return !error;
    },
    sign: async (storagePath) => {
      const { data, error } = await supabase.storage
        .from("Spark")
        .createSignedUrl(storagePath, 60 * 60 * 24 * 7);
      return error ? null : data?.signedUrl || null;
    },
    createAsset: async (values) => {
      const { createProductionAsset } = await import(
        "../../backend/repositories/productionAssetRepository");
      const result = await createProductionAsset(values as never);
      if (result?.error) {
        console.warn("[studioVoiceSubmit] Library asset row notice:", result.error);
      }
      return !result?.error;
    },
  };
}

export async function persistStudioVoiceToLibrary(params: {
  audioUrl: string;
  brandId?: string | null;
  script: string;
  providerId: string;
  modelId: string;
  nowMs?: number;
  deps?: VoiceLibraryDeps;
}): Promise<{ storagePath: string; signedUrl: string | null } | null> {
  try {
    if (!params.brandId || !params.audioUrl?.trim()) return null;
    const decoded = decodeAudioDataUrl(params.audioUrl);
    let blob: Blob;
    let mimeType: string;
    if (decoded) {
      mimeType = decoded.mimeType;
      blob = new Blob([decoded.bytes as BlobPart], { type: mimeType });
    } else if (/^https?:\/\//.test(params.audioUrl)) {
      const res = await fetch(params.audioUrl);
      if (!res.ok) return null;
      blob = await res.blob();
      mimeType = blob.type || "audio/mpeg";
    } else {
      return null;
    }
    if (!blob.size) return null;
    const deps = params.deps || (await defaultVoiceLibraryDeps());
    if (!deps) return null;
    const storagePath = voiceLibraryStoragePath(
      params.brandId, params.script, params.nowMs ?? Date.now());
    if (!(await deps.upload(storagePath, blob, mimeType))) return null;
    const signedUrl = await deps.sign(storagePath);
    const recorded = await deps.createAsset({
      storage_bucket: "Spark",
      storage_path: storagePath,
      public_url: signedUrl,
      asset_type: "audio",
      mime_type: mimeType,
      source_prompt: params.script.slice(0, 500),
      source_tool: `${params.providerId} · ${params.modelId}`,
      brand_id: params.brandId,
    });
    if (!recorded) return null;
    return { storagePath, signedUrl };
  } catch (err) {
    console.warn("[studioVoiceSubmit] Library save notice:", err);
    return null;
  }
}
