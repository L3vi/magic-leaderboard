import React, { ReactNode } from "react";
import { motion, usePresence, useMotionValue, useTransform, type Variants, type Transition } from "framer-motion";
import { useEscapeKey } from "../../hooks/useEscapeKey";
import { useScrollRestoration } from "../../hooks/useScrollRestoration";
import { useSwipeDownToClose } from "../../hooks/useSwipeDownToClose";
import { useSwipeToClose } from "../../hooks/useSwipeToClose";
import { useSwipeBack, usePeekLayer } from "../../context/SwipeBackContext";
import { useOverlayTransition, type OverlayTransition } from "../../context/OverlayTransitionContext";
import { historyIndex, getHistoryTitle, setHistoryTitle } from "../../context/historyTitles";
import { markOwnBack } from "../../context/edgeSwipe";
import {
  peekLaunchOrigin,
  clearLaunchOrigin,
  findLauncher,
  readLaunchOrigin,
  copyLauncherContents,
  type LaunchOrigin,
} from "../../context/launchOrigin";
import "./PageShell.css";

interface PageShellProps {
  /** Centered header title. */
  title: string;
  /** Optional small line under the title (e.g. which season a form saves to). */
  subtitle?: string;
  /** Called on the back button and on Escape. */
  onClose: () => void;
  /**
   * Back button text (top-left), drawn after the back chevron. Defaults to the
   * previous page's name for a push page ("Anson"), else "Back".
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
  /**
   * Sheet only: open by growing out of the button that launched it (when it
   * was a tap) instead of sliding up, with that button turning into the
   * form's submit button.
   */
  growFromLauncher?: boolean;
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
  enter: (c: OverlayTransition) => ({ x: c.fromSheet ? 0 : c.pop ? -W() * UNDERLAP : W() }),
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

// Opened from a button: the sheet stays in place and grows out of the button
// (see the expand effect) instead of rising from the bottom.
// Their exit is the shrink back into the button (see the close effect); iOS's
// own back swipe has already animated the page away.
const shrinkExit = (c: OverlayTransition) => (c.instant ? { opacity: 0, transition: NO_T } : {});
const expandVariants: Variants = {
  enter: { y: 0 },
  center: { y: 0 },
  exit: shrinkExit,
};
// Opened without a tap to grow from (a link, a reload): just appear.
const appearVariants: Variants = {
  enter: { y: 0, opacity: 0 },
  center: { opacity: 1, transition: { duration: 0.15 } },
  exit: shrinkExit,
};
const box = (x: DOMRect) => ({
  top: `${x.top}px`,
  left: `${x.left}px`,
  width: `${x.width}px`,
  height: `${x.height}px`,
});
const GROW_MS = 400;
// The wipe and the form cross-fade over most of the grow/shrink, so each shows
// through the other instead of one waiting for the other.
const FADE_MS = GROW_MS * 0.7;
const FADE_START_MS = GROW_MS - FADE_MS;
const GROW_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
// Opening: the wipe stays near-solid purple until it's almost full size (still
// ~80% at 70% of the way), then gives way to the form. Faded on a straight
// ease-in-out it was mostly see-through while still small, and barely read as
// the button turning into the sheet.
const REVEAL_EASE = "cubic-bezier(0.7, 0, 0.85, 0.15)";
const SHEET_RADIUS = 14;
// Clips the sheet (on screen at s, drawn at scale k) to the rect b, so it
// never shows past the wipe. clip-path works in the sheet's unscaled pixels.
const clipTo = (b: DOMRect, s: DOMRect, radius: string, k = 1) =>
  `inset(${(b.top - s.top) / k}px ${(s.right - b.right) / k}px ${(s.bottom - b.bottom) / k}px ${(b.left - s.left) / k}px round ${radius})`;
// Phones (the round "+"): the sheet opens as a circle spreading out from the
// button instead of the button's box stretching into it. Same width as the
// desktop breakpoint in PageShell.css.
const rippleOpen = () => window.innerWidth < 640;
// Gentler than GROW_EASE: on that curve the circle covered ~90% of the screen in
// the first third of the time and read as a flash rather than a spreading circle.
const RIPPLE_EASE = "cubic-bezier(0.25, 0.1, 0.25, 1)";
const circleAt = (x: number, y: number, radius: number) => `circle(${radius}px at ${x}px ${y}px)`;
// Radius that reaches the farthest corner of a w×h box from (x, y).
const coverRadius = (x: number, y: number, w: number, h: number) =>
  Math.max(Math.hypot(x, y), Math.hypot(w - x, y), Math.hypot(x, h - y), Math.hypot(w - x, h - y));
// Pulling a grown sheet down plays part of the close as it follows the finger:
// by PULL_SPAN of the screen's height it has shrunk by PULL_SHRINK and moved
// that share of the way across to the button.
const PULL_SPAN = 0.6;
const PULL_SHRINK = 0.3;
const PULL_RADIUS = 24;
// How far toward the button's purple the sheet has turned at full pull.
const PULL_TINT = 0.7;
const pullRadii = (p: number, k = 1) => {
  const top = (SHEET_RADIUS + PULL_RADIUS * p) * k;
  const bottom = PULL_RADIUS * p * k;
  return `${top}px ${top}px ${bottom}px ${bottom}px`;
};

// Body scroll lock is refcounted across PageShell instances. During an
// overlay→overlay navigation, framer-motion's AnimatePresence keeps the
// outgoing page mounted through its exit animation, so two PageShells exist
// at once. A plain add/remove would let the outgoing page's unmount strip the
// lock while the incoming page still needs it. Counting open shells and only
// releasing on the last close keeps the lock correct.
//
// The page stays where it is underneath (overflow: hidden), and the overlay is
// placed at the current scroll offset rather than pinned with position: fixed.
// iOS 26 Safari never draws fixed content below its bottom toolbar, so a fixed
// overlay (or a page pinned fixed to lock it) stops at the toolbar's top edge
// with a solid band beneath; document content scrolls on under it.
let scrollLockCount = 0;
let lockedScrollY = 0;
const acquireScrollLock = () => {
  if (scrollLockCount === 0) {
    lockedScrollY = window.scrollY;
    document.documentElement.classList.add("modal-open");
    document.body.classList.add("modal-open");
    document.documentElement.style.setProperty("--lock-y", `${lockedScrollY}px`);
  }
  scrollLockCount += 1;
};
const releaseScrollLock = () => {
  scrollLockCount = Math.max(0, scrollLockCount - 1);
  if (scrollLockCount === 0) {
    document.documentElement.classList.remove("modal-open");
    document.body.classList.remove("modal-open");
    document.documentElement.style.removeProperty("--lock-y");
  }
};

// "overlay-open" counts only shells that aren't closing, so the desktop New
// Game button returns the moment Back is pressed instead of after the outgoing
// page's exit animation (modal-open lasts until unmount).
let openShellCount = 0;
const setOverlayOpen = (delta: number) => {
  openShellCount = Math.max(0, openShellCount + delta);
  document.documentElement.classList.toggle("overlay-open", openShellCount > 0);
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
  growFromLauncher = false,
  loading = false,
  error,
  children,
}) => {
  const isSheet = presentation === "sheet";
  const transition = useOverlayTransition();
  // Freeze the navigation this page was opened by, for its entrance.
  const [openedBy] = React.useState(transition);

  // Drawn under a page being swiped away: this is the page Back lands on.
  const peekLayer = usePeekLayer();
  const swipeBack = useSwipeBack();
  const [idx] = React.useState(() => peekLayer?.idx ?? historyIndex());
  React.useEffect(() => {
    if (!loading) setHistoryTitle(idx, title);
  }, [idx, title, loading]);
  const prevTitle = isSheet ? undefined : getHistoryTitle(idx === undefined ? undefined : idx - 1);
  // Like iOS: name the previous page when it fits, otherwise plain "Back" (a
  // long name would run into the centered title).
  const resolvedBackLabel =
    backLabel ?? (prevTitle && prevTitle.length <= 9 ? prevTitle : "Back");
  const shellRef = React.useRef<HTMLDivElement>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const scrimRef = React.useRef<HTMLDivElement>(null);
  const [reducedMotion] = React.useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
  const growing = growFromLauncher && !reducedMotion;
  const [origin] = React.useState<LaunchOrigin | null>(() =>
    growing && !transition.pop ? peekLaunchOrigin() : null
  );
  // The button the ghost/chip copy while one of the animations runs.
  const [fx, setFx] = React.useState<LaunchOrigin | null>(origin);
  const [isPresent, safeToRemove] = usePresence();
  const closing = !isPresent;
  const closingRef = React.useRef(false);
  closingRef.current = closing;
  // An open cut short by a close mustn't clear the copy the close is using.
  const endOpen = () => {
    if (!closingRef.current) setFx(null);
  };

  // iOS 26 Safari settles on whether to draw page content under its bottom
  // toolbar while a sheet slides up, and with the sheet still off screen it
  // finds the app's nav bar (fixed, at the bottom) and paints a solid band there
  // until something else makes it look again. Sheets that grow from the "+"
  // cover the nav from their first frame, and need it laid out to grow from.
  React.useLayoutEffect(() => {
    if (!isSheet || growing || closing) return;
    document.body.classList.add("sheet-sliding");
    return () => document.body.classList.remove("sheet-sliding");
  }, [isSheet, growing, closing]);

  // Grow from the launch button: a solid copy of the button grows from its
  // spot to the sheet's size and fades as it goes, so the form shows through
  // before it lands. Runs before paint so the sheet never flashes.
  const ghostRef = React.useRef<HTMLDivElement>(null);
  const chipRef = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    clearLaunchOrigin();
    const el = shellRef.current;
    const ghost = ghostRef.current;
    if (!origin || !el || !ghost) return;
    // Measured before the scroll lock (a passive effect) moves the layer down
    // to the scroll offset, so taken relative to the layer: where it will sit
    // on screen. Raw viewport coordinates put the wipe scrollY too high.
    const layerTop = el.closest(".page-layer")?.getBoundingClientRect().top ?? 0;
    const raw = el.getBoundingClientRect();
    const s = new DOMRect(raw.x, raw.y - layerTop, raw.width, raw.height);
    const b = origin.rect;
    const r = Math.min(origin.radius, b.width / 2, b.height / 2);
    // The real button hides; global.css also keeps the page behind visible
    // (it's normally hidden under sheets) until the reveal.
    document.body.classList.add("sheet-expanding");
    const sheetBox = { ...box(s), borderRadius: `${SHEET_RADIUS}px ${SHEET_RADIUS}px 0px 0px` };
    let grow: Animation;
    let hideSheet: Animation;
    if (rippleOpen()) {
      // The wipe covers the sheet from the start; a circle clipped out of both
      // it and the sheet does the growing.
      const cx = b.left + b.width / 2 - s.left;
      const cy = b.top + b.height / 2 - s.top;
      const from = circleAt(cx, cy, r);
      const to = circleAt(cx, cy, coverRadius(cx, cy, s.width, s.height));
      grow = ghost.animate(
        [
          { ...sheetBox, clipPath: from },
          { ...sheetBox, clipPath: to },
        ],
        { duration: GROW_MS, easing: RIPPLE_EASE, fill: "forwards" }
      );
      hideSheet = el.animate([{ clipPath: from }, { clipPath: to }], { duration: GROW_MS, easing: RIPPLE_EASE });
    } else {
      grow = ghost.animate(
        [{ ...box(b), borderRadius: `${r}px ${r}px ${r}px ${r}px` }, sheetBox],
        { duration: GROW_MS, easing: GROW_EASE, fill: "forwards" }
      );
      hideSheet = el.animate(
        [
          { clipPath: clipTo(b, s, `${r}px ${r}px ${r}px ${r}px`) },
          { clipPath: clipTo(s, s, `${SHEET_RADIUS}px ${SHEET_RADIUS}px 0px 0px`) },
        ],
        { duration: GROW_MS, easing: GROW_EASE }
      );
    }
    const scrim = scrimRef.current;
    const dim = scrim?.animate([{ opacity: 0 }, { opacity: getComputedStyle(scrim).opacity }], {
      duration: GROW_MS,
      easing: GROW_EASE,
    });
    const reveal = ghost.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: GROW_MS,
      easing: REVEAL_EASE,
      fill: "both",
    });
    const all: (Animation | undefined)[] = [grow, hideSheet, dim, reveal];

    // The launch button itself stays put while the sheet grows out of it, then
    // turns into the form's submit button: reshapes onto it while "+" gives
    // way to its label. The real submit button hides until the copy lands.
    const chip = chipRef.current;
    const submit = el.querySelector<HTMLElement>(".form-actions .btn-primary");
    let raf = 0;
    let finish = endOpen;
    if (chip && submit) {
      const ts = getComputedStyle(submit);
      const [plus, text] = Array.from(chip.children) as HTMLElement[];
      plus.replaceChildren(copyLauncherContents(origin.source));
      text.textContent = submit.textContent;
      text.style.fontSize = ts.fontSize;
      text.style.fontWeight = ts.fontWeight;
      submit.style.visibility = "hidden";
      // Reshapes alongside the wipe; its surface returns as the wipe fades.
      const morph = { duration: GROW_MS, fill: "both" as const };
      // While the sheet grows the "+" is just a mark on it (the wipe is the
      // button); the button's own surface comes back as it becomes the pill.
      all.push(
        chip.animate(
          [
            { backgroundColor: "transparent", borderColor: "transparent", boxShadow: "none" },
            { backgroundColor: ts.backgroundColor, borderColor: ts.borderTopColor, boxShadow: ts.boxShadow },
          ],
          { duration: FADE_MS, delay: FADE_START_MS, easing: "ease-in-out", fill: "both" }
        ),
        plus.animate([{ opacity: 1 }, { opacity: 0 }], { ...morph, duration: GROW_MS * 0.4 }),
        text.animate([{ opacity: 0 }, { opacity: 1 }], {
          ...morph,
          duration: GROW_MS * 0.6,
          delay: GROW_MS * 0.4,
        })
      );
      // Tracked per frame rather than measured once: the submit button can
      // still move while the form fills in (e.g. a restored draft).
      const ease = (x: number) => 1 - Math.pow(1 - x, 3);
      const lerp = (a: number, z: number, k: number) => a + (z - a) * k;
      let t0 = 0;
      const step = (now: number) => {
        t0 ||= now;
        const k = ease(Math.min(1, (now - t0) / GROW_MS));
        const t = submit.getBoundingClientRect();
        const tr = Math.min(parseFloat(ts.borderTopLeftRadius) || 0, t.height / 2);
        chip.style.top = `${lerp(b.top, t.top, k)}px`;
        chip.style.left = `${lerp(b.left, t.left, k)}px`;
        chip.style.width = `${lerp(b.width, t.width, k)}px`;
        chip.style.height = `${lerp(b.height, t.height, k)}px`;
        chip.style.borderRadius = `${lerp(r, tr, k)}px`;
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
      finish = () => {
        cancelAnimationFrame(raf);
        submit.style.visibility = "";
        endOpen();
      };
    }
    reveal.onfinish = () => {
      document.body.classList.remove("sheet-expanding");
      finish();
    };
    return () => {
      document.body.classList.remove("sheet-expanding");
      if (submit) submit.style.visibility = "";
      reveal.onfinish = null;
      cancelAnimationFrame(raf);
      all.forEach((a) => a?.cancel());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Closing (any way: Cancel, Back, a pull down, after saving): the open
  // animation in reverse. The form shrinks back into the button, fading to its
  // purple as it goes, while "Create Game" turns back into "+".
  React.useLayoutEffect(() => {
    if (!closing) return;
    const launcher = growing && !transition.instant ? findLauncher() : null;
    if (launcher) {
      // Set now, not with the animation a render later, so the page's colors
      // (global.css) never see a sheet that's closing as a plain overlay.
      document.body.classList.add("sheet-expanding");
      setFx(readLaunchOrigin(launcher));
    } else safeToRemove?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closing]);

  React.useLayoutEffect(() => {
    const el = shellRef.current;
    const ghost = ghostRef.current;
    if (!closing || !fx || !el || !ghost) return;
    const s = el.getBoundingClientRect();
    const b = fx.rect;
    const r = Math.min(fx.radius, b.width / 2, b.height / 2);
    // A pull down may have already shrunk it part way; carry on from there.
    const k = s.width / (el.offsetWidth || s.width);
    const p = pull.get();
    document.body.classList.add("sheet-expanding");
    const all: (Animation | undefined)[] = [
      ghost.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: "ease-in-out", fill: "both" }),
    ];
    let shrink: Animation;
    if (rippleOpen()) {
      // The sheet's own clip is in its unscaled pixels, hence the /k. A pulled
      // sheet has shrunk in from the screen's right and bottom edges, where the
      // button sits, so the ghost reaches them too, or the circle would flatten
      // against the sheet's edge on its way in.
      const cx = b.left + b.width / 2 - s.left;
      const cy = b.top + b.height / 2 - s.top;
      const R = coverRadius(cx, cy, s.width, s.height);
      const right = Math.max(s.right, b.right, W());
      const bottom = Math.max(s.bottom, b.bottom, H());
      const u = new DOMRect(s.left, s.top, right - s.left, bottom - s.top);
      const ux = cx + s.left - u.left;
      const uy = cy + s.top - u.top;
      const ghostBox = { ...box(u), borderRadius: pullRadii(p, k) };
      all.push(
        el.animate(
          [{ clipPath: circleAt(cx / k, cy / k, R / k) }, { clipPath: circleAt(cx / k, cy / k, r / k), opacity: 0 }],
          { duration: GROW_MS, easing: RIPPLE_EASE, fill: "forwards" }
        )
      );
      shrink = ghost.animate(
        [
          { ...ghostBox, clipPath: circleAt(ux, uy, R) },
          { ...ghostBox, clipPath: circleAt(ux, uy, r) },
        ],
        { duration: GROW_MS, easing: RIPPLE_EASE, fill: "both" }
      );
    } else {
      all.push(
        el.animate(
          [
            { clipPath: clipTo(s, s, pullRadii(p), k) },
            { clipPath: clipTo(b, s, `${r / k}px ${r / k}px ${r / k}px ${r / k}px`, k), opacity: 0 },
          ],
          { duration: GROW_MS, easing: GROW_EASE, fill: "forwards" }
        )
      );
      shrink = ghost.animate(
        [
          { ...box(s), borderRadius: pullRadii(p, k) },
          { ...box(b), borderRadius: `${r}px ${r}px ${r}px ${r}px` },
        ],
        { duration: GROW_MS, easing: GROW_EASE, fill: "both" }
      );
    }
    all.push(shrink);
    const scrim = scrimRef.current;
    if (scrim) {
      all.push(
        scrim.animate([{ opacity: getComputedStyle(scrim).opacity }, { opacity: 0 }], {
          duration: GROW_MS,
          easing: GROW_EASE,
          fill: "forwards",
        })
      );
    }
    const chip = chipRef.current;
    const submit = el.querySelector<HTMLElement>(".form-actions .btn-primary");
    if (chip && submit) {
      const t = submit.getBoundingClientRect();
      const ts = getComputedStyle(submit);
      const tr = Math.min(parseFloat(ts.borderTopLeftRadius) || 0, t.height / 2);
      const [plus, text] = Array.from(chip.children) as HTMLElement[];
      plus.replaceChildren(copyLauncherContents(fx.source));
      text.textContent = submit.textContent;
      text.style.fontSize = ts.fontSize;
      text.style.fontWeight = ts.fontWeight;
      submit.style.visibility = "hidden";
      const morph = { duration: GROW_MS, fill: "both" as const };
      all.push(
        chip.animate(
          [
            { backgroundColor: ts.backgroundColor, borderColor: ts.borderTopColor, boxShadow: ts.boxShadow },
            { backgroundColor: "transparent", borderColor: "transparent", boxShadow: "none" },
          ],
          { duration: FADE_MS, easing: "ease-in-out", fill: "both" }
        ),
        chip.animate(
          [
            { ...box(t), borderRadius: `${tr}px` },
            { ...box(b), borderRadius: `${r}px` },
          ],
          { ...morph, easing: GROW_EASE }
        ),
        text.animate([{ opacity: 1 }, { opacity: 0 }], { ...morph, duration: GROW_MS * 0.6 }),
        plus.animate([{ opacity: 0 }, { opacity: 1 }], {
          ...morph,
          duration: GROW_MS * 0.4,
          delay: GROW_MS * 0.6,
        })
      );
    }
    // The flag stays until unmount (the cleanup below): clearing it a frame
    // early lets the page's overlay colors flash in.
    shrink.onfinish = () => safeToRemove?.();
    return () => {
      shrink.onfinish = null;
      document.body.classList.remove("sheet-expanding");
      all.forEach((a) => a?.cancel());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closing, fx]);

  // Restore the scroll position when this page is revisited via Back. Overlay
  // pages remount on every navigation, so without this they always reset to
  // the top. The .page-shell root is the scroll container (the inner content
  // just grows).
  useScrollRestoration(scrollRef, { freezeKey: true });

  // Lock body scroll while the overlay is open (refcounted — see above).
  React.useEffect(() => {
    acquireScrollLock();
    return releaseScrollLock;
  }, []);

  React.useLayoutEffect(() => {
    if (closing) return;
    setOverlayOpen(1);
    return () => setOverlayOpen(-1);
  }, [closing]);

  // A page can stay mounted under a sheet; only the top one closes.
  useEscapeKey(() => {
    const shells = document.querySelectorAll(".page-shell");
    if (shells[shells.length - 1] === shellRef.current) onClose();
  });

  // Push: swipe right from the left edge. Sheet: pull down. The page follows
  // the finger through `offset`, which is also what the open/close animation drives.
  const offset = useMotionValue(0);
  useSwipeToClose(shellRef, offset, onClose, swipeBack, !isSheet && !growing && !peekLayer);
  // Under a swipe, start a third of the way off to the left and slide in with
  // the drag, as in iOS.
  const peekX = useTransform(peekLayer?.drag ?? offset, (v) =>
    peekLayer ? -W() * UNDERLAP * (1 - Math.min(1, v / W())) : 0
  );
  useSwipeDownToClose(scrollRef, offset, onClose, isSheet, ".page-shell__header", !growing);
  // A pull shrinks the sheet off the nav bar, and Safari spots it the same way
  // ("sheet-sliding" above), so the nav hides for the length of the pull.
  React.useEffect(() => {
    if (!growing || closing) return;
    const unsub = offset.on("change", (v) => document.body.classList.toggle("sheet-sliding", v > 0));
    return () => {
      unsub();
      document.body.classList.remove("sheet-sliding");
    };
  }, [growing, closing, offset]);
  const pull = useTransform(offset, (v) => (growing ? Math.min(1, Math.max(0, v / (H() * PULL_SPAN))) : 0));
  const pullScale = useTransform(pull, (p) => 1 - PULL_SHRINK * p);
  const pullRadius = useTransform(pull, (p) => pullRadii(p));
  // Measured once per pull: where the button is doesn't change mid-drag.
  const pullTarget = React.useRef<number | null>(null);
  const tintRef = React.useRef<HTMLDivElement>(null);
  const pullTint = useTransform(pull, (p) => PULL_TINT * p);
  const pullX = useTransform(pull, (p) => {
    if (p === 0) {
      pullTarget.current = null;
      return 0;
    }
    if (pullTarget.current === null) {
      const launcher = findLauncher();
      const t = launcher?.getBoundingClientRect();
      pullTarget.current = t ? t.left + t.width / 2 - W() / 2 : 0;
      if (launcher && tintRef.current) {
        const bg = readLaunchOrigin(launcher).background;
        tintRef.current.style.background = `linear-gradient(${bg}, ${bg}), var(--background)`;
      }
    }
    return pullTarget.current * PULL_SHRINK * p;
  });
  // Dim what's underneath, fading out as the page is dragged away.
  const scrimOpacity = useTransform(offset, (v) => {
    const span = isSheet ? H() : W();
    // The scrim's own color is 50% black (see PageShell.css).
    const max = isSheet ? 1 : 0.4;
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
    const scroller = scrollRef.current;
    if (!vv || !el || !scroller) return;
    const sync = () => {
      const shrunk = vv.height < window.innerHeight - 1;
      // iOS scrolls the locked page to bring a focused field into view and
      // leaves it there when the keyboard closes, which would carry the overlay
      // (placed on the page, not fixed) off screen with it.
      if (!shrunk && window.scrollY !== lockedScrollY) window.scrollTo(0, lockedScrollY);
      el.style.top = shrunk ? `${vv.offsetTop}px` : "";
      el.style.height = shrunk ? `${vv.height}px` : "";
      el.style.bottom = shrunk ? "auto" : "";
      document.body.classList.toggle("keyboard-open", shrunk);
    };
    // The sticky Cancel/Save bar sits right above the keyboard, so a field iOS
    // scrolls "into view" can still end up under it. Nudge the focused field up
    // until it clears the bar.
    const keepFocusedClear = () => {
      const field = document.activeElement as HTMLElement | null;
      const bar = el.querySelector<HTMLElement>(".form-actions-form");
      if (!field || !bar || !el.contains(field) || !field.matches("input, textarea")) return;
      const overlap = field.getBoundingClientRect().bottom - bar.getBoundingClientRect().top + 12;
      if (overlap > 0) scroller.scrollBy({ top: overlap, behavior: "smooth" });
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
    window.addEventListener("scroll", sync);
    el.addEventListener("focusin", onFocusIn);
    return () => {
      document.body.classList.remove("keyboard-open");
      window.clearTimeout(focusTimer);
      vv.removeEventListener("resize", onResize);
      vv.removeEventListener("scroll", sync);
      window.removeEventListener("scroll", sync);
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
      initial={peekLayer ? false : "enter"}
      style={peekLayer ? { zIndex: 99 } : undefined}
      animate="center"
      exit="exit"
    >
      <motion.div ref={scrimRef} className="page-layer__scrim" style={{ opacity: scrimOpacity }} aria-hidden="true" />
      {fx && (
        <div
          ref={ghostRef}
          className="page-layer__launch-ghost"
          style={{
            // The button is translucent over the page; flatten it onto the page
            // color so the wipe matches what was on screen.
            background: `linear-gradient(${fx.background}, ${fx.background}), var(--background)`,
            border: fx.border,
            boxShadow: fx.boxShadow,
            color: fx.color,
          }}
          aria-hidden="true"
        />
      )}
      {fx && (
        <div
          ref={chipRef}
          className="page-layer__launch-chip"
          style={{
            border: fx.border,
            color: fx.color,
            top: fx.rect.top,
            left: fx.rect.left,
            width: fx.rect.width,
            height: fx.rect.height,
            borderRadius: fx.radius,
          }}
          aria-hidden="true"
        >
          <span className="page-layer__launch-plus" />
          <span className="page-layer__launch-text" />
        </div>
      )}
    <motion.div
      ref={shellRef}
      className={shellClass}
      variants={
        origin ? expandVariants : growing ? appearVariants : isSheet ? sheetVariants : pushVariants
      }
      custom={openedBy}
      {...(peekLayer ? { initial: false, exit: { opacity: 0, transition: NO_T } } : {})}
      style={{
        ...(isSheet ? { y: offset } : { x: peekLayer ? peekX : offset }),
        ...(growing
          ? { x: pullX, scale: pullScale, originY: 0, borderRadius: pullRadius }
          : {}),
        ...(backdropTint ? ({ "--backdrop-tint": backdropTint } as React.CSSProperties) : {}),
      }}
    >
      {growing && (
        <motion.div ref={tintRef} className="page-shell__pull-tint" style={{ opacity: pullTint }} aria-hidden="true" />
      )}
      {backdropImage && (
        <div className="page-shell__backdrop" aria-hidden="true">
          <div
            className="page-shell__backdrop-image"
            style={{ backgroundImage: `url(${backdropImage})` }}
          />
          <div className="page-shell__backdrop-overlay" />
        </div>
      )}
      <div ref={scrollRef} className="page-shell__scroll">
      {isSheet && <div className="page-shell__grabber" aria-hidden="true" />}
      <div className="page-shell__header">
        <button
          className="btn btn-secondary page-shell__back"
          onClick={() => {
            markOwnBack();
            onClose();
          }}
          aria-label={prevTitle ? `Back to ${prevTitle}` : resolvedBackLabel}
        >
          <svg className="page-shell__back-icon" viewBox="0 0 10 18" aria-hidden="true">
            <path d="M8.5 1.5 1.5 9l7 7.5" />
          </svg>
          <span className="page-shell__back-label">{resolvedBackLabel}</span>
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
      </div>
    </motion.div>
    </motion.div>
  );
};

export default PageShell;
