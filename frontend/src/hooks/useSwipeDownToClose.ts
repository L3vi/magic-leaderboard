import { useEffect, useRef, type RefObject } from 'react';
import { animate, type MotionValue } from 'framer-motion';

const LOCK_PX = 10;
const CLOSE_FRACTION = 0.25;
const CLOSE_VELOCITY = 0.5; // px per ms

/**
 * Pull a sheet down to close it. The sheet follows the finger via `y`, snaps
 * back if released early, and slides off then calls `onClose` past the
 * threshold.
 *
 * A pull is only claimed when the sheet is scrolled to the top (or the touch
 * starts on `handleSelector`, the grabber/header), so pulling down mid-list
 * still scrolls. Runs in a Safari tab too: Safari
 * has no competing pull-down gesture on a fixed overlay.
 */
export function useSwipeDownToClose(
  ref: RefObject<HTMLElement | null>,
  y: MotionValue<number>,
  onClose: () => void,
  enabled: boolean,
  handleSelector?: string,
  /** false: close from where it was dropped and let the page animate the exit. */
  slideOff = true
) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;

    let startX = 0;
    let startY = 0;
    let startT = 0;
    let tracking = false;
    let dragging = false;

    const settleBack = () => {
      animate(y, 0, { type: 'spring', stiffness: 500, damping: 40 });
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        tracking = false;
        return;
      }
      const t = e.touches[0];
      const onHandle =
        !!handleSelector && (e.target as Element | null)?.closest?.(handleSelector) != null;
      tracking = onHandle || el.scrollTop <= 0;
      dragging = false;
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
        if (dy <= 0 || Math.abs(dy) < Math.abs(dx)) {
          tracking = false;
          return;
        }
        dragging = true;
        // Drop focus so the keyboard isn't hanging off a sheet that's leaving.
        (document.activeElement as HTMLElement | null)?.blur?.();
      }
      e.preventDefault();
      y.set(Math.max(0, dy));
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (!tracking) return;
      tracking = false;
      if (!dragging) return;
      dragging = false;
      const dy = y.get();
      const velocity = dy / Math.max(1, e.timeStamp - startT);
      const height = el.clientHeight || window.innerHeight;
      if (dy > height * CLOSE_FRACTION || velocity > CLOSE_VELOCITY) {
        if (!slideOff) {
          onCloseRef.current();
          return;
        }
        animate(y, height, { duration: 0.2, ease: 'easeOut' }).then(() => onCloseRef.current());
      } else {
        settleBack();
      }
    };

    const onTouchCancel = () => {
      if (dragging) settleBack();
      tracking = false;
      dragging = false;
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', onTouchCancel);
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [ref, y, enabled, handleSelector, slideOff]);
}
