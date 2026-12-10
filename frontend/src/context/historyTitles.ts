// Page titles by history position, so a page can label Back with where it
// goes ("‹ Anson") the way iOS does. React Router keeps the position in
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
