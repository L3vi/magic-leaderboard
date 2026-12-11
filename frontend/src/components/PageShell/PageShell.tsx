import React, { ReactNode } from "react";
import { motion, useMotionValue, useTransform, type Variants, type Transition } from "framer-motion";
import { useEscapeKey } from "../../hooks/useEscapeKey";
import { useScrollRestoration } from "../../hooks/useScrollRestoration";
import { useSwipeDownToClose } from "../../hooks/useSwipeDownToClose";
import { useOverlayTransition, type OverlayTransition } from "../../context/OverlayTransitionContext";
import { historyIndex, getHistoryTitle, setHistoryTitle } from "../../context/historyTitles";
import { markOwnBack } from "../../context/edgeSwipe";
import "./PageShell.css";

interface PageShellProps {
  /** Centered header title. */
  title: string;
  /** Optional small line under the title (e.g. which season a form saves to). */
  subtitle?: string;
  /** Called on the back button and on Escape. */
  onClose: () => void;
  /**
   * Back button label (top-left). Defaults to the previous page's name for a
   * push page ("‹ Anson"), else "← Back".
   */
  backLabel?: string;
  /** Optional top-right header action (e.g. Edit / Delete). */
  headerAction?: ReactNode;
  /**
   * Content padding. "flush" = no padding (detail pages render their own),
   * "padded" = centered max-width form padding. Defaults to "padded".
   */
  contentVariant?: "flush" | "padded";
  /**
   * Optional faded art shown behind the page content for context/flavor
   * (e.g. a commander's card art on its stats page). Rendered under a dark,
   * site-themed overlay so it reads as a background tint, not a photo.
   */
  backdropImage?: string;
  /**
   * Optional accent color blended into the backdrop overlay (e.g. the mana
   * color on a color-stats page). Falls back to the site's purple theme.
   */
  backdropTint?: string;
  /**
   * "push" (default): slides in from the right over the page it came from and
   * closes with a swipe from the left edge. For browsing deeper into data.
   * "sheet": rises from the bottom as a card and closes by pulling it down.
   * For self-contained tasks (create / edit forms).
   */
  presentation?: "push" | "sheet";
  loading?: boolean;
  error?: string;
  /** Optional: not rendered while `loading` or `error` is shown. */
  children?: ReactNode;
}

// iOS's own navigation curve: quick start, long soft landing.
const EASE: Transition["ease"] = [0.32, 0.72, 0, 1];
const PUSH_T: Transition = { type: "tween", duration: 0.35, ease: EASE };
const SHEET_T: Transition = { type: "tween", duration: 0.4, ease: EASE };
const NO_T: Transition = { duration: 0 };
// How far the page underneath shifts left while another is pushed over it.
const UNDERLAP = 0.3;
const W = () => window.innerWidth;
const H = () => window.innerHeight;

// Which of the two overlay layers is on top during a transition: the incoming
// one, except when going back or leaving a sheet (the leaving page covers).
const layerVariants: Variants = {
  enter: (c: OverlayTransition) => ({ zIndex: c.pop || c.fromSheet ? 100 : 101 }),
  center: {},
  exit: (c: OverlayTransition) => ({ zIndex: c.pop || c.fromSheet ? 101 : 100 }),
};

const pushVariants: Variants = {
  enter: (c: OverlayTransition) => ({ x: c.pop ? -W() * UNDERLAP : c.fromSheet ? 0 : W() }),
  center: (c: OverlayTransition) => ({ x: 0, transition: c.instant ? NO_T : PUSH_T }),
  // Forward to a sheet: stay put underneath it (the -1 keeps the exit running
  // as long as the sheet's entrance, so this page doesn't vanish early).
  exit: (c: OverlayTransition) => ({
    x: c.pop ? W() : c.toSheet ? -1 : -W() * UNDERLAP,
    transition: c.instant ? NO_T : PUSH_T,
  }),
};

const sheetVariants: Variants = {
  enter: () => ({ y: H() }),
  center: (c: OverlayTransition) => ({ y: 0, transition: c.instant ? NO_T : SHEET_T }),
  exit: (c: OverlayTransition) => ({ y: H(), transition: c.instant ? NO_T : SHEET_T }),
};

