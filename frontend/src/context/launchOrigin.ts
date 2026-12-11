/**
 * The button a sheet was just opened from, so the sheet can grow out of it.
 * Set on tap, read by the next sheet that mounts.
 */
export interface LaunchOrigin {
  rect: DOMRect;
  radius: number;
  background: string;
  border: string;
  boxShadow: string;
  color: string;
  label: string;
  at: number;
}

let origin: LaunchOrigin | null = null;

export const readLaunchOrigin = (el: HTMLElement): LaunchOrigin => {
  const style = getComputedStyle(el);
  const rect = el.getBoundingClientRect();
  return {
    rect,
    // "50%" on a circle resolves to half its size.
    radius: style.borderRadius.endsWith("%")
      ? (parseFloat(style.borderRadius) / 100) * rect.width
      : parseFloat(style.borderRadius) || 0,
    background: style.backgroundColor,
    border: style.border,
    boxShadow: style.boxShadow,
    color: style.color,
    label: el.textContent?.trim().charAt(0) ?? "",
    at: performance.now(),
  };
};

export const setLaunchOrigin = (el: HTMLElement) => {
  origin = readLaunchOrigin(el);
};

/** The New Game button on screen now (phone or desktop layout), if any. */
export const findLauncher = (): HTMLElement | null =>
  Array.from(document.querySelectorAll<HTMLElement>(".nav-fab, .nav-fab-desktop")).find(
    (el) => el.getClientRects().length > 0
  ) ?? null;

/** The origin if one was set within the last second, else null. */
export const peekLaunchOrigin = (): LaunchOrigin | null =>
  origin && performance.now() - origin.at < 1000 ? origin : null;

export const clearLaunchOrigin = () => {
  origin = null;
};
