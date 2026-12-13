import { useEffect, type RefObject } from "react";

// Travel in one direction before the bar changes, measured against iOS 26
// Safari's own toolbar in the Simulator: it minimizes after ~30-60pt down and
// ignores ~40pt up (the grace period), coming back somewhere under 100pt.
const DOWN = 40;
const UP = 70;
// Within this of the top the bar is always full, as in Safari. Unlike Safari,
// reaching the bottom leaves it minimized: on a list it popped up over the
// last rows and read as a glitch.
const TOP = 24;

/**
 * Safari-style minimizing toolbar. Writes `--nav-p` (0 = full, 1 = minimized)
 * on the element, only ever 0 or 1: once the scroll has travelled far enough
 * one way, the CSS transition plays the whole change, rather than the bar
 * following the finger (which steps on iOS and reverses on every wobble).
 */
export function useCollapseOnScroll(ref: RefObject<HTMLElement | null>, enabled = true): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    delete el.dataset.navTracking;
    if (!enabled) {
      el.style.removeProperty("--nav-p");
      return;
    }

    // What is scrolling: the window on the main tabs, an overlay page
    // (PageShell's .page-shell__scroll) while one is open.
    let source: Element | null = null;
    let lastSource: Element | null = null;
    let lastY: number | null = window.scrollY;
    let minimized = el.style.getPropertyValue("--nav-p").trim() === "1";
    // Distance travelled in the current direction: positive down, negative up.
    let run = 0;
    let frame = 0;

    const set = (value: boolean) => {
      run = 0;
      if (value === minimized) return;
      minimized = value;
      el.style.setProperty("--nav-p", value ? "1" : "0");
    };

    const update = () => {
      frame = 0;
      // Under an open overlay the window is locked; nothing the user does
      // scrolls it.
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
        run = 0;
        return;
      }
      const delta = y - lastY;
      lastY = y;
      if (delta === 0) return;

      if (y <= TOP) {
        set(false);
        return;
      }
      run = Math.sign(delta) === Math.sign(run) ? run + delta : delta;
      if (!minimized && run >= DOWN) set(true);
      else if (minimized && run <= -UP) set(false);
    };

    const onScroll = (e: Event) => {
      const t = e.target;
      if (t instanceof Element) {
        if (!t.classList.contains("page-shell__scroll")) return;
        source = t;
      } else source = null;
      if (!frame) frame = requestAnimationFrame(update);
    };

    // A sheet (New/Edit Game) closes back to a full bar. Expanded once the
    // sheet covers it, not on close: the closing sheet shrinks into the +,
    // measured where it sits, so the + must not move under it.
    const body = document.body.classList;
    const sheets = new MutationObserver(() => {
      if (body.contains("sheet-open") && !body.contains("sheet-expanding")) set(false);
    });
    sheets.observe(document.body, { attributes: true, attributeFilter: ["class"] });

    // Capture, because element scroll events don't bubble to the window.
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      sheets.disconnect();
      document.removeEventListener("scroll", onScroll, { capture: true });
      if (frame) cancelAnimationFrame(frame);
    };
  }, [ref, enabled]);
}
