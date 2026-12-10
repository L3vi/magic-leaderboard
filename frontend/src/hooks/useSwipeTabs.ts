import { useEffect, useRef, type RefObject } from 'react';

// Movement before we decide "horizontal swipe" vs "vertical scroll".
const LOCK_PX = 10;
// Release distance that counts as a tab switch.
const SWIPE_PX = 60;
// Safari's own back/forward gestures start at the screen edges; leave those alone.
const EDGE_PX = 24;

// True when the touch began inside something that really scrolls sideways
// (e.g. a game's commander row wider than the screen). Rows that fit don't count.
function inHorizontalScroller(target: EventTarget | null, root: HTMLElement): boolean {
  let el = target instanceof Element ? target : null;
  while (el && el !== root) {
    if (el.scrollWidth > el.clientWidth + 1) {
      const ox = getComputedStyle(el).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
    el = el.parentElement;
  }
  return false;
}

/**
 * Horizontal swipe on `ref` calls `onSwipe(1)` (finger moved left → next tab)
 * or `onSwipe(-1)`. Never prevents default, so scrolling and taps are untouched.
 */
export function useSwipeTabs(ref: RefObject<HTMLElement | null>, onSwipe: (dir: 1 | -1) => void) {
  const onSwipeRef = useRef(onSwipe);
  onSwipeRef.current = onSwipe;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let startX = 0;
    let startY = 0;
    let tracking = false;
    let horizontal = false;

    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      tracking =
        e.touches.length === 1 &&
        t.clientX > EDGE_PX &&
        t.clientX < window.innerWidth - EDGE_PX &&
        !inHorizontalScroller(e.target, el);
      horizontal = false;
      startX = t.clientX;
      startY = t.clientY;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!tracking || horizontal) return;
      const t = e.touches[0];
      const dx = Math.abs(t.clientX - startX);
      const dy = Math.abs(t.clientY - startY);
      if (dx < LOCK_PX && dy < LOCK_PX) return;
      if (dx > dy * 1.5) horizontal = true;
      else tracking = false;
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (!tracking || !horizontal) return;
      tracking = false;
      const dx = e.changedTouches[0].clientX - startX;
      if (Math.abs(dx) >= SWIPE_PX) onSwipeRef.current(dx < 0 ? 1 : -1);
    };

    const onTouchCancel = () => {
      tracking = false;
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: true });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchCancel, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [ref]);
}
