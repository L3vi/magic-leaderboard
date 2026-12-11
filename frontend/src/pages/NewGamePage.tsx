import React from "react";
import { useNavigate } from "react-router-dom";
import { useAddGame } from "../hooks/useApi";
import { newGameId } from "../services/dataService";
import { goBackOr } from "../context/historyTitles";
import PageShell from "../components/PageShell/PageShell";
import NewGame from "../components/NewGame/NewGame";
import { saveErrorMessage } from "../components/NewGame/saveErrorMessage";

const NewGamePage: React.FC = () => {
  const navigate = useNavigate();
  const { addGame } = useAddGame();
  // One id for this form's game: if a save times out and is retried, the retry
  // rewrites the same game, even if the first attempt reaches the server late.
  const [gameId] = React.useState(newGameId);

  const handleClose = () => {
    goBackOr(navigate, "/games");
  };

  const handleSubmit = async (gameData: any) => {
    try {
      await addGame(gameData, gameId);
      goBackOr(navigate, "/games");
    } catch (err) {
      console.error("Error submitting game:", err);
      alert(saveErrorMessage(err, "Create Game"));
    }
  };

  return (
    <PageShell presentation="sheet" growFromLauncher title="New Game" onClose={handleClose}>
      <NewGame onSubmit={handleSubmit} onCancel={handleClose} />
    </PageShell>
  );
};

export default NewGamePage;
