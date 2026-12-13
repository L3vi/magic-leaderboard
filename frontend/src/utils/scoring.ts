const placePoints = (place: number): number =>
  place === 1 ? 4 : place === 2 ? 3 : place === 3 ? 2 : 1;

/**
 * Points for a finish. 1st = 4, 2nd = 3, 3rd = 2, 4th+ = 1, and players who
 * tie split the points of the places they take up: two tied for 2nd cover 2nd
 * and 3rd, so each gets (3 + 2) / 2 = 2.5.
 *
 * Ties are stored competition-style (1, 2, 2, 4), so a tie at `placement`
 * covers `placement` through `placement + tied - 1`.
 */
export function scorePlacement(placement: number, gamePlacements: readonly number[]): number {
  const tied = Math.max(1, gamePlacements.filter((p) => p === placement).length);
  let sum = 0;
  for (let i = 0; i < tied; i++) sum += placePoints(placement + i);
  return sum / tied;
}

// Split ties produce thirds, so totals are shown to one decimal when needed.
export function formatPoints(points: number): string {
  const rounded = Math.round(points * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}
