import { createContext, useContext } from "react";
import type { MotionValue } from "framer-motion";

/**
 * The edge swipe back. The page being dragged reports through `begin`/`cancel`
 * and writes its offset to `drag`; App answers by mounting the page it is
 * heading back to underneath, which follows `drag` with the iOS parallax.
 */
export interface SwipeBack {
  /** How far the top page has been dragged right, in px. */
  drag: MotionValue<number>;
  begin: () => void;
  /** The swipe was let go short of closing. */
  cancel: () => void;
}

export const SwipeBackContext = createContext<SwipeBack | null>(null);
export const useSwipeBack = () => useContext(SwipeBackContext);

/** Set inside the page drawn under a swipe: its history position, and the drag to follow. */
export interface PeekLayer {
  idx: number;
  drag: MotionValue<number>;
}
export const PeekLayerContext = createContext<PeekLayer | null>(null);
export const usePeekLayer = () => useContext(PeekLayerContext);
