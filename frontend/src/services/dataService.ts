import playersData from "../data/players.json";
import gamesData from "../data/games.json";
import { getCacheKey, getFromCache, setCache, clearCache } from "./queryCache";
import { compareArrays, DeltaResult } from "../utils/deltaCompare";
import { db, authReady } from "../firebase";
import type {
  CommanderArtPreference,
  Player,
  GamePlayer,
  Game,
  SessionMetadata,
  PlayerScore,
} from "../types";
import {
  collection,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  doc,
  getDocs,
  getDoc,
  getCountFromServer,
  arrayUnion,
} from "firebase/firestore";

// Firestore holds a write until the server acknowledges it, which never happens
// with no signal. Give up waiting after this long so the form can recover.
export const SAVE_TIMEOUT_MS = 15000;

export class SaveTimeoutError extends Error {
  constructor() {
    super("Couldn't reach the server.");
    this.name = "SaveTimeoutError";
  }
}

export function withSaveTimeout<T>(promise: Promise<T>, ms = SAVE_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SaveTimeoutError()), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** A new game document id, made locally so a retried save rewrites the same game. */
export function newGameId(): string {
  return doc(collection(db, "sessions", "_", "games")).id;
}

/**
 * Simple fetch with basic error handling (kept for backwards compatibility)
 */
async function fetchAPI<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return await response.json();
}

/**
 * Fetch all players from local fallback data
 * Caches results to avoid redundant fetches during navigation
 * Call refetchPlayers() to bypass cache and get fresh data
 */
export async function fetchPlayers(): Promise<Player[]> {
  const cacheKey = getCacheKey("players");
  const cached = getFromCache<Player[]>(cacheKey);

  if (cached) {
    console.log("Using cached players");
    return cached;
  }

  try {
    await authReady;
    const snapshot = await getDocs(collection(db, "players"));
    if (!snapshot.empty) {
      const players = snapshot.docs.map(
        (d) => ({ id: d.id, ...(d.data() as object) } as Player)
      );
      setCache(cacheKey, players);
      return players;
    }
  } catch (error) {
    console.warn("Could not fetch players from Firebase, using bundled fallback:", error);
  }

  const fallback = playersData as Player[];
  setCache(cacheKey, fallback);
  return fallback;
}

/**
 * Fetch session metadata (name, description, player roster, etc.) directly from Firebase
 */
export async function fetchSessionMetadata(
  session: string
): Promise<SessionMetadata | null> {
  try {
    const sessionDocRef = doc(db, "sessions", session);
    const docSnapshot = await getDoc(sessionDocRef);

    if (docSnapshot.exists()) {
      const data = docSnapshot.data();
      return {
        name: data.name,
        description: data.description,
        players: data.players,
        createdAt: data.createdAt
      } as SessionMetadata;
    }

    console.warn(`Session metadata for ${session} not found`);
    return null;
  } catch (error) {
    console.warn(`Could not fetch session metadata for ${session}:`, error);
    return null;
  }
}

/** Lightweight session list item for the season selector. */
export interface SessionListItem {
  id: string;
  name: string;
  createdAt?: string;
  players?: string[];
  gameCount?: number;
  archived?: boolean;
}

/**
 * Fetch the list of all sessions (seasons) directly from Firebase, newest first.
 * Includes each session's game count (for the selector sublabel).
 */
export async function fetchSessions(): Promise<SessionListItem[]> {
  try {
    await authReady;
    const snapshot = await getDocs(collection(db, "sessions"));
    const sessions: SessionListItem[] = await Promise.all(
      snapshot.docs.map(async (docSnapshot) => {
        const data = docSnapshot.data();
        let gameCount = 0;
        try {
          const countSnap = await getCountFromServer(
            collection(db, "sessions", docSnapshot.id, "games")
          );
          gameCount = countSnap.data().count;
        } catch {
          /* count is best-effort */
        }
        return {
          id: docSnapshot.id,
          name: data.name ?? docSnapshot.id,
          createdAt: data.createdAt,
          players: data.players,
          gameCount,
          archived: data.archived ?? false,
        };
      })
    );
    // Sort newest-first by createdAt (ISO strings compare lexicographically).
    sessions.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
    return sessions;
  } catch (error) {
    console.error("Error fetching sessions from Firebase:", error);
    return [];
  }
}

