import type { Game, Player } from "../types";
import { calculatePlayerScores, scorePlacement } from "../services/dataService";

export interface AwardWinner {
  name: string;
  games: number;
}

export interface ChampionAward {
  winners: (AwardWinner & { weightedAverage: number; wins: number })[];
}

export interface TargetedAward {
  winners: (AwardWinner & { lastPlaces: number })[];
}

// Ranked the same way as the Players tab's default sort, so the champion is
// always whoever sits on top of that board. Ties at two decimals share it.
export function computeChampion(players: Player[], games: Game[]): ChampionAward | null {
  const wins: Record<string, number> = {};
  games.forEach((g) =>
    g.players.forEach((p) => {
      if (p.placement === 1) wins[p.playerId] = (wins[p.playerId] ?? 0) + 1;
    })
  );
  const ranked = calculatePlayerScores(players, games)
    .filter((p) => p.gameCount > 0)
    .sort((a, b) => b.weightedAverage - a.weightedAverage);
  if (ranked.length === 0) return null;
  const top = ranked[0].weightedAverage.toFixed(2);
  return {
    winners: ranked
      .filter((p) => p.weightedAverage.toFixed(2) === top)
      .map((p) => ({ name: p.name, games: p.gameCount, weightedAverage: p.weightedAverage, wins: wins[p.id] ?? 0 })),
  };
}

function lastPlacesById(games: Game[]): Map<string, number> {
  const lastPlaces = new Map<string, number>();
  games.forEach((g) => {
    if (g.players.length < 3) return;
    const placements = g.players.map((p) => p.placement);
    const worst = Math.max(...placements);
    if (worst === Math.min(...placements)) return;
    g.players.forEach((p) => {
      if (p.placement === worst) lastPlaces.set(p.playerId, (lastPlaces.get(p.playerId) ?? 0) + 1);
    });
  });
  return lastPlaces;
}

