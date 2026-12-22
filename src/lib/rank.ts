/**
 * Fractional ordering for board cards.
 *
 * Task order is a double precision column. Dropping a card between two others
 * only needs the midpoint of its neighbours, so a move touches a single row.
 * When repeated midpoints exhaust floating point precision the affected column
 * is rebalanced back to spaced integers.
 */

export const RANK_STEP = 1024;
const MIN_GAP = 1e-6;

export function rankBetween(
  before: number | null,
  after: number | null,
): number {
  if (before === null && after === null) return RANK_STEP;
  if (before === null) return after! - RANK_STEP;
  if (after === null) return before + RANK_STEP;
  return (before + after) / 2;
}

/** True when a gap is too small to keep subdividing safely. */
export function needsRebalance(before: number | null, after: number | null) {
  if (before === null || after === null) return false;
  return after - before < MIN_GAP;
}

/** Evenly spaced ranks for a column that needs rebalancing. */
export function rebalancedRanks(count: number): number[] {
  return Array.from({ length: count }, (_, index) => (index + 1) * RANK_STEP);
}

export function ranksByPosition(ids: string[]): Map<string, number> {
  const ranks = rebalancedRanks(ids.length);
  return new Map(ids.map((id, index) => [id, ranks[index]]));
}
