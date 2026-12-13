import { useCallback, useEffect, useRef, useState } from "react";

// Scryfall's image host (cards.scryfall.io) has outages where it refuses
// connections while the API stays up (seen 2026-12-12). Without a retry, one
// failed load pinned a thumbnail to the "?" placeholder until a remount.
const RETRY_DELAYS_MS = [1000, 3000, 8000, 20000];

function withRetryParam(src: string, attempt: number): string {
  if (attempt === 0) return src;
  // String append, not URL.searchParams: that rewrites Scryfall's bare "?123"
  // cache tag to "?123=".
  return `${src}${src.includes("?") ? "&" : "?"}retry=${attempt}`;
}

export interface RetryingImage {
  /** The URL to put on the <img>; carries a retry param after a failure. */
  src: string;
  /** True only once every retry has failed. Shimmer until then. */
  failed: boolean;
  onError: () => void;
  onLoad: () => void;
}

/**
 * Retries a failed image with backoff, and again whenever the device comes back
 * online or the page becomes visible, so a transient CDN failure heals on its own.
 */
export function useRetryingImage(src: string): RetryingImage {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    setAttempt(0);
    setFailed(false);
    return () => clearTimeout(timer.current);
  }, [src]);

  useEffect(() => {
    if (!failed || !src) return;
    const retryNow = () => {
      if (document.visibilityState !== "visible") return;
      setFailed(false);
      setAttempt((n) => n + 1);
    };
    window.addEventListener("online", retryNow);
    document.addEventListener("visibilitychange", retryNow);
    return () => {
      window.removeEventListener("online", retryNow);
      document.removeEventListener("visibilitychange", retryNow);
    };
  }, [failed, src]);

  const onError = useCallback(() => {
    clearTimeout(timer.current);
    if (attempt >= RETRY_DELAYS_MS.length) {
      setFailed(true);
      return;
    }
    timer.current = setTimeout(() => setAttempt((n) => n + 1), RETRY_DELAYS_MS[attempt]);
  }, [attempt]);

  const onLoad = useCallback(() => {
    clearTimeout(timer.current);
    setFailed(false);
  }, []);

  return { src: src ? withRetryParam(src, attempt) : "", failed, onError, onLoad };
}