// Last place = the game's highest placement number, so players tied at the
// bottom all count. 2-player games are skipped (losing a duel isn't being
// ganged up on), as are games where everyone tied.
export function computeMostTargeted(players: Player[], games: Game[]): TargetedAward | null {
  const names = new Map(players.map((p) => [p.id, p.name]));
  const lastPlaces = lastPlacesById(games);
  const played: Record<string, number> = {};
  games.forEach((g) => g.players.forEach((p) => (played[p.playerId] = (played[p.playerId] ?? 0) + 1)));
  const counted = [...lastPlaces].filter(([id]) => names.has(id));
  if (counted.length === 0) return null;
  const most = Math.max(...counted.map(([, n]) => n));
  return {
    winners: counted
      .filter(([, n]) => n === most)
      .map(([id, n]) => ({ name: names.get(id)!, lastPlaces: n, games: played[id] ?? 0 }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export interface Superlative {
  winners: string[];
  detail: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function leaders(values: Map<string, number>, names: Map<string, string>, min: number): string[] {
  const eligible = [...values].filter(([id, v]) => v >= min && names.has(id));
  if (eligible.length === 0) return [];
  const best = Math.max(...eligible.map(([, v]) => v));
  return eligible
    .filter(([, v]) => v === best)
    .map(([id]) => names.get(id)!)
    .sort((a, b) => a.localeCompare(b));
}

// Each player's results in the order the games were played.
function historyByPlayer(games: Game[]): Map<string, { placement: number; points: number }[]> {
  const sorted = [...games].sort((a, b) => a.dateCreated.localeCompare(b.dateCreated));
  const hist = new Map<string, { placement: number; points: number }[]>();
  sorted.forEach((g) => {
    const gamePlacements = g.players.map((p) => p.placement);
    g.players.forEach((p) => {
      if (!hist.has(p.playerId)) hist.set(p.playerId, []);
      hist.get(p.playerId)!.push({ placement: p.placement, points: scorePlacement(p.placement, gamePlacements) });
    });
  });
  return hist;
}

export function computeKingslayer(players: Player[], games: Game[], championNames: string[]): Superlative | null {
  const names = new Map(players.map((p) => [p.id, p.name]));
  const championIds = new Set(players.filter((p) => championNames.includes(p.name)).map((p) => p.id));
  if (championIds.size === 0) return null;
  const beats = new Map<string, number>();
  games.forEach((g) => {
    const champs = g.players.filter((p) => championIds.has(p.playerId));
    g.players.forEach((p) => {
      if (champs.some((c) => c.playerId !== p.playerId && p.placement < c.placement)) {
        beats.set(p.playerId, (beats.get(p.playerId) ?? 0) + 1);
      }
    });
  });
  const winners = leaders(beats, names, 1);
  if (winners.length === 0) return null;
  const n = beats.get(players.find((p) => p.name === winners[0])!.id)!;
  return { winners, detail: `Beat the champion ${plural(n, "time")}${winners.length > 1 ? " each" : ""}` };
}

export function computeBridesmaid(players: Player[], games: Game[]): Superlative | null {
  const names = new Map(players.map((p) => [p.id, p.name]));
  const seconds = new Map<string, number>();
  games.forEach((g) =>
    g.players.forEach((p) => {
      if (p.placement === 2) seconds.set(p.playerId, (seconds.get(p.playerId) ?? 0) + 1);
    })
  );
  const winners = leaders(seconds, names, 1);
  if (winners.length === 0) return null;
  const n = seconds.get(players.find((p) => p.name === winners[0])!.id)!;
  return { winners, detail: `Second place ${plural(n, "time")}${winners.length > 1 ? " each" : ""}` };
}

export function computeHotStreak(players: Player[], games: Game[]): Superlative | null {
  const names = new Map(players.map((p) => [p.id, p.name]));
  const streaks = new Map<string, number>();
  historyByPlayer(games).forEach((results, id) => {
    let best = 0;
    let run = 0;
    results.forEach((r) => {
      run = r.placement === 1 ? run + 1 : 0;
      best = Math.max(best, run);
    });
    streaks.set(id, best);
  });
  // One win isn't a streak.
  const winners = leaders(streaks, names, 2);
  if (winners.length === 0) return null;
  const n = streaks.get(players.find((p) => p.name === winners[0])!.id)!;
  return { winners, detail: `${n} wins in a row` };
}

// Average points over the second half of a player's games minus the first
// half. Needs enough games that a half isn't one or two results.
const COMEBACK_MIN_GAMES = 6;

export function computeComebackKid(players: Player[], games: Game[]): Superlative | null {
  const names = new Map(players.map((p) => [p.id, p.name]));
  const halves = new Map<string, { before: number; after: number }>();
  historyByPlayer(games).forEach((results, id) => {
    if (results.length < COMEBACK_MIN_GAMES) return;
    const mid = Math.floor(results.length / 2);
    const avg = (xs: { points: number }[]) => xs.reduce((s, x) => s + x.points, 0) / xs.length;
    halves.set(id, { before: avg(results.slice(0, mid)), after: avg(results.slice(mid)) });
  });
  // Rounded so players who look equal on screen share it.
  const gains = new Map([...halves].map(([id, h]) => [id, Math.round((h.after - h.before) * 100)]));
  const winners = leaders(gains, names, 1);
  if (winners.length === 0) return null;
  const h = halves.get(players.find((p) => p.name === winners[0])!.id)!;
  return {
    winners,
    detail: `${h.before.toFixed(2)} → ${h.after.toFixed(2)} points per game${winners.length > 1 ? " (tied)" : ""}`,
  };
}

// ---------------------------------------------------------------------------
// Milestones: lighter records shown below the awards.

const deckName = (commander: string | string[]) =>
  (Array.isArray(commander) ? [...commander].sort() : [commander]).join(" // ");

function winnerDetail(
  values: Map<string, number>,
  players: Player[],
  min: number,
  describe: (value: number, id: string, tied: boolean) => string
): Superlative | null {
  const names = new Map(players.map((p) => [p.id, p.name]));
  const winners = leaders(values, names, min);
  if (winners.length === 0) return null;
  const id = players.find((p) => p.name === winners[0])!.id;
  return { winners, detail: describe(values.get(id)!, id, winners.length > 1) };
}

export function computeMostWins(players: Player[], games: Game[]): Superlative | null {
  const wins = new Map<string, number>();
  games.forEach((g) => g.players.forEach((p) => p.placement === 1 && wins.set(p.playerId, (wins.get(p.playerId) ?? 0) + 1)));
  return winnerDetail(wins, players, 1, (n, _, tied) => `${plural(n, "win")}${tied ? " each" : ""}`);
}

export function computeIronPlayer(players: Player[], games: Game[]): Superlative | null {
  const played = new Map<string, number>();
  games.forEach((g) => g.players.forEach((p) => played.set(p.playerId, (played.get(p.playerId) ?? 0) + 1)));
  return winnerDetail(played, players, 1, (n, _, tied) => `${plural(n, "game")} played${tied ? " each" : ""}`);
}

export function computeDeckTinkerer(players: Player[], games: Game[]): Superlative | null {
  const decks = new Map<string, Set<string>>();
  games.forEach((g) =>
    g.players.forEach((p) => {
      if (!decks.has(p.playerId)) decks.set(p.playerId, new Set());
      decks.get(p.playerId)!.add(deckName(p.commander));
    })
  );
  const counts = new Map([...decks].map(([id, d]) => [id, d.size]));
  return winnerDetail(counts, players, 2, (n, _, tied) => `${n} different decks${tied ? " each" : ""}`);
}

// Same deck the most times. Needs a few games so one repeat doesn't win it.
export function computeLoyalist(players: Player[], games: Game[]): Superlative | null {
  const byDeck = new Map<string, Map<string, number>>();
  games.forEach((g) =>
    g.players.forEach((p) => {
      if (!byDeck.has(p.playerId)) byDeck.set(p.playerId, new Map());
      const d = byDeck.get(p.playerId)!;
      const name = deckName(p.commander);
      d.set(name, (d.get(name) ?? 0) + 1);
    })
  );
  const top = new Map([...byDeck].map(([id, d]) => [id, [...d].sort((a, b) => b[1] - a[1])[0]] as const));
  const counts = new Map([...top].map(([id, [, n]]) => [id, n]));
  return winnerDetail(counts, players, 3, (n, id, tied) =>
    tied ? `${n} games on one deck each` : `${n} games with ${top.get(id)![0]}`
  );
}

// Fewest swings between first and last. Spread is the standard deviation of
// their finishes, so it needs a real sample.
const CONSISTENT_MIN_GAMES = 6;

export function computeMrConsistent(players: Player[], games: Game[]): Superlative | null {
  const spread = new Map<string, number>();
  const average = new Map<string, number>();
  historyByPlayer(games).forEach((history, id) => {
    if (history.length < CONSISTENT_MIN_GAMES) return;
    const placements = history.map((h) => h.placement);
    const mean = placements.reduce((s, x) => s + x, 0) / placements.length;
    const sd = Math.sqrt(placements.reduce((s, x) => s + (x - mean) ** 2, 0) / placements.length);
    average.set(id, mean);
    // Negated so the smallest spread is the "most"; rounded so equal-looking ties share it.
    spread.set(id, -Math.round(sd * 100));
  });
  return winnerDetail(spread, players, -Infinity, (_, id, tied) =>
    tied ? "Steadiest finishes (tied)" : `Average finish ${average.get(id)!.toFixed(1)}, rarely strays`
  );
}

// All or nothing: lots of wins AND lots of last places. Ranked by the smaller
// of the two, so a player needs both; the total breaks ties.
export function computeGlassCannon(players: Player[], games: Game[]): Superlative | null {
  const wins = new Map<string, number>();
  games.forEach((g) => g.players.forEach((p) => p.placement === 1 && wins.set(p.playerId, (wins.get(p.playerId) ?? 0) + 1)));
  const lasts = lastPlacesById(games);
  const score = new Map<string, number>();
  wins.forEach((w, id) => {
    const l = lasts.get(id) ?? 0;
    if (w >= 2 && l >= 2) score.set(id, Math.min(w, l) * 1000 + w + l);
  });
  return winnerDetail(score, players, 0, (_, id, tied) =>
    `${plural(wins.get(id)!, "win")} and ${plural(lasts.get(id)!, "last place")}${tied ? " each" : ""}`
  );
}

// Most different color identities played. Colors come from the card-data
// cache, so this returns null until it has loaded.
export function computeRainbowWarrior(
  players: Player[],
  games: Game[],
  colorsOf: (commander: string) => string[]
): Superlative | null {
  const identities = new Map<string, Set<string>>();
  games.forEach((g) =>
    g.players.forEach((p) => {
      const cmdrs = Array.isArray(p.commander) ? p.commander : [p.commander];
      const colors = [...new Set(cmdrs.flatMap(colorsOf))].sort().join("");
      if (!colors) return;
      if (!identities.has(p.playerId)) identities.set(p.playerId, new Set());
      identities.get(p.playerId)!.add(colors);
    })
  );
  const counts = new Map([...identities].map(([id, s]) => [id, s.size]));
  return winnerDetail(counts, players, 2, (n, _, tied) => `${n} different color combinations${tied ? " each" : ""}`);
}

// Display order: the four picked first, then the rest.
export const MILESTONES = [
  ["⚔️", "Kingslayer"],
  ["💐", "Bridesmaid"],
  ["🔥", "Hot Streak"],
  ["📈", "Comeback Kid"],
  ["👑", "Most Wins"],
  ["💥", "Glass Cannon"],
  ["📏", "Mr. Consistent"],
  ["🏋️", "Iron Player"],
  ["🧪", "Deck Tinkerer"],
  ["🤝", "Loyalist"],
  ["🌈", "Rainbow Warrior"],
] as const;

export function computeMilestones(
  players: Player[],
  games: Game[],
  colorsOf: (commander: string) => string[]
): { icon: string; label: string; result: Superlative }[] {
  const championNames = computeChampion(players, games)?.winners.map((w) => w.name) ?? [];
  const byLabel: Record<(typeof MILESTONES)[number][1], Superlative | null> = {
    Kingslayer: computeKingslayer(players, games, championNames),
    Bridesmaid: computeBridesmaid(players, games),
    "Hot Streak": computeHotStreak(players, games),
    "Comeback Kid": computeComebackKid(players, games),
    "Most Wins": computeMostWins(players, games),
    "Glass Cannon": computeGlassCannon(players, games),
    "Mr. Consistent": computeMrConsistent(players, games),
    "Iron Player": computeIronPlayer(players, games),
    "Deck Tinkerer": computeDeckTinkerer(players, games),
    Loyalist: computeLoyalist(players, games),
    "Rainbow Warrior": computeRainbowWarrior(players, games, colorsOf),
  };
  return MILESTONES.flatMap(([icon, label]) => {
    const result = byLabel[label];
    return result ? [{ icon, label, result }] : [];
  });
}
