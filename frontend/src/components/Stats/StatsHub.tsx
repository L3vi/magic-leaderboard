import React, { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useSession } from "../../context/SessionContext";
import { formatPlayTime } from "../../utils/formatTime";
import { COLOR_MAP } from "../../utils/colorCombos";
import {
  computeBridesmaid,
  computeChampion,
  computeComebackKid,
  computeHotStreak,
  computeKingslayer,
  computeMostTargeted,
} from "../../utils/awards";
import "./StatsHub.css";

export interface HubStats {
  totalGames: number;
  totalPlayers: number;
  averagePlayersPerGame: string;
  totalGameMinutes: number;
  typicalGameMinutes: number;
  uniqueCommanders: number;
  mostPlayedCommander: string;
  commanderPlayCount: number;
  colorStats: { color: string; playCount: number; winRate: number }[];
}

interface Tile {
  group: string;
  path: string;
  tone: string;
  big: React.ReactNode;
  line: React.ReactNode;
  tags: string[];
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const StatsHub: React.FC<{ stats: HubStats; colorsPending: boolean }> = ({ stats, colorsPending }) => {
  const navigate = useNavigate();
  const { players, games } = useSession();

  const awards = useMemo(() => {
    const champion = computeChampion(players, games);
    const others = [
      ["Most Targeted", computeMostTargeted(players, games)],
      ["Kingslayer", computeKingslayer(players, games, champion?.winners.map((w) => w.name) ?? [])],
      ["Bridesmaid", computeBridesmaid(players, games)],
      ["Hot Streak", computeHotStreak(players, games)],
      ["Comeback Kid", computeComebackKid(players, games)],
    ] as const;
    return { champion, given: others.filter(([, r]) => r).map(([label]) => label) };
  }, [players, games]);

  const colors = stats.colorStats.filter((c) => c.playCount > 0).sort((a, b) => b.winRate - a.winRate);
  const bestColor = colors[0];
  const worstColor = colors.length > 1 ? colors[colors.length - 1] : undefined;
  const championNames = awards.champion?.winners.map((w) => w.name) ?? [];

  const tiles: Tile[] = [
    {
      group: "Awards",
      path: "/stats/awards",
      tone: "gold",
      big: championNames.length ? championNames.join(" & ") : "No champion yet",
      line: championNames.length
        ? `${championNames.length > 1 ? "Co-champions" : "Champion"}${awards.given.length ? `, with ${plural(awards.given.length, "more award")} inside` : ""}`
        : "Awards appear once games are logged",
      tags: awards.given.slice(0, 3),
    },
    {
      group: "Season",
      path: "/stats/season",
      tone: "purple",
      big: plural(stats.totalGames, "game"),
      line: `${plural(stats.totalPlayers, "player")} · about ${formatPlayTime(stats.totalGameMinutes)} of Magic`,
      tags: [`${stats.averagePlayersPerGame} per pod`, `≈ ${stats.typicalGameMinutes} min a game`],
    },
    {
      group: "Commanders",
      path: "/stats/commanders",
      tone: "blue",
      big: plural(stats.uniqueCommanders, "commander"),
      line:
        stats.commanderPlayCount > 0
          ? `${stats.mostPlayedCommander} played most (${plural(stats.commanderPlayCount, "game")})`
          : "No commanders recorded yet",
      tags: ["Top commanders", "Most wins", "Best win rate"],
    },
    {
      group: "Colors",
      path: "/stats/colors",
      tone: "red",
      big: colorsPending ? (
        <span className="skeleton skeleton-bar stats-hub-skeleton-big" />
      ) : bestColor ? (
        `${COLOR_MAP[bestColor.color] ?? bestColor.color} ${bestColor.winRate.toFixed(0)}%`
      ) : (
        "No colors yet"
      ),
      line: colorsPending ? (
        <span className="skeleton skeleton-bar stats-hub-skeleton-line" />
      ) : bestColor ? (
        `Best win rate${worstColor ? ` · ${COLOR_MAP[worstColor.color] ?? worstColor.color} trails at ${worstColor.winRate.toFixed(0)}%` : ""}`
      ) : (
        "Colors load from card data"
      ),
      tags: ["By color", "Combinations", "Color count"],
    },
  ];

  return (
    <div className="stats-hub">
      {tiles.map((t) => (
        <StatsHubTile key={t.group} tile={t} onOpen={() => navigate(t.path)} />
      ))}
    </div>
  );
};

export const StatsHubTile: React.FC<{ tile: Tile; onOpen?: () => void }> = ({ tile, onOpen }) => (
  <div
    className={`stats-hub-tile tone-${tile.tone}${onOpen ? " clickable" : ""}`}
    role={onOpen ? "button" : undefined}
    tabIndex={onOpen ? 0 : undefined}
    onClick={onOpen}
    onKeyDown={
      onOpen
        ? (e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onOpen();
            }
          }
        : undefined
    }
  >
    <div className="stats-hub-group">{tile.group}</div>
    <div className="stats-hub-big">{tile.big}</div>
    <div className="stats-hub-line">{tile.line}</div>
    {tile.tags.length > 0 && (
      <div className="stats-hub-tags">
        {tile.tags.map((tag) => (
          <span className="stats-hub-tag" key={tag}>
            {tag}
          </span>
        ))}
      </div>
    )}
  </div>
);

export default StatsHub;
