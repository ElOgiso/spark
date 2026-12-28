import { test } from "node:test";
import assert from "node:assert/strict";
import {
  effectiveBrandFilterId,
  isOtherBrandSelection,
  productionSectionVisibility,
  visionBrandLabels,
} from "./visionBrandLabels.ts";

const labels = (brands: Parameters<typeof visionBrandLabels>[0]) =>
  visionBrandLabels(brands).map((e) => e.label);

test("unique names stay plain, whitespace normalised", () => {
  assert.deepEqual(
    labels([
      { id: "a1", name: "  ElOgiso  Art " },
      { id: "b2", name: "Build with Maurice" },
    ]),
    ["ElOgiso Art", "Build with Maurice"],
  );
});

test("same-name workspaces disambiguate by unique niche, case-insensitively", () => {
  const entries = visionBrandLabels([
    { id: "1111aaaa", name: "Spark", niche: "Fashion" },
    { id: "2222bbbb", name: " spark ", niche: "Music" },
    { id: "3333cccc", name: "Other" },
  ]);
  assert.deepEqual(
    entries.map((e) => e.label),
    ["Spark · Fashion", "spark · Music", "Other"],
  );
  assert.deepEqual(
    entries.map((e) => e.duplicateName),
    [true, true, false],
  );
});

test("same name and same niche falls back to a stable id suffix", () => {
  const a = { id: "brand-0000-ab12", name: "Spark", niche: "Fashion" };
  const b = { id: "brand-9999-cd34", name: "Spark", niche: "Fashion" };
  assert.deepEqual(labels([a, b]), ["Spark · #ab12", "Spark · #cd34"]);
  // Stable under reordering and under removal of the sibling: no renumbering.
  assert.deepEqual(labels([b, a]), ["Spark · #cd34", "Spark · #ab12"]);
  assert.deepEqual(labels([a]), ["Spark"]);
});

test("archetype is used when niche is missing; long descriptors are capped", () => {
  const [first, second] = labels([
    { id: "x1", name: "Studio", archetype: "Creator" },
    {
      id: "x2",
      name: "Studio",
      niche: "A very long niche description that keeps going and going",
    },
  ]);
  assert.equal(first, "Studio · Creator");
  assert.ok(second.startsWith("Studio · A very long niche"));
  assert.ok(second.length <= "Studio · ".length + 32);
});

test("colliding id suffixes extend until labels are distinct", () => {
  const result = labels([
    { id: "aa11-ab12", name: "Spark" },
    { id: "bb22-ab12", name: "Spark" },
  ]);
  assert.equal(new Set(result).size, 2);
  assert.deepEqual(result, ["Spark · #11ab12", "Spark · #22ab12"]);
});

test("a disambiguated label colliding with a plain name is extended", () => {
  const result = labels([
    { id: "id-0001", name: "Foo", niche: "Bar" },
    { id: "id-0002", name: "Foo", niche: "Baz" },
    { id: "id-0003", name: "Foo · Bar" },
  ]);
  assert.equal(new Set(result.map((l) => l.toLowerCase())).size, 3);
});

test("missing names and duplicate id rows are handled", () => {
  const entries = visionBrandLabels([
    { id: "same-id", name: "" },
    { id: "same-id", name: "Listed twice" },
    { id: "other-id", name: null },
  ]);
  assert.equal(entries.length, 2);
  assert.equal(new Set(entries.map((e) => e.label)).size, 2);
  assert.ok(entries.every((e) => e.label.startsWith("Brand")));
});

test("selection is by brand id, never by shared name", () => {
  const brands = [
    { id: "current-id", name: "Spark" },
    { id: "sibling-id", name: "Spark" },
  ];
  assert.equal(effectiveBrandFilterId("sibling-id", brands), "sibling-id");
  assert.equal(isOtherBrandSelection("sibling-id", "current-id"), true);
  assert.equal(isOtherBrandSelection("current-id", "current-id"), false);
  assert.equal(isOtherBrandSelection(null, "current-id"), false);
  // A name is not a valid selection, and a stale id falls back to All.
  assert.equal(effectiveBrandFilterId("Spark", brands), null);
  assert.equal(effectiveBrandFilterId("deleted-id", brands), null);
  assert.equal(effectiveBrandFilterId(null, brands), null);
});

test("empty production sections hide only when truly empty", () => {
  assert.deepEqual(
    productionSectionVisibility({ ready: true, running: 0, needs: 2, rest: 0 }),
    {
      showLoading: false,
      showRunning: false,
      showNeeds: true,
      showRest: false,
      showOverallEmpty: false,
    },
  );
  assert.deepEqual(
    productionSectionVisibility({ ready: true, running: 0, needs: 0, rest: 0 }),
    {
      showLoading: false,
      showRunning: false,
      showNeeds: false,
      showRest: false,
      showOverallEmpty: true,
    },
  );
});

test("while loading, sections are unknown, not empty", () => {
  assert.deepEqual(
    productionSectionVisibility({ ready: false, running: 0, needs: 0, rest: 0 }),
    {
      showLoading: true,
      showRunning: false,
      showNeeds: false,
      showRest: false,
      showOverallEmpty: false,
    },
  );
});
