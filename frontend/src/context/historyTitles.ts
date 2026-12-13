import type { NavigateFunction } from "react-router-dom";
import { markOwnBack } from "./edgeSwipe";

// Page titles by history position, so a page can label Back with where it
// goes ("Anson") the way iOS does. React Router keeps the position in
// history.state.idx. Kept in memory only: after a reload the earlier entries
// are unknown and Back falls back to a plain label.
const titles = new Map<number, string>();

export const historyIndex = (): number | undefined => {
  const idx = (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof idx === "number" ? idx : undefined;
};

export const setHistoryTitle = (idx: number | undefined, title: string) => {
  if (idx !== undefined && title) titles.set(idx, title);
};

export const getHistoryTitle = (idx: number | undefined) =>
  idx === undefined ? undefined : titles.get(idx);

// The route behind each position, so the edge swipe can draw the page it is
// heading back to under the one being dragged away.
export interface HistoryEntry {
  pathname: string;
  search: string;
  hash: string;
  state: unknown;
  key: string;
}
const entries = new Map<number, HistoryEntry>();

export const setHistoryEntry = (idx: number | undefined, entry: HistoryEntry) => {
  if (idx !== undefined) entries.set(idx, entry);
};

export const getHistoryEntry = (idx: number | undefined) =>
  idx === undefined ? undefined : entries.get(idx);

/**
 * Leave an overlay by going back `steps` entries when the app's own history
 * has them, so a later Back doesn't reopen the page just closed. On a page
 * opened straight from a link there is nothing to go back to, so replace it
 * with `fallback` instead of leaving the app.
 */
export const goBackOr = (navigate: NavigateFunction, fallback: string, steps = 1) => {
  const idx = historyIndex();
  if (idx !== undefined && idx >= steps) {
    markOwnBack();
    navigate(-steps);
  } else {
    navigate(fallback, { replace: true });
  }
};
