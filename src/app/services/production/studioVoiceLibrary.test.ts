import { describe, expect, test } from "bun:test";
import {
  decodeAudioDataUrl, persistStudioVoiceToLibrary, voiceLibraryStoragePath,
  type VoiceLibraryDeps,
} from "./studioVoiceLibrary";

const mp3 = `data:audio/mpeg;base64,${btoa("fake-mp3-bytes")}`;

function fakeDeps(over: Partial<VoiceLibraryDeps> = {}) {
  const calls: Record<string, unknown>[] = [];
  const deps: VoiceLibraryDeps = {
    upload: async (path, blob, mime) => { calls.push({ upload: path, size: blob.size, mime }); return true; },
    sign: async (path) => `https://signed.example/${path}`,
    createAsset: async (values) => { calls.push({ asset: values }); return true; },
    ...over,
  };
  return { deps, calls };
}

describe("voice Library persistence", () => {
  test("storage path is brand-scoped under voice/", () => {
    expect(voiceLibraryStoragePath("brand-1", "hello", 123))
      .toMatch(/^brands\/brand-1\/voice\/voice-123-[0-9a-f]+\.mp3$/);
  });
  test("decodes a base64 audio data URL, rejects junk", () => {
    const decoded = decodeAudioDataUrl(mp3);
    expect(decoded?.mimeType).toBe("audio/mpeg");
    expect(decoded?.bytes.length).toBe("fake-mp3-bytes".length);
    expect(decodeAudioDataUrl("https://example.com/a.mp3")).toBeNull();
    expect(decodeAudioDataUrl("data:audio/mpeg,not-base64")).toBeNull();
    expect(decodeAudioDataUrl("")).toBeNull();
  });
  test("uploads bytes and records a media_assets row keyed by brand", async () => {
    const { deps, calls } = fakeDeps();
    const saved = await persistStudioVoiceToLibrary({
      audioUrl: mp3, brandId: "brand-1", script: "Welcome to Spark",
      providerId: "elevenlabs", modelId: "eleven_multilingual_v2",
      nowMs: 123, deps,
    });
    expect(saved?.storagePath).toMatch(/^brands\/brand-1\/voice\//);
    expect(saved?.signedUrl).toContain(saved!.storagePath);
    const asset = calls.find((c) => c.asset)?.asset as Record<string, unknown>;
    expect(asset.asset_type).toBe("audio");
    expect(asset.brand_id).toBe("brand-1");
    expect(asset.storage_path).toBe(saved!.storagePath);
    expect(asset.source_prompt).toBe("Welcome to Spark");
  });
  test("no brand, upload failure or row failure returns null, never throws", async () => {
    const { deps } = fakeDeps();
    expect(await persistStudioVoiceToLibrary({
      audioUrl: mp3, brandId: null, script: "x",
      providerId: "elevenlabs", modelId: "m", deps,
    })).toBeNull();
    const badUpload = fakeDeps({ upload: async () => false });
    expect(await persistStudioVoiceToLibrary({
      audioUrl: mp3, brandId: "b", script: "x",
      providerId: "elevenlabs", modelId: "m", deps: badUpload.deps,
    })).toBeNull();
    const badRow = fakeDeps({ createAsset: async () => false });
    expect(await persistStudioVoiceToLibrary({
      audioUrl: mp3, brandId: "b", script: "x",
      providerId: "elevenlabs", modelId: "m", deps: badRow.deps,
    })).toBeNull();
  });
});