// Body scroll lock is refcounted across PageShell instances. During an
// overlay→overlay navigation, framer-motion's AnimatePresence keeps the
// outgoing page mounted through its exit animation, so two PageShells exist
// at once. A plain add/remove would let the outgoing page's unmount strip the
// lock while the incoming page still needs it. Counting open shells and only
// releasing on the last close keeps the lock correct.
//
// "Lock & preserve": rather than saving the home scroll offset and re-applying
// it on close (race-prone — the save runs on scroll events that may not have
// fired before navigation), we pin the page exactly where it is. overflow:hidden
// alone doesn't stop iOS Safari from touch-scrolling the document behind a
// fixed overlay, so we set position:fixed at the current offset — the page
// physically can't move. On release we unpin and jump straight back, so the
// home page is exactly where it was, with nothing to re-apply.
let scrollLockCount = 0;
let lockedScrollY = 0;
const acquireScrollLock = () => {
  if (scrollLockCount === 0) {
    lockedScrollY = window.scrollY;
    document.documentElement.classList.add("modal-open");
    document.body.classList.add("modal-open");
    document.body.style.position = "fixed";
    document.body.style.top = `-${lockedScrollY}px`;
    document.body.style.left = "0";
    document.body.style.right = "0";
    document.body.style.width = "100%";
  }
  scrollLockCount += 1;
};
const releaseScrollLock = () => {
  scrollLockCount = Math.max(0, scrollLockCount - 1);
  if (scrollLockCount === 0) {
    document.documentElement.classList.remove("modal-open");
    document.body.classList.remove("modal-open");
    document.body.style.position = "";
    document.body.style.top = "";
    document.body.style.left = "";
    document.body.style.right = "";
    document.body.style.width = "";
    // Setting position:fixed reset the document scroll; jump back to where we
    // were so the page is exactly as the user left it.
    window.scrollTo(0, lockedScrollY);
  }
};

/**
 * Shared scaffold for every full-screen overlay page (create / edit / detail):
 * fixed overlay + entrance animation, body scroll lock, Escape-to-close, and a
 * sticky header with a back button (left), centered title, and an optional
 * action slot (right). Floating Cancel/Save bars are rendered by the page as
 * the last child of `children` (their sticky-bottom behavior is independent).
 */
