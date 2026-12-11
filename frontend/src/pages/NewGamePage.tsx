import React from "react";
import { useNavigate } from "react-router-dom";
import { useAddGame } from "../hooks/useApi";
import { newGameId } from "../services/dataService";
import { goBackOr } from "../context/historyTitles";
import { useSession } from "../context/SessionContext";
import { useNewGameDraft } from "../context/NewGameDraftContext";
import PageShell from "../components/PageShell/PageShell";
import NewGame from "../components/NewGame/NewGame";
import { saveErrorMessage } from "../components/NewGame/saveErrorMessage";

const NewGamePage: React.FC = () => {
  const navigate = useNavigate();
  const { addGame } = useAddGame();
  const { sessions, activeSession } = useSession();
  // The game saves to the season being viewed, which the app remembers across
  // launches, so name it.
  const seasonName = sessions.find((s) => s.id === activeSession)?.name;
  // One id for this form's game: if a save times out and is retried, the retry
  // rewrites the same game, even if the first attempt reaches the server late.
  const { draft, setDraft } = useNewGameDraft();
  // Read once: the form reports its own changes back into the draft as it goes.
  const [startDraft, setStartDraft] = React.useState(draft);
  const [gameId, setGameId] = React.useState(() => startDraft?.gameId ?? newGameId());
  // Remounts the form for "Start over".
  const [formKey, setFormKey] = React.useState(0);

  const startOver = () => {
    if (!window.confirm("Clear this game and start over?")) return;
    setDraft(null);
    setStartDraft(null);
    setGameId(newGameId());
    setFormKey((k) => k + 1);
  };
  const handleDraftChange = React.useCallback(
    (d: { fields: unknown[]; notes: string } | null) =>
      setDraft(d ? { gameId, fields: d.fields, notes: d.notes, playerCount: d.fields.length } : null),
    [gameId, setDraft]
  );

  const handleClose = () => {
    goBackOr(navigate, "/games");
  };

  // Back and swipe-down keep the draft to resume; Cancel throws it away.
  const handleCancel = () => {
    setDraft(null);
    handleClose();
  };

  const handleSubmit = async (gameData: any) => {
    try {
      await addGame(gameData, gameId);
      setDraft(null);
      goBackOr(navigate, "/games");
    } catch (err) {
      console.error("Error submitting game:", err);
      alert(saveErrorMessage(err, "Create Game"));
    }
  };

  return (
    <PageShell
      presentation="sheet"
      growFromLauncher
      title="New Game"
      subtitle={seasonName}
      onClose={handleClose}
      headerAction={
        draft ? (
          <button type="button" className="btn btn-secondary" onClick={startOver}>
            Start over
          </button>
        ) : undefined
      }
    >
      <NewGame key={formKey} onSubmit={handleSubmit} onCancel={handleCancel} draft={startDraft} onDraftChange={handleDraftChange} />
    </PageShell>
  );
};

export default NewGamePage;
