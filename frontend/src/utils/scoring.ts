// 1st always earns 4 and last always earns 1, with the places between spread
// evenly, so every game averages 2.5 points per seat whatever its size. A
// 4-player game is the familiar 4/3/2/1.
const placePoints = (place: number, players: number): number =>
  players < 2 ? 4 : 1 + (3 * (players - place)) / (players - 1);

/**
 * Points for a finish, scaled to the number of players. Players who tie split
 * the points of the places they take up: two tied for 2nd in a 4-player game
 * cover 2nd and 3rd, so each gets (3 + 2) / 2 = 2.5.
 *
 * Ties are stored competition-style (1, 2, 2, 4), so a tie at `placement`
 * covers `placement` through `placement + tied - 1`.
 */
export function scorePlacement(placement: number, gamePlacements: readonly number[]): number {
  const players = gamePlacements.length;
  const tied = Math.max(1, gamePlacements.filter((p) => p === placement).length);
  let sum = 0;
  for (let i = 0; i < tied; i++) sum += placePoints(placement + i, players);
  return sum / tied;
}

// Split ties and scaled games produce fractions, so totals show one decimal when needed.
export function formatPoints(points: number): string {
  const rounded = Math.round(points * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

// Places are entered by hand, so "1, 1, 2" means "a tie for 1st, then the next
// player". Scoring needs the gap after a tie (1, 1, 3), so each finish becomes
// one more than the number of players who finished strictly ahead of it.
export function withGapsAfterTies<T extends { placement: number }>(players: readonly T[]): T[] {
  return players.map((p) => ({
    ...p,
    placement: 1 + players.filter((o) => o.placement < p.placement).length,
  }));
}
