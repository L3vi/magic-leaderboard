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

    // What is scrolling: the window on the main tabs, an overlay page
    // (PageShell's .page-shell) while one is open.
    let source: Element | null = null;
    let lastSource: Element | null = null;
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
      // window back to where it was. Neither is the user scrolling.
      if (!source && document.documentElement.classList.contains("modal-open")) {
        lastY = null;
        return;
      }
      const maxY = source
        ? source.scrollHeight - source.clientHeight
        : document.documentElement.scrollHeight - window.innerHeight;
      // Clamped: Safari's rubber-band bounce past either end springs back
      // the other way and would read as a scroll in that direction.
      const raw = source ? source.scrollTop : window.scrollY;
      const y = Math.min(Math.max(raw, 0), Math.max(maxY, 0));
      if (lastY === null || source !== lastSource) {
        lastSource = source;
        lastY = y;
        return;
      }
      const delta = y - lastY;
      lastY = y;

      if (y >= maxY - 2 && y > RANGE) {
        if (p !== 0) show(0, false);
        return;
      }
      if (delta !== 0) dir = Math.sign(delta);
      // Scrolling up is capped by the distance from the top, so the full bar
      // is back by the time the top arrives. Not scrolling down: a page opened
      // with the bar minimized would otherwise grow it on the way down.
      const cap = delta < 0 ? Math.min(1, y / RANGE) : 1;
      const step = (from: number) => Math.min(Math.max(from + delta / RANGE, 0), cap);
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

    const onScroll = (e: Event) => {
      const t = e.target;
      if (t instanceof Element) {
        if (!t.classList.contains("page-shell")) return;
        source = t;
      } else source = null;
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

    // Capture, because element scroll events don't bubble to the window.
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
      if (frame) cancelAnimationFrame(frame);
      clearTimeout(settleTimer);
    };
  }, [ref, enabled]);
}
