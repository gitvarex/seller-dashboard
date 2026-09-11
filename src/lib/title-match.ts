/**
 * Title comparison, shared by the import matcher and the cost queue.
 *
 * Kept free of database imports so client components can use it too.
 */

/**
 * A multi-item order the marketplace collapsed into one row.
 *
 * Mercari sells several listings to one buyer as "Bundle for <name>", and its
 * export carries only that title — the contents are not in the file at any
 * price. Two consequences, both handled rather than hidden:
 *
 *  - The cost entered is the *combined* cost of everything that went in, which
 *    keeps order-level profit exactly right. What is lost is per-item
 *    attribution inside the bundle, which no export can give back.
 *  - The title names the buyer, not the goods, so two bundles sharing a title
 *    are unrelated orders. They must never be merged with each other.
 */
export function isBundleTitle(title: string): boolean {
  return /^\s*bundle\b/i.test(title);
}

/** Exact-title key: the same product listed repeatedly is one question. */
export function costGroupKey(item: { itemId: string; title: string }): string {
  if (isBundleTitle(item.title)) return `bundle:${item.itemId}`;
  return `title:${normalizeTitle(item.title)}`;
}

export function normalizeTitle(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Words that say nothing about which product this is. Dropping them stops two
 * listings matching purely because both say "brand new sealed".
 */
const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'for', 'with', 'new', 'brand', 'sealed', 'in', 'of',
  'to', 'by', 'on', 'box', 'pack', 'set', 'lot', 'nib', 'nwt', 'used', 'size',
]);

export function titleTokens(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP_WORDS.has(w)),
  );
}

/**
 * Containment rather than Jaccard: a short title fully inside a long one
 * ("Kirby Air Riders" vs "Brand New Sealed Kirby Air Riders - Switch 2")
 * should score high, which Jaccard punishes for the length difference.
 */
export function titleSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared += 1;
  return shared / Math.min(a.size, b.size);
}

/**
 * Candidates that might share a cost with `target`.
 *
 * The threshold is deliberately loose, because this only ever *suggests*.
 * Tightening it to where auto-applying would be safe makes it useless: on real
 * inventory the same product in three colours scores ~0.8, and "LOT OF 5"
 * against "LOT OF 6" scores ~0.9 while costing quite different money. No
 * threshold separates "same price" from "similar words", so the seller ticks
 * the ones that actually match and nothing is applied without that.
 */
export function findSimilarTitles<T extends { key: string; title: string }>(
  target: { key: string; title: string },
  candidates: T[],
  threshold = 0.7,
): T[] {
  if (isBundleTitle(target.title)) return [];

  const targetTokens = titleTokens(target.title);
  return candidates
    .filter((c) => c.key !== target.key && !isBundleTitle(c.title))
    .map((c) => ({ c, score: titleSimilarity(targetTokens, titleTokens(c.title)) }))
    .filter(({ score }) => score >= threshold)
    .sort((x, y) => y.score - x.score)
    .map(({ c }) => c);
}