/**
 * Create a new player in Firebase (doc id = slugified name, unique). Returns it.
 */
export async function addPlayer(name: string): Promise<Player> {
  await authReady;
  const trimmed = name.trim();
  const base =
    "player-" +
    (trimmed.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "x");
  let id = base;
  let n = 2;
  while ((await getDoc(doc(db, "players", id))).exists()) {
    id = `${base}-${n++}`;
  }
  const player: Player = { id, name: trimmed };
  await setDoc(doc(db, "players", id), player);
  clearCache(getCacheKey("players"));
  return player;
}

/**
 * The player with this name (any case, ignoring outer spaces), creating one if
 * nobody has it yet. Keeps a name typed into New Game from minting a second
 * identity for someone who already exists, e.g. a player from an older season.
 */
export async function findOrCreatePlayer(name: string): Promise<Player> {
  const wanted = name.trim().toLowerCase();
  const all = await withSaveTimeout(refetchPlayers());
  const existing = all.find((p) => (p.name || "").trim().toLowerCase() === wanted);
  if (existing) return existing;
  return withSaveTimeout(addPlayer(name));
}

/**
 * Put players on a season's roster. A season with no roster already shows
 * everyone, and adding to it would hide all the other players, so it's left alone.
 */
export async function addPlayersToSessionRoster(session: string, playerIds: string[]): Promise<void> {
  if (playerIds.length === 0) return;
  await authReady;
  // Read directly rather than via fetchSessionMetadata, which swallows errors:
  // a failed read must not be mistaken for "no roster" and skip the add.
  const snap = await withSaveTimeout(getDoc(doc(db, "sessions", session)));
  const roster: string[] = (snap.data()?.players as string[] | undefined) || [];
  if (roster.length === 0) return;
  const missing = playerIds.filter((id) => !roster.includes(id));
  if (missing.length === 0) return;
  await withSaveTimeout(updateDoc(doc(db, "sessions", session), { players: arrayUnion(...missing) }));
}

/**
 * Create a new session (season) in Firebase. Returns the created session.
 */
export async function addSession(
  name: string,
  playerIds: string[]
): Promise<SessionListItem> {
  await authReady;
  const trimmed = name.trim();
  const createdAt = new Date().toISOString();
  const base =
    trimmed.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "season";
  let id = base;
  let n = 2;
  while ((await getDoc(doc(db, "sessions", id))).exists()) {
    id = `${base}-${n++}`;
  }
  await setDoc(doc(db, "sessions", id), { name: trimmed, createdAt, players: playerIds });
  return { id, name: trimmed, createdAt, players: playerIds, gameCount: 0 };
}

function countGamesByPlayer(games: Game[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const g of games) {
    for (const p of g.players || []) {
      if (p?.playerId) counts[p.playerId] = (counts[p.playerId] || 0) + 1;
    }
  }
  return counts;
}

/**
 * Tally how many games each player has appeared in, across all sessions.
 * Used to sort the player pool (most-frequent first) in the season forms.
 */
export async function fetchPlayerGameCounts(): Promise<Record<string, number>> {
  return countGamesByPlayer(await fetchAllGames());
}

/**
 * The season forms' player pool, synchronously, if both halves are cached —
 * so the sheet can open with its list already drawn instead of popping it in.
 */
export function peekPlayerPool(): { players: Player[]; counts: Record<string, number> } | null {
  const players = getFromCache<Player[]>(getCacheKey("players"));
  const games = getFromCache<Game[]>(getCacheKey("games", "__all__"));
  if (!players || !games) return null;
  return { players, counts: countGamesByPlayer(games) };
}

export function prefetchPlayerPool(): void {
  fetchPlayers().catch(() => {});
  fetchAllGames().catch(() => {});
}