const PageShell: React.FC<PageShellProps> = ({
  title,
  subtitle,
  onClose,
  backLabel,
  headerAction,
  contentVariant = "padded",
  backdropImage,
  backdropTint,
  presentation = "push",
  loading = false,
  error,
  children,
}) => {
  const isSheet = presentation === "sheet";
  const transition = useOverlayTransition();
  // Freeze the navigation this page was opened by, for its entrance.
  const [openedBy] = React.useState(transition);

  const [idx] = React.useState(historyIndex);
  React.useEffect(() => {
    if (!loading) setHistoryTitle(idx, title);
  }, [idx, title, loading]);
  const prevTitle = isSheet ? undefined : getHistoryTitle(idx === undefined ? undefined : idx - 1);
  // Like iOS: name the previous page when it fits, otherwise plain "Back" (a
  // long name would run into the centered title).
  const resolvedBackLabel =
    backLabel ?? (prevTitle && prevTitle.length <= 9 ? `‹ ${prevTitle}` : prevTitle ? "‹ Back" : "← Back");
  const shellRef = React.useRef<HTMLDivElement>(null);

  // Restore the scroll position when this page is revisited via Back. Overlay
  // pages remount on every navigation, so without this they always reset to
  // the top. The .page-shell root is the scroll container (the inner content
  // just grows).
  useScrollRestoration(shellRef, { freezeKey: true });

  // Lock body scroll while the overlay is open (refcounted — see above).
  React.useEffect(() => {
    acquireScrollLock();
    return releaseScrollLock;
  }, []);

  useEscapeKey(onClose);

  // Sheet: pull down to close; the sheet follows the finger through `offset`.
  // Push pages have no swipe of ours: iOS's own edge swipe goes Back, in Safari
  // and the home-screen app, and running both slid the page out twice.
  const offset = useMotionValue(0);
  useSwipeDownToClose(shellRef, offset, onClose, isSheet, ".page-shell__header");
  // Dim what's underneath, fading out as the page is dragged away.
  const scrimOpacity = useTransform(offset, (v) => {
    const span = isSheet ? H() : W();
    const max = isSheet ? 0.5 : 0.2;
    return max * Math.min(1, Math.max(0, 1 - v / span));
  });

  // iOS keyboard: a fixed, full-height overlay keeps its layout-viewport height
  // when the keyboard shrinks the *visual* viewport, so everything under the
  // keyboard is unreachable (the page has nothing to scroll). Size the shell to
  // the visual viewport while it's smaller than the window, so the content
  // scrolls above the keyboard and the sticky action bar sits on top of it.
  React.useEffect(() => {
    const vv = window.visualViewport;
    const el = shellRef.current;
    if (!vv || !el) return;
    const sync = () => {
      const shrunk = vv.height < window.innerHeight - 1;
      el.style.top = shrunk ? `${vv.offsetTop}px` : "";
      el.style.height = shrunk ? `${vv.height}px` : "";
      el.style.bottom = shrunk ? "auto" : "";
    };
    // The sticky Cancel/Save bar sits right above the keyboard, so a field iOS
    // scrolls "into view" can still end up under it. Nudge the focused field up
    // until it clears the bar.
    const keepFocusedClear = () => {
      const field = document.activeElement as HTMLElement | null;
      const bar = el.querySelector<HTMLElement>(".form-actions-form");
      if (!field || !bar || !el.contains(field) || !field.matches("input, textarea")) return;
      const overlap = field.getBoundingClientRect().bottom - bar.getBoundingClientRect().top + 12;
      if (overlap > 0) el.scrollBy({ top: overlap, behavior: "smooth" });
    };
    let focusTimer: number | undefined;
    const onFocusIn = () => {
      // Wait for the keyboard to finish opening and the shell to resize.
      window.clearTimeout(focusTimer);
      focusTimer = window.setTimeout(keepFocusedClear, 350);
    };
    const onResize = () => {
      sync();
      keepFocusedClear();
    };
    sync();
    vv.addEventListener("resize", onResize);
    vv.addEventListener("scroll", sync);
    el.addEventListener("focusin", onFocusIn);
    return () => {
      window.clearTimeout(focusTimer);
      vv.removeEventListener("resize", onResize);
      vv.removeEventListener("scroll", sync);
      el.removeEventListener("focusin", onFocusIn);
    };
  }, []);

  const contentClass = `page-shell__content page-shell__content--${contentVariant}`;
  const shellClass = [
    "page-shell",
    isSheet ? "page-shell--sheet" : "page-shell--push",
    backdropImage ? "page-shell--has-backdrop" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <motion.div
      className="page-layer"
      variants={layerVariants}
      custom={openedBy}
      initial="enter"
      animate="center"
      exit="exit"
    >
      <motion.div className="page-layer__scrim" style={{ opacity: scrimOpacity }} aria-hidden="true" />
    <motion.div
      ref={shellRef}
      className={shellClass}
      variants={isSheet ? sheetVariants : pushVariants}
      custom={openedBy}
      style={{
        ...(isSheet ? { y: offset } : { x: offset }),
        ...(backdropTint ? ({ "--backdrop-tint": backdropTint } as React.CSSProperties) : {}),
      }}
    >
      {isSheet && <div className="page-shell__grabber" aria-hidden="true" />}
      {backdropImage && (
        <div className="page-shell__backdrop" aria-hidden="true">
          <div
            className="page-shell__backdrop-image"
            style={{ backgroundImage: `url(${backdropImage})` }}
          />
          <div className="page-shell__backdrop-overlay" />
        </div>
      )}
      <div className="page-shell__header">
        <button
          className="btn btn-secondary page-shell__back"
          onClick={() => {
            markOwnBack();
            onClose();
          }}
          aria-label={prevTitle ? `Back to ${prevTitle}` : resolvedBackLabel}
        >
          {resolvedBackLabel}
        </button>
        {subtitle ? (
          <div className="page-shell__titles">
            <h1>{title}</h1>
            <span className="page-shell__subtitle">{subtitle}</span>
          </div>
        ) : (
          <h1>{title}</h1>
        )}
        {headerAction ? (
          <div className="page-shell__action">{headerAction}</div>
        ) : (
          // Spacer keeps the title centered when there's no right-side action.
          <div className="page-shell__action-spacer" aria-hidden="true" />
        )}
      </div>

      <div className={contentClass}>
        {loading ? (
          <div className="loading">Loading...</div>
        ) : error ? (
          <div className="error">{error}</div>
        ) : (
          children
        )}
      </div>
    </motion.div>
    </motion.div>
  );
};

export default PageShell;
