import React from "react";
import { BrowserRouter as Router, Routes, Route, useNavigate, useLocation, Navigate, useNavigationType } from "react-router-dom";
import { AnimatePresence, motion, useMotionValue } from "framer-motion";
import "./styles/global.css";
import Header from "./components/Header/Header";
import type { TabType } from "./components/Header/NavBar";
import Players from "./components/Players/Players";
import Games from "./components/Games/Games";
import Stats from "./components/Stats/Stats";
import PlayerDetailsPage from "./pages/PlayerDetailsPage";
import PlayerCommandersPage from "./pages/PlayerCommandersPage";
import GameDetailsPage from "./pages/GameDetailsPage";
import ColorStatsPage from "./pages/ColorStatsPage";
import ComboStatsPage from "./pages/ComboStatsPage";
import AllCombinationsPage from "./pages/AllCombinationsPage";
import CommanderStatsPage from "./pages/CommanderStatsPage";
import StatsGroupPage from "./pages/StatsGroupPage";
import NewGamePage from "./pages/NewGamePage";
import NewSessionPage from "./pages/NewSessionPage";
import ManageSeasonPage from "./pages/ManageSeasonPage";
import EditGamePage from "./pages/EditGamePage";
import { SessionProvider } from "./context/SessionContext";
import { NavigationProvider } from "./context/NavigationContext";
import { OverlayTransitionProvider, isSheetPath, type OverlayTransition } from "./context/OverlayTransitionContext";
import { isSystemSwipeBack, markOwnBack } from "./context/edgeSwipe";
import { ArtPreferenceProvider } from "./context/ArtPreferenceContext";
import ConnectionBanner from "./components/ConnectionBanner/ConnectionBanner";
import { NewGameDraftProvider } from "./context/NewGameDraftContext";
import { useSwipeTabs } from "./hooks/useSwipeTabs";
import { historyIndex, setHistoryTitle, setHistoryEntry, getHistoryEntry, type HistoryEntry } from "./context/historyTitles";
import { SwipeBackContext, PeekLayerContext, type SwipeBack, type PeekLayer } from "./context/SwipeBackContext";

// Left-to-right order of the primary tabs — drives swipe neighbors and the
// slide-transition direction.
const TAB_ORDER: TabType[] = ['players', 'games', 'stats'];

const tabSlide = {
  enter: (dir: 1 | -1) => ({ opacity: 0, x: dir * 20 }),
  center: { opacity: 1, x: 0 },
  exit: (dir: 1 | -1) => ({ opacity: 0, x: dir * -20 }),
};

