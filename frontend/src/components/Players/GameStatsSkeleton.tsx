import React from "react";
import "../../styles/skeleton.css";
import "../Awards/Awards.css";
import "../Stats/StatsHub.css";
import type { StatsGroup } from "./GameStats";
import { MILESTONES } from "../Awards/Awards";

/**
 * Shimmer stand-ins for the Stats tab. The section headings, card labels and
 * explanatory notes are real text (they never depend on data), so the page's
 * chrome is in place from the first paint and only the figures fill in.
 */

const OVERVIEW_LABELS = [
  "Total Games",
  "Total Players",
  "Unique Commanders",
  "Average Players per Game",
  "Estimated Play Time",
];

const ACCOLADE_LABELS = ["Most Played", "Most Wins", "Best Win Rate"];

const TOP_COMMANDERS = 5;
const COLOR_CARDS = 5;
const TIER_CARDS = 3;
const COMBO_ROWS = 6;

const Bar: React.FC<{ className: string }> = ({ className }) => (
  <span className={`skeleton skeleton-bar ${className}`} />
);

/** The "Win Rate by Color" grid with neutral-bordered placeholder cards. */
export const ColorCardsSkeleton: React.FC = () => (
  <div className="color-stats-simple">
    {Array.from({ length: COLOR_CARDS }).map((_, i) => (
      <div className="color-stat-card color-stat-card-skeleton" key={i}>
        <div className="color-stat-header">
          <Bar className="color-skeleton-name" />
          <Bar className="color-skeleton-plays" />
        </div>
        <Bar className="color-skeleton-record" />
        <Bar className="color-skeleton-rate" />
      </div>
    ))}
  </div>
);

/** "By Number of Colors" tiles plus the "Most Played Combinations" list. */
export const ComboSectionsSkeleton: React.FC = () => (
  <>
    <div className="section-subheading">By Number of Colors</div>
    <div className="section-note">
      <Bar className="section-note-skeleton" />
    </div>
    <div className="combo-tiers">
      {Array.from({ length: TIER_CARDS }).map((_, i) => (
        <div className="combo-tier-card" key={i}>
          <Bar className="combo-tier-skeleton-pct" />
          <Bar className="combo-tier-skeleton-label" />
          <Bar className="combo-tier-skeleton-sub" />
        </div>
      ))}
    </div>

    <div className="section-subheading">Most Played Combinations</div>
    <div className="combo-list">
      {Array.from({ length: COMBO_ROWS }).map((_, i) => (
        <div className="combo-row" key={i}>
          <Bar className="combo-skeleton-pips" />
          <Bar className="combo-skeleton-name" />
          <Bar className="combo-skeleton-meta" />
        </div>
      ))}
    </div>
  </>
);

/** A headline card whose value (and optional subtext) is still loading. */
export const StatCardSkeleton: React.FC<{
  label: string;
  valueClass?: string;
  subtext?: boolean;
  className?: string;
}> = ({ label, valueClass = "", subtext = false, className = "" }) => (
  <div className={`stat-card ${className}`}>
    <div className="stat-label">{label}</div>
    <Bar className={`stat-skeleton-value ${valueClass}`} />
    {subtext && <Bar className="stat-skeleton-subtext" />}
  </div>
);

const SUPERLATIVES = [["⚔️", "Kingslayer"], ["💐", "Bridesmaid"], ["🔥", "Hot Streak"], ["📈", "Comeback Kid"]];

const HUB_TILES = [
  ["Awards", "gold"],
  ["Season", "purple"],
  ["Commanders", "blue"],
  ["Colors", "red"],
];