/**
 * Update mutable fields of a session (name / roster / archived flag).
 */
export async function updateSession(
  sessionId: string,
  patch: { name?: string; players?: string[]; archived?: boolean }
): Promise<void> {
  await authReady;
  await updateDoc(doc(db, "sessions", sessionId), patch as any);
}

/**
 * Delete a session. Refuses if it still has games (archive it instead).
 */
export async function deleteSession(sessionId: string): Promise<void> {
  await authReady;
  const gamesSnap = await getDocs(collection(db, "sessions", sessionId, "games"));
  if (gamesSnap.size > 0) {
    throw new Error(`Season has ${gamesSnap.size} games — archive it instead of deleting.`);
  }
  await deleteDoc(doc(db, "sessions", sessionId));
}

/**
 * Which players have actually played in a given session (so the roster editor
 * can prevent removing someone who already has games recorded).
 */
export async function fetchSessionPlayerIds(sessionId: string): Promise<Set<string>> {
  await authReady;
  const ids = new Set<string>();
  const snap = await getDocs(collection(db, "sessions", sessionId, "games"));
  snap.docs.forEach((g) => {
    const gp = (g.data() as any).players || [];
    gp.forEach((p: any) => p?.playerId && ids.add(p.playerId));
  });
  return ids;
}

/**
 * Fetch players for a specific session (filters by session's player roster if available)
 */
export async function fetchPlayersForSession(
  allPlayers: Player[],
  session: string
): Promise<Player[]> {
  try {
    const sessionMetadata = await fetchSessionMetadata(session);

    if (sessionMetadata?.players && sessionMetadata.players.length > 0) {
      // Filter to only players in this session
      const sessionPlayerIds = new Set(sessionMetadata.players);
      return allPlayers.filter((p) => sessionPlayerIds.has(p.id));
    }

    // If no session roster, return all players
    return allPlayers;
  } catch (error) {
    console.warn(
      `Error filtering players for session ${session}, returning all:`,
      error
    );
    return allPlayers;
  }
}

/**
 * Fetch games for a session from Firebase or fallback to local data
 * Caches results to avoid redundant fetches during navigation
 * Call refetchGames() to bypass cache and get fresh data
 */
export async function fetchGames(session: string): Promise<Game[]> {
  const cacheKey = getCacheKey("games", session);
  const cached = getFromCache<Game[]>(cacheKey);

  if (cached) {
    console.log("Using cached games for session:", session);
    return cached;
  }

  try {
    await authReady;
    const gamesCollection = collection(db, "sessions", session, "games");
    const snapshot = await getDocs(gamesCollection);
    const games: Game[] = snapshot.docs.map((docSnapshot) => ({
      id: docSnapshot.id,
      ...docSnapshot.data(),
    } as Game));

    setCache(cacheKey, games);
    return games;
  } catch (error) {
    console.error("Error fetching games from Firebase, using local fallback:", error);
    // The bundled snapshot only covers one season; only serve it for THAT season,
    // never under a different one (which would show misleading wrong-season data).
    // Don't cache the fallback — a transient error should retry on the next fetch.
    const fallback = (gamesData as Game[]).filter(
      (g) => (g as { sessionId?: string }).sessionId === session
    );
    return fallback;
  }
}

/**
 * Fetch games across ALL sessions, concatenated into a single list.
 * Used for cross-session history (e.g. commander suggestions) that should
 * span a player's entire play record rather than just the active session.
 * Caches the aggregate; call refetchAllGames() to bypass.
 */
