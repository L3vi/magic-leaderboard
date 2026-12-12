
import React from "react";
import "./NavBar.css";
import { useCollapseOnScroll } from "../../hooks/useCollapseOnScroll";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { setLaunchOrigin } from "../../context/launchOrigin";
import { useNewGameDraft } from "../../context/NewGameDraftContext";

const PencilIcon: React.FC<{ size: number }> = ({ size }) => (
	<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
		<path d="M12 20h9" />
		<path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
	</svg>
);

/** The three primary content tabs. */
export type TabType = "players" | "games" | "stats";

/**
 * NavBarProps defines the props for the NavBar component.
 * @property activeTab - The currently active tab.
 * @property setActiveTab - Function to set the active tab.
 */
interface NavBarProps {
	activeTab: TabType;
	setActiveTab: (tab: TabType) => void;
	onNewGame?: () => void;
	hideNewGameButton?: boolean;
}

// Navigation items for the NavBar
const NAV_ITEMS = [
	{ label: "Players", icon: "🏆", tab: "players" },
	{ label: "Games", icon: "🎲", tab: "games" },
	{ label: "Stats", icon: "📊", tab: "stats" },
	{ label: "Add Game", icon: "+", isFab: true },
];

// The underline is placed in CSS as a fraction of the tab group (the tabs are
// equal-width), so it follows the bar as it shrinks.
const TAB_INDEX: Record<TabType, number> = { players: 0, games: 1, stats: 2 };

// Drawn rather than typed: a "+" character sits wherever the font puts it, and
// iOS Safari drew it about 2.7px below the button's center. Sized in em to
// match the glyph it replaced: 15px wide, 2.5px stroke at the FAB's 32px.
const PlusIcon = () => (
	<svg className="plus-icon" viewBox="0 0 16 16" aria-hidden="true">
		<path d="M8 0.5v15M0.5 8h15" stroke="currentColor" strokeWidth="2.5" />
	</svg>
);

/**
 * NavBar component for the Magic Leaderboard app.
 * - Responsive navigation bar for desktop and mobile.
 * - Accessible with ARIA roles and keyboard navigation.
 * - Uses semantic HTML and theme variables.
 */

const NavBar: React.FC<NavBarProps> = ({ activeTab, setActiveTab, onNewGame, hideNewGameButton = false }) => {
	// An unsaved game is waiting: + reopens it, so it says so.
	const { draft } = useNewGameDraft();
	const resuming = !!draft;
	const navRef = React.useRef<HTMLDivElement>(null);
	const isMobile = useMediaQuery("(max-width: 639px)");
	useCollapseOnScroll(navRef, isMobile);

	// Keyboard navigation: allow arrow keys to move between tabs
	const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
		if (e.key === "ArrowRight" || e.key === "ArrowDown") {
			e.preventDefault();
			const next = navRef.current?.querySelectorAll<HTMLButtonElement>(".nav-item, .nav-fab")[idx + 1];
			next?.focus();
		} else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
			e.preventDefault();
			const prev = navRef.current?.querySelectorAll<HTMLButtonElement>(".nav-item, .nav-fab")[idx - 1];
			prev?.focus();
		}
	};

		return (
			<>
				<div className="nav-bar" role="tablist" aria-label="Main Navigation" ref={navRef}>
					<div
						className="nav-tab-group"
						style={{ "--active-idx": TAB_INDEX[activeTab] } as React.CSSProperties}
					>
						{/* Navigation Items */}
						{NAV_ITEMS.filter(item => !item.isFab).map((item, idx) => (
							<button
								key={item.label}
								className={`nav-item${activeTab === item.tab ? " active" : ""}`}
								aria-label={item.label}
								aria-selected={activeTab === item.tab}
								tabIndex={0}
								role="tab"
							onClick={() => setActiveTab(item.tab as TabType)}
								onKeyDown={e => handleKeyDown(e, idx)}
							>
								<span className="nav-icon" aria-hidden="true">{item.icon}</span>
								<span className="nav-label">{item.label}</span>
							</button>
						))}
						<div className="nav-highlight" />
					</div>
					{/* Mobile FAB */}
					{!hideNewGameButton && (
						<button
							className={`nav-fab${resuming ? " nav-fab--resume" : ""}`}
							aria-label={resuming ? "Resume unsaved game" : "Add Game"}
							tabIndex={0}
							role="button"
							onClick={(e) => {
								setLaunchOrigin(e.currentTarget);
								onNewGame?.();
							}}
						>
							{resuming ? <PencilIcon size={24} /> : <PlusIcon />}
							{resuming && <span className="nav-fab-badge" aria-hidden="true" />}
						</button>
					)}
					{/* Desktop New Game button: sits in the nav row beside the tabs
					    (in flow, not floating) so it can never cover page content. */}
					{!hideNewGameButton && (
						<button
							className={`nav-fab-desktop${resuming ? " nav-fab--resume" : ""}`}
							aria-label={resuming ? "Resume unsaved game" : "Add New Game"}
							onClick={(e) => {
								setLaunchOrigin(e.currentTarget);
								onNewGame?.();
							}}
						>
							<span className="nav-fab-icon">{resuming ? <PencilIcon size={20} /> : <PlusIcon />}</span>
							<span className="nav-fab-label">{resuming ? "Resume Game" : "New Game"}</span>
							{resuming && <span className="nav-fab-badge" aria-hidden="true" />}
						</button>
					)}
				</div>
			</>
		);
};

export default NavBar;
