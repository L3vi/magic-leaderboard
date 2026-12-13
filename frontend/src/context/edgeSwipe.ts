// iOS's own edge swipe (Safari's Back, and the home-screen app's) slides a
// picture of the whole screen, tab bar included, and only then fires popstate.
// Over a push page we cancel it (below) and run our own, which moves only the
// page. Where it still runs, this tells it apart from a Back we started (Back
// button, tab tap, our swipe), so the page isn't slid out a second time.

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

  // Cancelling the touch is the only way to stop iOS's swipe (no CSS or
  // manifest switch exists); checked in the iOS 26 Simulator, Safari tab.
  // It also cancels the tap, so a touch that doesn't move is clicked by hand.
  let blocked: { target: EventTarget | null; x: number; y: number } | null = null;
  window.addEventListener(
    "touchstart",
    (e) => {
      blocked = null;
      const t = e.touches[0];
      const pushOpen =
        document.body.classList.contains("modal-open") && !document.body.classList.contains("sheet-open");
      if (!pushOpen || e.touches.length !== 1 || t.clientX > EDGE_PX) return;
      e.preventDefault();
      blocked = { target: e.target, x: t.clientX, y: t.clientY };
    },
    { capture: true, passive: false }
  );
  window.addEventListener(
    "touchend",
    (e) => {
      const b = blocked;
      blocked = null;
      const t = e.changedTouches[0];
      if (!b || !t || Math.hypot(t.clientX - b.x, t.clientY - b.y) > 10) return;
      if (b.target instanceof HTMLElement) b.target.focus();
      b.target?.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true, clientX: t.clientX, clientY: t.clientY })
      );
    },
    { capture: true }
  );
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