export async function fetchAllGames(): Promise<Game[]> {
  const cacheKey = getCacheKey("games", "__all__");
  const cached = getFromCache<Game[]>(cacheKey);

  if (cached) {
    console.log("Using cached all-sessions games");
    return cached;
  }

  try {
    await authReady;
    const sessionsSnap = await getDocs(collection(db, "sessions"));
    const perSession = await Promise.all(
      sessionsSnap.docs.map(async (s) => {
        const gamesSnap = await getDocs(collection(db, "sessions", s.id, "games"));
        return gamesSnap.docs.map(
          (g) => ({ id: g.id, sessionId: s.id, ...g.data() } as Game)
        );
      })
    );
    const games = perSession.flat();
    setCache(cacheKey, games);
    return games;
  } catch (error) {
    console.error("Error fetching all-sessions games from Firebase, using local fallback:", error);
    const fallback = gamesData as Game[];
    setCache(cacheKey, fallback);
    return fallback;
  }
}

/**
 * Bypass the cache and re-fetch the all-sessions game aggregate.
 */
export async function refetchAllGames(): Promise<Game[]> {
  clearCache(getCacheKey("games", "__all__"));
  return fetchAllGames();
}

/**
 * Points awarded for a finishing placement.
 * 1st = 4, 2nd = 3, 3rd = 2, 4th+ (or anything else) = 1.
 * Single source of truth — used by the leaderboard and the player detail page.
 */
export function scorePlacement(placement: number): number {
  return placement === 1 ? 4 : placement === 2 ? 3 : placement === 3 ? 2 : 1;
}

/**
 * Calculate player scores from games
 * Includes Bayesian weighted average to account for sample size
 */
export function calculatePlayerScores(
  players: Player[],
  games: Game[]
): PlayerScore[] {
  const scoreMap: Record<
    string,
    { score: number; gameCount: number; placements: number[] }
  > = {};

  // Initialize score map
  players.forEach((player) => {
    scoreMap[player.id] = { score: 0, gameCount: 0, placements: [] };
  });

  // Calculate scores from games
  games.forEach((game) => {
    game.players.forEach((playerInGame) => {
      if (scoreMap[playerInGame.playerId]) {
        const points = scorePlacement(playerInGame.placement);

        scoreMap[playerInGame.playerId].score += points;
        scoreMap[playerInGame.playerId].gameCount += 1;
        scoreMap[playerInGame.playerId].placements.push(playerInGame.placement);
      }
    });
  });

  // Calculate league average
  let totalScore = 0;
  let totalGames = 0;
  Object.values(scoreMap).forEach((stats) => {
    totalScore += stats.score;
    totalGames += stats.gameCount;
  });
  const leagueAverage = totalGames > 0 ? totalScore / totalGames : 2.5;

  // Minimum games threshold for weighted average (helps stabilize ratings)
  const minGamesThreshold = 5;

  // Convert to PlayerScore array with placement ranking
  const scores = players
    .map((player) => {
      const average =
        scoreMap[player.id].gameCount > 0
          ? scoreMap[player.id].score / scoreMap[player.id].gameCount
          : 0;

      // Bayesian weighted average formula:
      // (gameCount * average + minGamesThreshold * leagueAverage) / (gameCount + minGamesThreshold)
      const weightedAverage =
        scoreMap[player.id].gameCount > 0
          ? (scoreMap[player.id].gameCount * average +
              minGamesThreshold * leagueAverage) /
            (scoreMap[player.id].gameCount + minGamesThreshold)
          : 0;

      return {
        id: player.id,
        name: player.name,
        score: scoreMap[player.id].score,
        gameCount: scoreMap[player.id].gameCount,
        placements: scoreMap[player.id].placements,
        average,
        weightedAverage,
      };
    })
    .sort((a, b) => b.score - a.score);

  // Add placement ranking
  return scores.map((score, index) => ({
    id: score.id,
    name: score.name,
    score: score.score,
    placement: index + 1,
    gameCount: score.gameCount,
    average: score.average,
    weightedAverage: score.weightedAverage,
  }));
}

/**
 * Manually refresh all player data - bypasses cache and gets fresh data from API
 * Call this after creating/updating players or when user explicitly requests refresh
 */
export async function refetchPlayers(): Promise<Player[]> {
  const cacheKey = getCacheKey("players");
  clearCache(cacheKey);
  return fetchPlayers();
}

