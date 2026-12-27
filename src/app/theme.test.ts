import { test } from "node:test";
import assert from "node:assert/strict";
import { applyTheme, getStoredTheme, THEME_KEY, THEME_RELEASE_KEY } from "./theme";

function installBrowser(storage: Map<string, string>, opts: { dropWrites?: boolean; throwOnWrite?: boolean } = {}) {
  const classes = new Set<string>();
  const g = globalThis as any;
  g.window = { dispatchEvent: () => true };
  g.document = {
    documentElement: {
      classList: {
        add: (...c: string[]) => c.forEach((x) => classes.add(x)),
        remove: (...c: string[]) => c.forEach((x) => classes.delete(x)),
        contains: (c: string) => classes.has(c),
      },
    },
  };
  g.localStorage = {
    getItem: (k: string) => (storage.has(k) ? storage.get(k)! : null),
    setItem: (k: string, v: string) => {
      if (opts.throwOnWrite) throw new Error("quota");
      if (!opts.dropWrites) storage.set(k, v);
    },
  };
  g.Event = class { constructor(public type: string) {} };
  return classes;
}

test("applyTheme returns true only when the preference reads back saved", () => {
  const storage = new Map<string, string>();
  const classes = installBrowser(storage);
  assert.equal(applyTheme("slate"), true);
  assert.equal(storage.get(THEME_KEY), "slate");
  assert.equal(storage.get(THEME_RELEASE_KEY), "1");
  assert.equal(classes.has("theme-slate"), true);
  assert.equal(getStoredTheme(), "slate");
});

test("applyTheme returns false when storage silently drops the write", () => {
  const storage = new Map<string, string>();
  installBrowser(storage, { dropWrites: true });
  assert.equal(applyTheme("light"), false);
});

test("applyTheme returns false when storage throws", () => {
  const storage = new Map<string, string>();
  installBrowser(storage, { throwOnWrite: true });
  assert.equal(applyTheme("violet"), false);
});
