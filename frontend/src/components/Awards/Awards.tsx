import React, { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useSession } from "../../context/SessionContext";
import { computeChampion, computeMilestones, computeMostTargeted } from "../../utils/awards";
import { getCachedCommanderColors } from "../../utils/commanderColorCache";
import "./Awards.css";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const joinNames = (names: string[]) =>
  names.length <= 2 ? names.join(" & ") : `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;

// A tie has no single page to open, so only a sole winner's card links.
function usePlayerLink() {
  const navigate = useNavigate();
  return (names: string[]) => {
    if (names.length !== 1) return {};
    const go = () => navigate(`/players/${encodeURIComponent(names[0])}`);
    return {
      onClick: go,
      role: "button",
      tabIndex: 0,
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          go();
        }
      },
    };
  };
}

const AwardCard: React.FC<{ icon: string; label: string; names: string[]; detail: string }> = ({
  icon,
  label,
  names,
  detail,
}) => {
  const link = usePlayerLink();
  return (
    <div className={`stat-card award-card${names.length === 1 ? " clickable" : ""}`} {...link(names)}>
      <div className="award-card-icon" aria-hidden="true">{icon}</div>
      <div className="stat-label">{label}</div>
      <div className="stat-value award-card-name">{joinNames(names)}</div>
      <div className="stat-subtext">{detail}</div>
    </div>
  );
};

const Awards: React.FC = () => {
  const { players, games } = useSession();
  const link = usePlayerLink();
  const champion = useMemo(() => computeChampion(players, games), [players, games]);
  const targeted = useMemo(() => computeMostTargeted(players, games), [players, games]);

  if (!champion && !targeted) return null;

  const championNames = champion?.winners.map((w) => w.name) ?? [];

  return (
    <div className="stats-section awards">
      {champion && (
        <div
          className={`award-champion${championNames.length === 1 ? " clickable" : ""}`}
          {...link(championNames)}
        >
          <div className="award-champion-icon" aria-hidden="true">🏆</div>
          <div className="award-champion-body">
            <div className="award-label">{championNames.length > 1 ? "Co-Champions" : "Champion"}</div>
            <div className="award-champion-name">{joinNames(championNames)}</div>
            <div className="award-subtext">
              {champion.winners.length === 1
                ? `${champion.winners[0].weightedAverage.toFixed(2)} weighted avg · ${plural(champion.winners[0].wins, "win")} in ${plural(champion.winners[0].games, "game")}`
                : `Tied at ${champion.winners[0].weightedAverage.toFixed(2)} weighted avg`}
            </div>
          </div>
        </div>
      )}
      {targeted && (
        <div className="stats-grid award-grid">
          <AwardCard
            icon="🎯"
            label="Most Targeted"
            names={targeted.winners.map((w) => w.name)}
            detail={
              targeted.winners.length === 1
                ? `Last place ${plural(targeted.winners[0].lastPlaces, "time")} in ${plural(targeted.winners[0].games, "game")}`
                : `Last place ${plural(targeted.winners[0].lastPlaces, "time")} each`
            }
          />
        </div>
      )}
    </div>
  );
};

// colorVersion bumps as commander colors arrive, so Rainbow Warrior fills in
// once the card data has loaded.
export const Milestones: React.FC<{ colorVersion: number }> = ({ colorVersion }) => {
  const { players, games } = useSession();
  const results = useMemo(
    () => computeMilestones(players, games, getCachedCommanderColors),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [players, games, colorVersion]
  );

  if (results.length === 0) return null;

  return (
    <div className="stats-section milestones">
      <h3 className="section-heading">Milestones</h3>
      <div className="stats-grid award-grid milestones-grid">
        {results.map((m) => (
          <AwardCard key={m.label} icon={m.icon} label={m.label} names={m.result.winners} detail={m.result.detail} />
        ))}
      </div>
    </div>
  );
};

export default Awards;