/**
 * Manually refresh game data - bypasses cache and gets fresh data from API
 * Call this after creating/updating a game or when user explicitly requests refresh
 */
export async function refetchGames(session: string): Promise<Game[]> {
  const cacheKey = getCacheKey("games", session);
  clearCache(cacheKey);
  // The cross-session aggregate now includes this session's games, so it's stale too.
  clearCache(getCacheKey("games", "__all__"));
  return fetchGames(session);
}

/**
 * Add a new game to Firebase. Pass `gameId` to write to a known id, so a save
 * that is retried after a timeout overwrites the same game instead of adding a
 * second one.
 */
export async function addGame(
  gameData: any,
  session: string,
  gameId?: string
): Promise<Game> {
  await authReady;
  const gamesCollection = collection(db, "sessions", session, "games");
  const data = {
    ...gameData,
    dateCreated: gameData.dateCreated || new Date().toISOString(),
  };
  let id = gameId;
  if (id) {
    await withSaveTimeout(setDoc(doc(gamesCollection, id), data));
  } else {
    id = (await withSaveTimeout(addDoc(gamesCollection, data))).id;
  }
  // The game is saved; a failed cache refresh must not report the save as failed.
  await refetchGames(session).catch((err) => console.warn("Refresh after save failed:", err));
  return { id, ...gameData };
}

/**
 * Update an existing game in Firebase
 */
export async function updateGame(
  gameId: string,
  gameData: any,
  session: string
): Promise<Game> {
  await authReady;
  const gameDocRef = doc(db, "sessions", session, "games", gameId);
  await withSaveTimeout(updateDoc(gameDocRef, gameData));
  await refetchGames(session).catch((err) => console.warn("Refresh after save failed:", err));
  return { id: gameId, ...gameData };
}

/**
 * Delete an existing game
 */
export async function deleteGame(
  gameId: string,
  session: string
): Promise<void> {
  await authReady;
  const gameDocRef = doc(db, "sessions", session, "games", gameId);
  await withSaveTimeout(deleteDoc(gameDocRef));
  await refetchGames(session).catch((err) => console.warn("Refresh after delete failed:", err));
}

/**
 * Asynchronously refresh games with delta detection
 * Only updates data if there are actual changes
 * Returns delta information about what changed
 */
export async function refreshGamesWithDelta(
  currentGames: Game[],
  session: string
): Promise<{
  hasChanges: boolean;
  newGames: Game[];
  delta: DeltaResult<Game>;
}> {
  const freshGames = await refetchGames(session);
  const delta = compareArrays(currentGames, freshGames);

  return {
    hasChanges: delta.hasChanges,
    newGames: freshGames,
    delta,
  };
}

/**
 * Asynchronously refresh players with delta detection
 * Only updates data if there are actual changes
 * Returns delta information about what changed
 */
export async function refreshPlayersWithDelta(
  currentPlayers: Player[]
): Promise<{
  hasChanges: boolean;
  newPlayers: Player[];
  delta: DeltaResult<Player>;
}> {
  const freshPlayers = await refetchPlayers();
  const delta = compareArrays(currentPlayers, freshPlayers);

  return {
    hasChanges: delta.hasChanges,
    newPlayers: freshPlayers,
    delta,
  };
}

/**
 * Asynchronously refresh session players with delta detection
 * Filters players by session and detects changes
 */
export async function refreshSessionPlayersWithDelta(
  currentPlayers: Player[],
  session: string
): Promise<{
  hasChanges: boolean;
  newPlayers: Player[];
  delta: DeltaResult<Player>;
}> {
  const allFreshPlayers = await refetchPlayers();
  const freshSessionPlayers = await fetchPlayersForSession(allFreshPlayers, session);
  const delta = compareArrays(currentPlayers, freshSessionPlayers);

  return {
    hasChanges: delta.hasChanges,
    newPlayers: freshSessionPlayers,
    delta,
  };
}

// Re-export types for backwards compatibility
export type { CommanderArtPreference, Player, GamePlayer, Game, SessionMetadata, PlayerScore };
