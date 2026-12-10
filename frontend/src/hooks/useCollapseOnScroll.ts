import { useEffect, type RefObject } from "react";

// Scroll distance that takes the bar from full to minimized, so a partial
// scroll gives a partial shrink (like Safari's toolbar).
const RANGE = 56;
// Once the finger is up, this long without a scroll event means momentum is
// over too, and the bar settles fully open or fully minimized.
const SETTLE_MS = 120;
// A single-frame change this large is a jump (tab switch, scroll restore),
// not a finger, so it animates instead of following.
const JUMP = 0.5;

/**
 * Safari-style minimizing toolbar. Writes `--nav-p` (0 = full, 1 = minimized)
 * on the element: it follows the scroll 1:1 while the page moves, then, once
 * the finger lifts, eases to whichever end the last movement was heading for.
 * `data-nav-tracking` is set while it follows the scroll so CSS can turn its
 * transition off.
 */
export function useCollapseOnScroll(ref: RefObject<HTMLElement | null>, enabled = true): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!enabled) {
      delete el.dataset.navTracking;
      el.style.removeProperty("--nav-p");
      return;
    }

    let lastY: number | null = window.scrollY;
    let p = 0;
    let dir = 0;
    let frame = 0;
    let settleTimer = 0;
    let touching = false;

    const show = (value: number, follow: boolean) => {
      if (follow) el.dataset.navTracking = "";
      else delete el.dataset.navTracking;
      p = value;
      el.style.setProperty("--nav-p", String(p));
    };

    const settle = () => {
      settleTimer = 0;
      if (touching) return;
      if (p > 0 && p < 1) show(dir > 0 ? 1 : dir < 0 ? 0 : Math.round(p), false);
      else delete el.dataset.navTracking;
    };

    const update = () => {
      frame = 0;
      // The overlay scroll lock (PageShell) pins <body> and later jumps the
      // window back to where it was. Neither is the user scrolling, so drop
      // the baseline and pick it up again from the first event after.
      if (document.documentElement.classList.contains("modal-open")) {
        lastY = null;
        return;
      }
      const y = window.scrollY;
      if (lastY === null) {
        lastY = y;
        return;
      }
      const delta = y - lastY;
      lastY = y;
      const maxY = document.documentElement.scrollHeight - window.innerHeight;

      if (y >= maxY - 2 && y > RANGE) {
        if (p !== 0) show(0, false);
        return;
      }
      if (delta !== 0) dir = Math.sign(delta);
      // Capped by the distance from the top, so returning to the top always
      // brings the full bar back by the time it arrives.
      const step = (from: number) =>
        Math.min(Math.max(from + delta / RANGE, 0), Math.min(1, Math.max(y, 0) / RANGE));
      const next = step(p);
      if (next === p) return;
      if (Math.abs(next - p) > JUMP) {
        show(next, false);
        return;
      }
      // Pick up from wherever a running transition has got to, not its target.
      if (el.dataset.navTracking === undefined) {
        const shown = parseFloat(getComputedStyle(el).getPropertyValue("--nav-p"));
        if (!Number.isNaN(shown)) p = shown;
      }
      show(step(p), true);
    };

    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
      clearTimeout(settleTimer);
      settleTimer = window.setTimeout(settle, SETTLE_MS);
    };

    // A finger held still mid-scroll keeps the bar where it is.
    const onTouchStart = () => {
      touching = true;
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length > 0) return;
      touching = false;
      clearTimeout(settleTimer);
      settleTimer = window.setTimeout(settle, SETTLE_MS);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
      if (frame) cancelAnimationFrame(frame);
      clearTimeout(settleTimer);
    };
  }, [ref, enabled]);
}