const GameStatsSkeleton: React.FC<{ group?: StatsGroup }> = ({ group }) =>
  !group ? (
  <div className="stats-hub" aria-busy="true" aria-label="Loading statistics">
    {HUB_TILES.map(([label, tone]) => (
      <div className={`stats-hub-tile tone-${tone}`} key={label}>
        <div className="stats-hub-group">{label}</div>
        <div className="stats-hub-big">
          <Bar className="stats-hub-skeleton-big" />
        </div>
        <Bar className="stats-hub-skeleton-line" />
        <div className="stats-hub-tags">
          <span className="stats-hub-tag">&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</span>
          <span className="stats-hub-tag">&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</span>
        </div>
      </div>
    ))}
  </div>
  ) : (
  <div className="game-stats game-stats-group" aria-busy="true" aria-label="Loading statistics">
    {group === "awards" && (
    <>
    <div className="stats-section awards">
      <div className="award-champion">
        <div className="award-champion-icon" aria-hidden="true">🏆</div>
        <div className="award-champion-body">
          <div className="award-label">Champion</div>
          <Bar className="award-skeleton-name" />
          <Bar className="award-skeleton-sub" />
        </div>
      </div>
      <div className="stats-grid award-grid">
        <div className="stat-card">
          <div className="award-card-icon" aria-hidden="true">🎯</div>
          <div className="stat-label">Most Targeted</div>
          <Bar className="stat-skeleton-value stat-skeleton-value--name" />
          <Bar className="stat-skeleton-subtext" />
        </div>
      </div>
    </div>

    <div className="stats-section superlatives">
      <h3 className="section-heading">Superlatives</h3>
      <div className="stats-grid award-grid superlatives-grid">
        {SUPERLATIVES.map(([icon, label]) => (
          <div className="stat-card" key={label}>
            <div className="award-card-icon" aria-hidden="true">{icon}</div>
            <div className="stat-label">{label}</div>
            <Bar className="stat-skeleton-value stat-skeleton-value--name" />
            <Bar className="stat-skeleton-subtext superlative-skeleton-sub" />
          </div>
        ))}
      </div>
    </div>

    <div className="stats-section milestones">
      <h3 className="section-heading">Milestones</h3>
      <div className="stats-grid award-grid superlatives-grid">
        {MILESTONES.map(([icon, label]) => (
          <div className="stat-card" key={label}>
            <div className="award-card-icon" aria-hidden="true">{icon}</div>
            <div className="stat-label">{label}</div>
            <Bar className="stat-skeleton-value stat-skeleton-value--name" />
            <Bar className="stat-skeleton-subtext superlative-skeleton-sub" />
          </div>
        ))}
      </div>
    </div>
    </>
    )}

    {group === "season" && (
    <div className="stats-section">
      <div className="stats-grid">
        {OVERVIEW_LABELS.map((label, i) => (
          <StatCardSkeleton
            key={label}
            label={label}
            subtext={i === OVERVIEW_LABELS.length - 1}
          />
        ))}
      </div>
    </div>
    )}

    {group === "commanders" && (
    <div className="stats-section">
      <div className="stats-grid">
        {ACCOLADE_LABELS.map((label) => (
          <StatCardSkeleton
            key={label}
            label={label}
            className="best-commander"
            valueClass="stat-skeleton-value--name"
            subtext
          />
        ))}
      </div>

      <div className="section-subheading">Top Commanders</div>
      <div className="section-note">
        Ranked by weighted average points per game (small samples are pulled
        toward the league average) —{" "}
        1st&nbsp;=&nbsp;4 · last&nbsp;=&nbsp;1 · places&nbsp;between spread&nbsp;evenly · ties&nbsp;split
      </div>
      <div className="top-commanders-grid">
        {Array.from({ length: TOP_COMMANDERS }).map((_, i) => (
          <div className="commander-item" key={i}>
            <div className="commander-item-image">
              <span className="skeleton commander-item-skeleton-img" />
            </div>
            <div className="commander-item-info">
              <Bar className="commander-skeleton-name" />
              <Bar className="commander-skeleton-stats" />
            </div>
          </div>
        ))}
      </div>
    </div>
    )}

    {group === "colors" && (
    <div className="stats-section">
      <div className="stats-grid">
        <StatCardSkeleton label="Most Common Color" valueClass="stat-skeleton-value--badge" subtext />
        <StatCardSkeleton label="Top Combination" subtext />
      </div>

      <div className="section-subheading">Win Rate by Color</div>
      <ColorCardsSkeleton />

      <ComboSectionsSkeleton />
    </div>
    )}
  </div>
  );

export default GameStatsSkeleton;
