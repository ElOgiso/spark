// Brand-workspace labels for the vision screens (Studio / Library / Home).
//
// Two workspaces can share one name. Selection must therefore key on the
// brand id, never the name, and same-name workspaces need labels a person
// can tell apart. Labels here are deterministic: they depend only on the
// brand's own name/niche/archetype/id, never on list order or on how many
// same-name siblings happen to sort before it, so reordering or removing
// another workspace never renumbers a label.

export type VisionBrandLike = {
  id?: string | null;
  name?: string | null;
  niche?: string | null;
  archetype?: string | null;
};

export type VisionBrandLabel<T extends VisionBrandLike> = {
  brand: T;
  id: string;
  /** Display label: the plain name when unique, disambiguated otherwise. */
  label: string;
  /** True when another workspace shares this (normalised) name. */
  duplicateName: boolean;
};

const clean = (value: string | null | undefined): string =>
  String(value ?? "").replace(/\s+/g, " ").trim();

const keyOf = (value: string): string => value.toLowerCase();

const idSuffix = (id: string, length: number): string => {
  const alnum = id.replace(/[^a-z0-9]/gi, "").toLowerCase();
  return alnum ? alnum.slice(-length) : "unknown";
};

const capDescriptor = (value: string): string =>
  value.length > 32 ? `${value.slice(0, 31).trimEnd()}…` : value;

/**
 * One label entry per workspace, in input order. Repeat rows for the same
 * brand id collapse to the first occurrence (same workspace, listed twice).
 */
export function visionBrandLabels<T extends VisionBrandLike>(
  brands: readonly T[],
): VisionBrandLabel<T>[] {
  const seenIds = new Set<string>();
  const unique: T[] = [];
  for (const brand of brands || []) {
    const id = clean(brand?.id);
    if (id) {
      if (seenIds.has(id)) continue;
      seenIds.add(id);
    }
    unique.push(brand);
  }

  const nameOf = (brand: T): string => clean(brand?.name) || "Brand";
  const nameCounts = new Map<string, number>();
  for (const brand of unique) {
    const k = keyOf(nameOf(brand));
    nameCounts.set(k, (nameCounts.get(k) || 0) + 1);
  }
  // A niche/archetype only disambiguates when it is itself unique inside
  // the same-name group; otherwise fall back to the id suffix.
  const descriptorOf = (brand: T): string =>
    capDescriptor(clean(brand?.niche) || clean(brand?.archetype));
  const descriptorCounts = new Map<string, number>();
  for (const brand of unique) {
    const descriptor = descriptorOf(brand);
    if (!descriptor) continue;
    const k = `${keyOf(nameOf(brand))}\n${keyOf(descriptor)}`;
    descriptorCounts.set(k, (descriptorCounts.get(k) || 0) + 1);
  }

  const entries = unique.map((brand) => {
    const id = clean(brand?.id);
    const name = nameOf(brand);
    const duplicateName = (nameCounts.get(keyOf(name)) || 0) > 1;
    let label = name;
    if (duplicateName) {
      const descriptor = descriptorOf(brand);
      const descriptorUnique =
        !!descriptor &&
        descriptorCounts.get(`${keyOf(name)}\n${keyOf(descriptor)}`) === 1;
      label = descriptorUnique
        ? `${name} · ${descriptor}`
        : `${name} · #${idSuffix(id, 4)}`;
    }
    return { brand, id, label, duplicateName, suffixLength: 4 };
  });

  // Final uniqueness pass: a disambiguated label can still collide with
  // another workspace's plain name ("Foo · Bar") or with a sibling whose
  // id shares the same last characters. Extend the id suffix (then append
  // one) until every label is distinct; ids differ, so this terminates.
  for (let guard = 0; guard < 64; guard++) {
    const counts = new Map<string, number>();
    for (const entry of entries) {
      const k = keyOf(entry.label);
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const colliding = entries.filter(
      (entry) => (counts.get(keyOf(entry.label)) || 0) > 1,
    );
    if (!colliding.length) break;
    for (const entry of colliding) {
      entry.suffixLength += 2;
      const suffix = `#${idSuffix(entry.id, entry.suffixLength)}`;
      entry.label = / · #[a-z0-9]+$/i.test(entry.label)
        ? entry.label.replace(/ · #[a-z0-9]+$/i, ` · ${suffix}`)
        : `${entry.label} · ${suffix}`;
    }
  }

  return entries.map(({ brand, id, label, duplicateName }) => ({
    brand,
    id,
    label,
    duplicateName,
  }));
}

/**
 * The effective Studio filter: a brand id, or null for "All brands".
 * A stale id (workspace deleted / switched account) falls back to null
 * instead of filtering on a name that no longer resolves.
 */
export function effectiveBrandFilterId(
  selectedId: string | null | undefined,
  brands: readonly VisionBrandLike[],
): string | null {
  const id = clean(selectedId);
  if (!id) return null;
  return (brands || []).some((brand) => clean(brand?.id) === id) ? id : null;
}

/** True when the filter selects a workspace other than the active one. */
export function isOtherBrandSelection(
  selectedId: string | null | undefined,
  currentBrandId: string | null | undefined,
): boolean {
  const selected = clean(selectedId);
  return !!selected && selected !== clean(currentBrandId);
}

export type ProductionSectionVisibility = {
  showLoading: boolean;
  showRunning: boolean;
  showNeeds: boolean;
  showRest: boolean;
  showOverallEmpty: boolean;
};

/**
 * Hide a production section only when it is truly empty: the workspace
 * has loaded and the section has no cards. While loading, counts are
 * unknown (cards are withheld), so show one loading state instead of
 * claiming sections are empty; when everything is empty, show a single
 * overall empty message rather than three empty sections.
 */
export function productionSectionVisibility(input: {
  ready: boolean;
  running: number;
  needs: number;
  rest: number;
}): ProductionSectionVisibility {
  const total = input.running + input.needs + input.rest;
  return {
    showLoading: !input.ready,
    showRunning: input.ready && input.running > 0,
    showNeeds: input.ready && input.needs > 0,
    showRest: input.ready && input.rest > 0,
    showOverallEmpty: input.ready && total === 0,
  };
}
