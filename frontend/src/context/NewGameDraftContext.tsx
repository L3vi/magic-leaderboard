import React, { createContext, useCallback, useContext, useState } from "react";

// An unfinished New Game form, kept when the form is closed so it can be
// picked up again. In localStorage, because iOS often closes the home-screen
// app in the background mid-game; a draft older than DRAFT_TTL_MS is dropped.
export interface NewGameDraft {
  gameId: string;
  fields: unknown[];
  notes: string;
  playerCount: number;
  savedAt?: number;
}

const DRAFT_TTL_MS = 12 * 60 * 60 * 1000;

interface NewGameDraftContextType {
  draft: NewGameDraft | null;
  setDraft: (draft: NewGameDraft | null) => void;
}

const STORAGE_KEY = "magicLeaderboard_newGameDraft_v1";

const NewGameDraftContext = createContext<NewGameDraftContextType | undefined>(undefined);

function readStored(): NewGameDraft | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const draft = JSON.parse(raw) as NewGameDraft;
    if (!draft.savedAt || Date.now() - draft.savedAt > DRAFT_TTL_MS) {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return draft;
  } catch {
    return null;
  }
}

export const NewGameDraftProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [draft, setDraftState] = useState<NewGameDraft | null>(readStored);

  const setDraft = useCallback((next: NewGameDraft | null) => {
    setDraftState(next);
    try {
      if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...next, savedAt: Date.now() }));
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Storage unavailable: the draft still lives for this page load.
    }
  }, []);

  return (
    <NewGameDraftContext.Provider value={{ draft, setDraft }}>
      {children}
    </NewGameDraftContext.Provider>
  );
};

export const useNewGameDraft = () => {
  const ctx = useContext(NewGameDraftContext);
  if (!ctx) throw new Error("useNewGameDraft must be used within NewGameDraftProvider");
  return ctx;
};
