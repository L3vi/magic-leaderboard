// iOS's own edge swipe (Safari's Back, and the home-screen app's) slides the
// page itself and only then fires popstate. If we animate that pop too, the
// page slides out twice. This tells a system swipe-back apart from a Back we
// started (button, tab tap, our own swipe), which should keep its animation.

// iOS claims swipes that start within about this far of either edge.
const EDGE_PX = 24;
// popstate lands a moment after the finger lifts, once iOS's slide finishes.
const WINDOW_MS = 1000;

let edgeTouch = false;
let touching = false;
let touchEndedAt = -Infinity;
let ownBackAt = -Infinity;

if (typeof window !== "undefined") {
  const opts = { capture: true, passive: true } as const;
  window.addEventListener(
    "touchstart",
    (e) => {
      const x = e.touches[0]?.clientX ?? -1;
      edgeTouch = e.touches.length === 1 && (x <= EDGE_PX || x >= window.innerWidth - EDGE_PX);
      touching = true;
    },
    opts
  );
  const end = () => {
    touching = false;
    touchEndedAt = performance.now();
  };
  window.addEventListener("touchend", end, opts);
  window.addEventListener("touchcancel", end, opts);
}

/** Call right before the app itself goes back, so that pop keeps its animation. */
export const markOwnBack = () => {
  ownBackAt = performance.now();
};

/** True when the history pop happening now came from iOS's edge swipe. */
export const isSystemSwipeBack = () => {
  const now = performance.now();
  return edgeTouch && (touching || now - touchEndedAt < WINDOW_MS) && now - ownBackAt > WINDOW_MS;
};
