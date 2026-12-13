import React from "react";
import { useNavigate } from "react-router-dom";
import { goBackOr } from "../context/historyTitles";
import DetailsPageShell from "../components/DetailsPageShell/DetailsPageShell";
import GameStats, { type StatsGroup } from "../components/Players/GameStats";

const TITLES: Record<StatsGroup, string> = {
  awards: "Awards",
  season: "Season",
  commanders: "Commanders",
  colors: "Colors",
};

/** One group of the Stats tab, opened from its tile on the tab's front page. */
const StatsGroupPage: React.FC<{ group: StatsGroup }> = ({ group }) => {
  const navigate = useNavigate();
  return (
    <DetailsPageShell title={TITLES[group]} onClose={() => goBackOr(navigate, "/stats")}>
      <GameStats group={group} />
    </DetailsPageShell>
  );
};

export default StatsGroupPage;
