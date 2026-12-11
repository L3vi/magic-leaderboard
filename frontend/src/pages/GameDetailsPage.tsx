import React from "react";
import { useParams, useNavigate } from "react-router-dom";
import { goBackOr } from "../context/historyTitles";
import DetailsPageShell from "../components/DetailsPageShell/DetailsPageShell";
import GameDetails from "../components/Games/GameDetails";
import { useSession } from "../context/SessionContext";
import { encodeCommanderKey } from "../utils/commanderKey";

const GameDetailsPage: React.FC = () => {
  const { gameId } = useParams<{ gameId: string }>();
  const navigate = useNavigate();
  const { games: gamesData, players: playersData, loading } = useSession();

  const handleClose = () => {
    goBackOr(navigate, "/games");
  };

  const handleEdit = () => {
    // Lets Edit Game know this page sits underneath it, so Delete can skip past it.
    navigate(`/edit-game/${gameId}`, { state: { fromDetails: true } });
  };

  const handlePlayerClick = (playerName: string) => {
    navigate(`/players/${encodeURIComponent(playerName)}`);
  };

  const handleCommanderClick = (deckName: string) => {
    navigate(`/stats/commanders/${encodeCommanderKey(deckName)}`);
  };

  // Find the game from current session
  const game = gamesData.find((g: any) => g.id === gameId);

  // Helper to get player name from ID
  const getPlayerName = (id: string) => playersData.find(p => p.id === id)?.name || id;

  if (!game) {
    // A shared link opens the app cold: the games aren't in yet, which isn't
    // the same as the game not existing.
    return (
      <DetailsPageShell
        title="Game Details"
        onClose={handleClose}
        loading={loading}
        error={loading ? undefined : "This game isn't in the season you're viewing. It may have been deleted."}
      />
    );
  }

  // Map player data for GameDetails component
  const players = game.players.map((p: any) => ({
    playerId: p.playerId,
    name: getPlayerName(p.playerId),
    placement: p.placement,
    commander: p.commander
  }));

  const winner = game.players.find((p: any) => p.placement === 1);
  const winnerObj = winner ? {
    playerId: winner.playerId,
    name: getPlayerName(winner.playerId),
    placement: winner.placement,
    commander: winner.commander
  } : undefined;

  return (
    <DetailsPageShell
      title="Game Details"
      onClose={handleClose}
      onEdit={handleEdit}
    >
      <GameDetails
        id={game.id}
        dateCreated={game.dateCreated}
        notes={game.notes}
        players={players}
        winner={winnerObj}
        onClose={handleClose}
        onPlayerClick={handlePlayerClick}
        onCommanderClick={handleCommanderClick}
      />
    </DetailsPageShell>
  );
};

export default GameDetailsPage;
