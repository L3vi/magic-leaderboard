import { useEffect, useState } from "react";

// Distance a gesture must travel in one direction before the state flips, so
// finger jitter and tiny corrections don't make the bar flicker.
const THRESHOLD = 12;
// Never collapse this close to the top: the full bar belongs at rest.
const TOP_ZONE = 24;

/**
 * Safari-style minimizing toolbar: true while the user scrolls the window
 * down, false as soon as they scroll back up, return to the top, or reach the
 * bottom of the page.
 */
export function useCollapseOnScroll(enabled = true): boolean {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setCollapsed(false);
      return;
    }

    let lastY: number | null = window.scrollY;
    let travel = 0;
    let frame = 0;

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
      const maxY = document.documentElement.scrollHeight - window.innerHeight;
      const delta = y - lastY;
      lastY = y;

      if (y <= TOP_ZONE || y >= maxY - 2) {
        travel = 0;
        setCollapsed(false);
        return;
      }
      if (delta === 0) return;
      // Reset the running total whenever the direction changes.
      travel = Math.sign(delta) === Math.sign(travel) ? travel + delta : delta;
      if (travel > THRESHOLD) setCollapsed(true);
      else if (travel < -THRESHOLD) setCollapsed(false);
    };

    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [enabled]);

  return collapsed;
}
