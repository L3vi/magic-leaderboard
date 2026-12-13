import { useEffect, useRef, type RefObject } from 'react';
import { animate, type MotionValue } from 'framer-motion';
import { markOwnBack } from '../context/edgeSwipe';
import type { SwipeBack } from '../context/SwipeBackContext';

// A swipe must begin this close to the left edge. Wider than the strip iOS
// claims (see edgeSwipe), so it is easy to hit.
const EDGE_PX = 40;
// Movement before we commit to "horizontal swipe" vs "vertical scroll".
const LOCK_PX = 10;
// Release past this fraction of the page width, or faster than this, closes.
const CLOSE_FRACTION = 0.3;
const CLOSE_VELOCITY = 0.5; // px per ms

/**
 * Swipe right from the left edge to close a push page. The page follows the
 * finger via `x` (the motion value on the element's style), snaps back if
 * released early, and slides off then calls `onClose` past the threshold.
 * `swipeBack` gets the same offset, to draw the previous page underneath.
 *
 * iOS's own swipe is cancelled over push pages (edgeSwipe), so the two can't
 * both run; if it gets through anyway, it wins and ours stands down.
 */
export function useSwipeToClose(
  ref: RefObject<HTMLElement | null>,
  x: MotionValue<number>,
  onClose: () => void,
  swipeBack: SwipeBack | null,
  enabled = true
) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const swipeBackRef = useRef(swipeBack);
  swipeBackRef.current = swipeBack;

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;

    let startX = 0;
    let startY = 0;
    let startT = 0;
    let tracking = false;
    let dragging = false;
    let systemWentBack = false;

    const setX = (v: number) => {
      x.set(v);
      swipeBackRef.current?.drag.set(v);
    };

    const settleBack = () => {
      animate(x, 0, {
        type: 'spring',
        stiffness: 500,
        damping: 40,
        onUpdate: (v) => swipeBackRef.current?.drag.set(v),
      }).then(() => swipeBackRef.current?.cancel());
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
        if (dx <= 0 || Math.abs(dx) < Math.abs(dy)) {
          tracking = false;
          return;
        }
        dragging = true;
        swipeBackRef.current?.drag.set(0);
        swipeBackRef.current?.begin();
      }
      e.preventDefault();
      setX(Math.max(0, dx));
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
        animate(x, width, {
          duration: 0.2,
          ease: 'easeOut',
          onUpdate: (v) => swipeBackRef.current?.drag.set(v),
        }).then(() => {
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