function MainLayout() {
  const navigate = useNavigate();
  const location = useLocation();

  // Determine active tab from URL path. Detail overlays (e.g. /stats/colors/W)
  // resolve to the tab they sit on top of, so a deep link restores the right tab.
  const getTabFromPath = (path: string): TabType => {
    if (path.startsWith('/games')) return 'games';
    if (path.startsWith('/stats')) return 'stats';
    if (path.startsWith('/players')) return 'players';
    return 'players';
  };

  const [activeTab, setActiveTab] = React.useState<TabType>(() => {
    // A link into a tab's page (a shared game, say) belongs to that tab; only
    // the forms fall back to the tab last used.
    if (/^\/(games|stats|players)(\/|$)/.test(location.pathname)) {
      return getTabFromPath(location.pathname);
    }
    const savedTab = localStorage.getItem('activeTab');
    if (savedTab === 'games' || savedTab === 'players' || savedTab === 'stats') {
      return savedTab as TabType;
    }
    return getTabFromPath(location.pathname);
  });

  // Sign of the slide transition: +1 when moving to a tab further right in
  // TAB_ORDER, -1 when moving left.
  const [direction, setDirection] = React.useState<1 | -1>(1);

  // Sync activeTab with URL and localStorage (only the bare tab routes; detail
  // overlays leave the underlying tab as-is).
  React.useEffect(() => {
    if (location.pathname === '/players' || location.pathname === '/games' || location.pathname === '/stats') {
      const pathTab = getTabFromPath(location.pathname);
      setActiveTab(pathTab);
      localStorage.setItem('activeTab', pathTab);
    }
  }, [location.pathname]);

  const isTabRoot = (path: string) => path === '/players' || path === '/games' || path === '/stats';
  const overlayOpen = !isTabRoot(location.pathname);
  const sheetOpen = isSheetPath(location.pathname);

  // History position of the tab list the overlays were opened from, so a tab
  // tap can pop straight back to it (like tapping a tab in an iOS app).
  const rootIdxRef = React.useRef<number | undefined>(undefined);
  const pendingTabRef = React.useRef<TabType | null>(null);
  React.useEffect(() => {
    if (!isTabRoot(location.pathname)) return;
    const idx = historyIndex();
    rootIdxRef.current = idx;
    const tab = getTabFromPath(location.pathname);
    setHistoryTitle(idx, tab[0].toUpperCase() + tab.slice(1));
    // Finish a "switch tab from deep inside another one": now that we're back
    // at the list, swap it for the requested tab in place.
    const pending = pendingTabRef.current;
    if (pending) {
      pendingTabRef.current = null;
      if (pending !== tab) {
        setDirection(TAB_ORDER.indexOf(pending) >= TAB_ORDER.indexOf(tab) ? 1 : -1);
        navigate(`/${pending}`, { replace: true });
        window.scrollTo(0, 0);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

  React.useEffect(() => {
    document.body.classList.toggle('sheet-open', sheetOpen);
  }, [sheetOpen]);

  const handleTabChange = (tab: TabType) => {
    if (overlayOpen) {
      const cur = historyIndex();
      const root = rootIdxRef.current;
      if (cur !== undefined && root !== undefined && root < cur) {
        if (tab !== activeTab) pendingTabRef.current = tab;
        markOwnBack();
        navigate(root - cur);
      } else {
        // Opened straight into a detail page (no list behind it in history).
        navigate(`/${tab}`, { replace: true });
      }
      return;
    }
    if (tab === activeTab) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setDirection(TAB_ORDER.indexOf(tab) >= TAB_ORDER.indexOf(activeTab) ? 1 : -1);
    navigate(`/${tab}`);
    // Switching tabs is a fresh view — start at the top (the tabs share the
    // window scroller, so without this the new tab would inherit the old tab's
    // offset). Overlay round-trips are handled by the body scroll-lock instead.
    window.scrollTo(0, 0);
  };

  const tabContentRef = React.useRef<HTMLDivElement>(null);
  useSwipeTabs(tabContentRef, (dir) => {
    const next = TAB_ORDER[TAB_ORDER.indexOf(activeTab) + dir];
    if (next) handleTabChange(next);
  });

  // Handler to open new game page
  const handleNewGame = () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    navigate('/new-game', { state: { from: location.pathname } });
  };

  return (
    <>
      <Header activeTab={activeTab} setActiveTab={handleTabChange} onNewGame={handleNewGame} hideNewGameButton={location.pathname.startsWith('/edit-game/')} />
      <div className="tab-content" ref={tabContentRef}>
        {/* `custom` hands the current direction to the already-unmounted tab, whose
            own props are frozen at its last render; without it, the outgoing tab
            slides using the previous switch's direction. */}
        <AnimatePresence mode="wait" initial={false} custom={direction}>
          <motion.div
            key={activeTab}
            custom={direction}
            variants={tabSlide}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.15, ease: "easeInOut" }}
            className="tab-content-inner"
          >
            {activeTab === 'players' ? <Players /> : activeTab === 'games' ? <Games /> : <Stats />}
          </motion.div>
        </AnimatePresence>
      </div>
    </>
  );
}

// The page a sheet was opened from, kept mounted under it so dragging the sheet
// down shows that page rather than the tab list. History entries are kept in
// memory only, so after a reload onto Edit Game the fromDetails flag stands in.
function underlayLocation(location: ReturnType<typeof useLocation>): ReturnType<typeof useLocation> | null {
  if (!isSheetPath(location.pathname)) return null;
  const idx = historyIndex();
  const prev = idx === undefined ? undefined : getHistoryEntry(idx - 1);
  if (prev && isOverlayPath(prev.pathname) && !isSheetPath(prev.pathname)) return prev;
  const m = location.pathname.match(/^\/edit-game\/([^/]+)$/);
  const fromDetails = !!(location.state as { fromDetails?: boolean } | null)?.fromDetails;
  // Its own key, so a reload straight onto the sheet doesn't share the sheet's
  // saved scroll offset.
  return m && fromDetails ? { ...location, pathname: `/games/${m[1]}`, key: `${location.key}:under` } : null;
}

function OverlayRoutes({ location }: { location: ReturnType<typeof useLocation> }) {
  return (
    <Routes location={location}>
      <Route path="/players/:playerName/commanders" element={<PlayerCommandersPage />} />
      <Route path="/players/:playerName" element={<PlayerDetailsPage />} />
      <Route path="/games/:gameId" element={<GameDetailsPage />} />
      <Route path="/stats/awards" element={<StatsGroupPage group="awards" />} />
      <Route path="/stats/season" element={<StatsGroupPage group="season" />} />
      <Route path="/stats/commanders" element={<StatsGroupPage group="commanders" />} />
      <Route path="/stats/colors" element={<StatsGroupPage group="colors" />} />
      <Route path="/stats/colors/:color" element={<ColorStatsPage />} />
      <Route path="/stats/combos" element={<AllCombinationsPage />} />
      <Route path="/stats/combos/:comboKey" element={<ComboStatsPage />} />
      <Route path="/stats/tiers/:tier" element={<ComboStatsPage />} />
      <Route path="/stats/commanders/:commanderKey" element={<CommanderStatsPage />} />
      <Route path="/new-game" element={<NewGamePage />} />
      <Route path="/new-session" element={<NewSessionPage />} />
      <Route path="/manage-season" element={<ManageSeasonPage />} />
      <Route path="/edit-game/:gameId" element={<EditGamePage />} />
    </Routes>
  );
}

const isOverlayPath = (p: string) =>
  p.startsWith('/players/') ||
  p.startsWith('/games/') ||
  p === '/stats/awards' ||
  p === '/stats/season' ||
  p === '/stats/commanders' ||
  p.startsWith('/stats/colors') ||
  p.startsWith('/stats/combos') ||
  p.startsWith('/stats/tiers/') ||
  p.startsWith('/stats/commanders/') ||
  p === '/new-game' ||
  p === '/new-session' ||
  p === '/manage-season' ||
  p.startsWith('/edit-game/');

function AnimatedRoutes() {
  const location = useLocation();
  const isDetailPage = isOverlayPath(location.pathname);

  React.useEffect(() => {
    setHistoryEntry(historyIndex(), location);
  }, [location]);

  // While a push page is swiped from the edge, the page Back lands on is
  // mounted underneath it. When the swipe completes, Back lands on that same
  // page: it has the same key below, so React keeps it rather than remounting.
  // Going back to a tab list needs nothing: MainLayout is always underneath.
  const drag = useMotionValue(0);
  const [peek, setPeek] = React.useState<{ entry: HistoryEntry; layer: PeekLayer } | null>(null);
  const swipeBack = React.useMemo<SwipeBack>(
    () => ({
      drag,
      begin: () => {
        const idx = historyIndex();
        if (idx === undefined) return;
        const entry = getHistoryEntry(idx - 1);
        if (entry && isOverlayPath(entry.pathname) && !isSheetPath(entry.pathname)) {
          setPeek({ entry, layer: { idx: idx - 1, drag } });
        }
      },
      cancel: () => setPeek(null),
    }),
    [drag]
  );
  const peeking = peek && peek.entry.key !== location.key ? peek : null;
  React.useEffect(() => {
    if (peek && !peeking) setPeek(null);
  }, [peek, peeking]);

  // A sheet opened from a page (Edit Game from a game's details, New Game from
  // a stats page) sits over it, so that page stays mounted underneath instead
  // of leaving as the sheet arrives.
  const underlay = underlayLocation(location);
  const baseLocation = underlay ?? location;

  const navType = useNavigationType();
  const prevPathRef = React.useRef(location.pathname);
  const transition = React.useMemo<OverlayTransition>(
    () => ({
      pop: navType !== "PUSH",
      fromSheet: isSheetPath(prevPathRef.current),
      toSheet: isSheetPath(location.pathname),
      instant: navType === "POP" && isSystemSwipeBack(),
    }),
    // Recompute only when the location changes, so prevPathRef is still the
    // page being left.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [location.key]
  );
  React.useEffect(() => {
    prevPathRef.current = location.pathname;
  }, [location.pathname]);

  return (
    <OverlayTransitionProvider value={transition}>
    <SwipeBackContext.Provider value={swipeBack}>
      {/* MainLayout is always rendered */}
      <MainLayout />

      {/* Detail pages overlay on top. The two children share their shape so the
          page under a swipe carries over as the page Back lands on. */}
      <AnimatePresence initial={false} custom={transition}>
        {peeking && peeking.entry.pathname !== baseLocation.pathname && (
          <motion.div key={peeking.entry.pathname}>
            <PeekLayerContext.Provider value={peeking.layer}>
              <OverlayRoutes location={peeking.entry} />
            </PeekLayerContext.Provider>
          </motion.div>
        )}
        {isDetailPage && (
          <motion.div key={baseLocation.pathname}>
            <PeekLayerContext.Provider value={null}>
              <OverlayRoutes location={baseLocation} />
            </PeekLayerContext.Provider>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false} custom={transition}>
        {underlay && (
          <motion.div key={location.pathname}>
            <OverlayRoutes location={location} />
          </motion.div>
        )}
      </AnimatePresence>
    </SwipeBackContext.Provider>
    </OverlayTransitionProvider>
  );
}

function App() {
  const [isReady, setIsReady] = React.useState(false);

  React.useEffect(() => {
    setIsReady(true);
    // We manage window scroll ourselves (the body scroll-lock preserves the
    // page under overlays; tab switches reset to top). Disable the browser's
    // native per-entry restoration so it can't fight us and reapply a stale
    // offset on Back.
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: isReady ? 1 : 0 }}
      transition={{ duration: 0.3 }}
      style={{ width: '100%', height: '100%' }}
    >
      <SessionProvider>
        <ConnectionBanner />
        <NavigationProvider>
          <ArtPreferenceProvider>
            <NewGameDraftProvider>
            <Router basename={process.env.NODE_ENV === 'production' ? "/magic-leaderboard" : "/"}>
              <Routes>
                <Route path="/" element={<AppRedirect />} />
                <Route path="/*" element={<AnimatedRoutes />} />
              </Routes>
            </Router>
            </NewGameDraftProvider>
          </ArtPreferenceProvider>
        </NavigationProvider>
      </SessionProvider>
    </motion.div>
  );
}

function AppRedirect() {
  const savedTab = localStorage.getItem('activeTab');
  const targetPath = savedTab === 'games' ? '/games' : savedTab === 'stats' ? '/stats' : '/players';
  return <Navigate to={targetPath} replace />;
}

export default App;
