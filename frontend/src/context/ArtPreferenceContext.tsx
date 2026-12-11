import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { invalidateAllPlayerArtPreferences } from '../services/playerArtPreferences';

interface ArtPreferenceContextType {
  refreshTrigger: number;
  triggerRefresh: () => void;
}

const ArtPreferenceContext = createContext<ArtPreferenceContextType | undefined>(undefined);

export const ArtPreferenceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  const triggerRefresh = useCallback(() => {
    setRefreshTrigger(prev => prev + 1);
  }, []);

  // Art saved on another phone only reaches this one when the cached maps are
  // dropped. Re-read when the app comes back to the foreground (at most once a
  // minute) and every few minutes while it stays open.
  const lastReload = useRef(Date.now());
  useEffect(() => {
    const reload = () => {
      if (document.hidden || Date.now() - lastReload.current < 60000) return;
      lastReload.current = Date.now();
      invalidateAllPlayerArtPreferences();
      triggerRefresh();
    };
    const interval = setInterval(reload, 5 * 60000);
    document.addEventListener('visibilitychange', reload);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', reload);
    };
  }, [triggerRefresh]);

  return (
    <ArtPreferenceContext.Provider value={{ refreshTrigger, triggerRefresh }}>
      {children}
    </ArtPreferenceContext.Provider>
  );
};

export const useArtPreferenceRefresh = () => {
  const context = useContext(ArtPreferenceContext);
  if (!context) {
    throw new Error('useArtPreferenceRefresh must be used within ArtPreferenceProvider');
  }
  return context;
};
