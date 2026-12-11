import React from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { useUpdateGame } from "../hooks/useApi";
import { useSession } from "../context/SessionContext";
import { deleteGame, SaveTimeoutError } from "../services/dataService";
import { goBackOr } from "../context/historyTitles";
import PageShell from "../components/PageShell/PageShell";
import NewGame from "../components/NewGame/NewGame";
import { saveErrorMessage } from "../components/NewGame/saveErrorMessage";

const EditGamePage: React.FC = () => {
  const { gameId } = useParams<{ gameId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const fromDetails = !!(location.state as { fromDetails?: boolean } | null)?.fromDetails;
  const { games, activeSession, refreshGamesOnly } = useSession();
  const { updateGame } = useUpdateGame();
  const [isDeleting, setIsDeleting] = React.useState(false);

  const handleClose = () => {
    goBackOr(navigate, fromDetails ? `/games/${gameId}` : "/games");
  };

  const game = games.find((g: any) => g.id === gameId);

  // The form is filled from this once. Rebuilding it on every render handed the
  // form a new object each time, and the form reloaded the saved game over the
  // player's edits (visibly, the moment Save was tapped).
  const [initialData, setInitialData] = React.useState<any>(null);
  React.useEffect(() => {
    if (initialData || !game) return;
    setInitialData({
      dateCreated: game.dateCreated,
      notes: game.notes,
      players: game.players.map((p: any) => ({
        playerId: p.playerId,
        commander: Array.isArray(p.commander) ? [...p.commander] : p.commander,
        placement: p.placement,
      })),
    });
  }, [game, initialData]);

  if (!game && !initialData) {
    return (
      <PageShell presentation="sheet" title="Game Not Found" onClose={handleClose}>
        <p>The game could not be found.</p>
      </PageShell>
    );
  }

  const handleSubmit = async (gameData: any) => {
    try {
      await updateGame(gameId!, gameData);
      handleClose();
    } catch (err) {
      console.error("Error updating game:", err);
      alert(saveErrorMessage(err, "Save Changes"));
    }
  };

  const handleDelete = async () => {
    if (!gameId) return;

    if (!window.confirm("Are you sure you want to delete this game? This action cannot be undone.")) {
      return;
    }

    setIsDeleting(true);
    try {
      await deleteGame(gameId, activeSession);
      await refreshGamesOnly();
      // Skip past the deleted game's details page too, when it's underneath.
      goBackOr(navigate, "/games", fromDetails ? 2 : 1);
    } catch (error) {
      console.error("Failed to delete game:", error);
      alert(
        error instanceof SaveTimeoutError
          ? "Couldn't reach the server, so the game may not be deleted. Check your connection and try again."
          : "Failed to delete game. Please try again."
      );
      setIsDeleting(false);
    }
  };

  return (
    <PageShell
      presentation="sheet"
      title="Edit Game"
      onClose={handleClose}
      backLabel="← Cancel"
      headerAction={
        <button
          className="btn btn-danger"
          onClick={handleDelete}
          disabled={isDeleting}
          aria-label="Delete game"
        >
          {isDeleting ? "Deleting..." : "Delete"}
        </button>
      }
    >
      {initialData && (
        <NewGame
          onSubmit={handleSubmit}
          onCancel={handleClose}
          initialData={initialData}
        />
      )}
    </PageShell>
  );
};

export default EditGamePage;
