import { useEffect, useRef, type RefObject } from 'react';
import { animate, type MotionValue } from 'framer-motion';
import { markOwnBack } from '../context/edgeSwipe';

// A swipe must begin this close to the left edge. Wide enough to be easy to
// hit, narrow enough that a stray horizontal drag mid-screen does nothing.
const EDGE_PX = 40;
// Movement before we commit to "horizontal swipe" vs "vertical scroll".
const LOCK_PX = 10;
// Release past this fraction of the page width, or faster than this, closes.
const CLOSE_FRACTION = 0.3;
const CLOSE_VELOCITY = 0.5; // px per ms

// Only the home-screen install needs our own gesture. In a browser tab, Safari's
// edge swipe already goes Back, and running both on one swipe pops two history
// entries (detail page → tab → the tab before it).
const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

/**
 * Swipe right from the left edge to close an overlay page. The page follows
 * the finger via `x` (a framer-motion value the caller puts on the element's
 * style), snaps back if released early, and slides off then calls `onClose`
 * if released past the threshold.
 *
 * Only an edge-started, clearly horizontal drag is claimed; everything else is
 * left to the browser, so vertical scrolling and taps are unaffected. The
 * element should set `touch-action: pan-y` so the browser never starts a
 * competing horizontal pan.
 */
export function useSwipeToClose(
  ref: RefObject<HTMLElement | null>,
  x: MotionValue<number>,
  onClose: () => void,
  enabled = true
) {
  // Pages recreate onClose every render; keep the latest without re-binding.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled || !isStandalone()) return;

    let startX = 0;
    let startY = 0;
    let startT = 0;
    let tracking = false; // touch began at the edge, still watching it
    let dragging = false; // committed to a horizontal swipe
    let systemWentBack = false; // iOS's own edge swipe popped history mid-touch

    const settleBack = () => {
      animate(x, 0, { type: 'spring', stiffness: 500, damping: 40 });
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        tracking = false;
        return;
      }
      const t = e.touches[0];
      tracking = t.clientX <= EDGE_PX;
      dragging = false;
      systemWentBack = false;
      startX = t.clientX;
      startY = t.clientY;
      startT = e.timeStamp;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!tracking) return;
      const t = e.touches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      if (!dragging) {
        if (Math.abs(dx) < LOCK_PX && Math.abs(dy) < LOCK_PX) return;
        // Decide once: rightward and more sideways than vertical, or give up.
        if (dx <= 0 || Math.abs(dx) < Math.abs(dy)) {
          tracking = false;
          return;
        }
        dragging = true;
      }
      // Ours now — stop the page scrolling underneath the drag.
      e.preventDefault();
      x.set(Math.max(0, dx));
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (!tracking) return;
      tracking = false;
      if (!dragging) return;
      dragging = false;
      if (systemWentBack) return;
      const dx = x.get();
      const velocity = dx / Math.max(1, e.timeStamp - startT);
      const width = el.clientWidth || window.innerWidth;
      if (dx > width * CLOSE_FRACTION || velocity > CLOSE_VELOCITY) {
        markOwnBack();
        animate(x, width, { duration: 0.15, ease: 'easeOut' }).then(() => {
          if (!systemWentBack) onCloseRef.current();
        });
      } else {
        settleBack();
      }
    };

    const onTouchCancel = () => {
      if (dragging) settleBack();
      tracking = false;
      dragging = false;
    };

    // A fast swipe can trigger iOS's Back and ours together; let iOS's win.
    const onPopState = () => {
      systemWentBack = true;
    };

    window.addEventListener('popstate', onPopState);
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', onTouchCancel);
    return () => {
      window.removeEventListener('popstate', onPopState);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [ref, x, enabled]);
}
