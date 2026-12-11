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
  /** The button itself, whose contents (+, or the resume pencil) get copied. */
  source: HTMLElement;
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
    source: el,
    at: performance.now(),
  };
};

export const setLaunchOrigin = (el: HTMLElement) => {
  origin = readLaunchOrigin(el);
};

/**
 * A copy of the button's contents for the animation to carry: the button
 * itself with its own surface and placement stripped, so its icon, label and
 * badge keep their real styles.
 */
export const copyLauncherContents = (source: HTMLElement): HTMLElement => {
  const copy = source.cloneNode(true) as HTMLElement;
  copy.tabIndex = -1;
  copy.inert = true;
  copy.removeAttribute("aria-label");
  Object.assign(copy.style, {
    position: "absolute",
    inset: "0",
    width: "100%",
    height: "100%",
    margin: "0",
    background: "transparent",
    borderColor: "transparent",
    boxShadow: "none",
    backdropFilter: "none",
    transform: "none",
    transition: "none",
    // The real buttons are hidden while this runs; the copy shares their classes.
    visibility: "visible",
  });
  return copy;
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
