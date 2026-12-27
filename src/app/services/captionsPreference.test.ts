import test from "node:test";
import assert from "node:assert/strict";
import {
  CAPTIONS_DEFAULT_CACHE_KEY,
  cachedCaptionsDefault,
  captionsFailureMessage,
  captionsReceipt,
  parseCaptionsDefault,
} from "./captionsPreference.ts";

test("only a real boolean row counts as the saved captions default", () => {
  assert.equal(parseCaptionsDefault({ captions_default: true }), true);
  assert.equal(parseCaptionsDefault({ captions_default: false }), false);
  assert.equal(parseCaptionsDefault(null), null);
  assert.equal(parseCaptionsDefault({}), null);
  assert.equal(parseCaptionsDefault({ captions_default: "off" }), null);
});

test("assembly cache defaults on and only an explicit off turns it off", () => {
  const store = (value: string | null) => ({
    getItem: (key: string) => (key === CAPTIONS_DEFAULT_CACHE_KEY ? value : null),
  });
  assert.equal(cachedCaptionsDefault(store(null)), true);
  assert.equal(cachedCaptionsDefault(store("on")), true);
  assert.equal(cachedCaptionsDefault(store("off")), false);
  assert.equal(cachedCaptionsDefault(null), true);
  assert.equal(
    cachedCaptionsDefault({
      getItem: () => {
        throw new Error("private mode");
      },
    }),
    true,
  );
});

test("receipts say what the default covers and failures say nothing changed", () => {
  assert.match(captionsReceipt(true), /captions are on for new productions/);
  assert.match(captionsReceipt(false), /captions are off for new productions/);
  assert.match(captionsReceipt(false), /Existing productions keep theirs/);
  assert.match(captionsFailureMessage(), /nothing changed/);
});
