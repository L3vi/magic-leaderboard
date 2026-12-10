import { createContext, useContext } from "react";

/**
 * How the navigation that is happening right now should animate the overlay
 * pages. App computes it per location and passes it both through this context
 * (read by the entering page on mount) and as AnimatePresence `custom` (read by
 * the exiting page, whose props can no longer change).
 */
export interface OverlayTransition {
  /** Back/forward in history, as opposed to a new navigation. */
  pop: boolean;
  /** The page being left was a sheet. */
  fromSheet: boolean;
  /** The page being opened is a sheet. */
  toSheet: boolean;
  /** iOS already animated this Back with its edge swipe; just swap pages. */
  instant: boolean;
}

export const SHEET_PATHS = ["/new-game", "/new-session", "/manage-season", "/edit-game/"];
export const isSheetPath = (path: string) => SHEET_PATHS.some((p) => path.startsWith(p));

const OverlayTransitionContext = createContext<OverlayTransition>({
  pop: false,
  fromSheet: false,
  toSheet: false,
  instant: false,
});

export const OverlayTransitionProvider = OverlayTransitionContext.Provider;
export const useOverlayTransition = () => useContext(OverlayTransitionContext);
