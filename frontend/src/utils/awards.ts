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

// Last place = the game's highest placement number, so players tied at the
// bottom all count. 2-player games are skipped (losing a duel isn't being
// ganged up on), as are games where everyone tied.
export function computeMostTargeted(players: Player[], games: Game[]): TargetedAward | null {
  const names = new Map(players.map((p) => [p.id, p.name]));
  const lastPlaces: Record<string, number> = {};
  const played: Record<string, number> = {};
  games.forEach((g) => {
    g.players.forEach((p) => (played[p.playerId] = (played[p.playerId] ?? 0) + 1));
    if (g.players.length < 3) return;
    const placements = g.players.map((p) => p.placement);
    const worst = Math.max(...placements);
    if (worst === Math.min(...placements)) return;
    g.players.forEach((p) => {
      if (p.placement === worst) lastPlaces[p.playerId] = (lastPlaces[p.playerId] ?? 0) + 1;
    });
  });
  const counted = Object.entries(lastPlaces).filter(([id]) => names.has(id));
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
