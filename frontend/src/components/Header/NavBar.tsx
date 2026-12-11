
import React from "react";
import "./NavBar.css";
import { useCollapseOnScroll } from "../../hooks/useCollapseOnScroll";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { setLaunchOrigin } from "../../context/launchOrigin";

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

/**
 * NavBar component for the Magic Leaderboard app.
 * - Responsive navigation bar for desktop and mobile.
 * - Accessible with ARIA roles and keyboard navigation.
 * - Uses semantic HTML and theme variables.
 */

const NavBar: React.FC<NavBarProps> = ({ activeTab, setActiveTab, onNewGame, hideNewGameButton = false }) => {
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
							className="nav-fab"
							aria-label="Add Game"
							tabIndex={0}
							role="button"
							onClick={(e) => {
								setLaunchOrigin(e.currentTarget);
								onNewGame?.();
							}}
						>
							+
						</button>
					)}
					{/* Desktop New Game button: sits in the nav row beside the tabs
					    (in flow, not floating) so it can never cover page content. */}
					{!hideNewGameButton && (
						<button
							className="nav-fab-desktop"
							aria-label="Add New Game"
							onClick={(e) => {
								setLaunchOrigin(e.currentTarget);
								onNewGame?.();
							}}
						>
							<span className="nav-fab-icon">+</span>
							<span className="nav-fab-label">New Game</span>
						</button>
					)}
				</div>
			</>
		);
};

export default NavBar;
