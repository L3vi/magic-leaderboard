
import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { flushSync } from 'react-dom';
import {
  useFloating,
  useInteractions,
  useDismiss,
  autoUpdate,
  offset,
  flip,
  shift,
  size,
  FloatingPortal
} from '@floating-ui/react';
import FormActions from '../FormActions/FormActions';
import { usePlayers } from "../../hooks/usePlayers";
import { useGames, useAllGames } from "../../hooks/useApi";
import { useSession } from "../../context/SessionContext";
import { findOrCreatePlayer, addPlayersToSessionRoster } from "../../services/dataService";
import { saveCommanderArtPreference } from "../../services/playerArtPreferences";
import type { CardVariant } from "../../types";
import { saveErrorMessage } from "./saveErrorMessage";
import { useCommanderArt, useCommanderFullImage, useCommanderArtWithPreference, useCommanderFullImageWithPreference } from "../../hooks/useCommanderArt";
import CardModal from "../CardModal/CardModal";
import "./NewGame.css";
import StaticDropdown from '../StaticDropdown/StaticDropdown';
import ShimmerImage from '../ShimmerImage/ShimmerImage';
import { scryfallFetch } from '../../services/scryfallClient';
import { getImageCache } from '../../services/cacheService';
import { peekCommanderArtPreference } from '../../services/playerArtPreferences';
import { isRealCommander } from '../../utils/commanderKey';
import { withGapsAfterTies } from '../../utils/scoring';

// CommanderAutocomplete - simple text input with card search
type CommanderAutocompleteProps = {
  value: string;
  onChange: (val: string) => void;
  playerId?: string;
  games: any[];
  defaultCommander?: string;
  onCardClick?: (card: { name: string; imageUrl: string }) => void;
  onPartnerSelect?: (partnerCommander: string) => void;
  // Overrides the history-based suggestion shown while the box is empty.
  placeholder?: string;
  // Art picked for a player who isn't saved yet, shown in place of the default.
  pendingArt?: PendingArt;
  inputRef?: React.Ref<HTMLInputElement>;
};

// Art picked in the New Game form for a player who doesn't exist until the
// game is saved; written to their player doc on save, dropped on cancel.
type PendingArt = { commander: string; variant: CardVariant };

// Player ids for names typed into "+ Add new player…", before the player is
// created on save. Never written to Firestore.
// With the keyboard up, iOS hands a swipe that starts at a scroll box's top or
// bottom edge to the page/visual viewport instead, and the whole gesture stays
// there, so the menu looks unscrollable on a phone (the Simulator doesn't show
// it). Keeping the list a pixel off either edge when a touch starts means the
// swipe always lands on the list; a swipe it can't use is cancelled rather
// than passed on to the page behind.
function keepTouchScrollInList(el: HTMLElement) {
  let lastY = 0;
  const onTouchStart = (e: TouchEvent) => {
    lastY = e.touches[0].clientY;
    const max = el.scrollHeight - el.clientHeight;
    if (max <= 0) return;
    if (el.scrollTop <= 0) el.scrollTop = 1;
    else if (el.scrollTop >= max) el.scrollTop = max - 1;
  };
  const onTouchMove = (e: TouchEvent) => {
    const y = e.touches[0].clientY;
    const dy = y - lastY;
    lastY = y;
    const max = el.scrollHeight - el.clientHeight;
    const atTop = el.scrollTop <= 0 && dy > 0;
    const atBottom = el.scrollTop >= max && dy < 0;
    if (max <= 0 || atTop || atBottom) e.preventDefault();
  };
  el.addEventListener('touchstart', onTouchStart, { passive: true });
  el.addEventListener('touchmove', onTouchMove, { passive: false });
  return () => {
    el.removeEventListener('touchstart', onTouchStart);
    el.removeEventListener('touchmove', onTouchMove);
  };
}

const NEW_PLAYER_PREFIX = "__new__:";
const isUnsavedPlayer = (id?: string) => !id || id === "__add__" || id.startsWith(NEW_PLAYER_PREFIX);

const CommanderAutocomplete: React.FC<CommanderAutocompleteProps> = ({ value, onChange, playerId, games: gamesData, defaultCommander, onCardClick, onPartnerSelect, placeholder, pendingArt, inputRef }) => {
  const [results, setResults] = useState<{ name: string; id: string; image?: string; partnerCommander?: string }[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [loading, setLoading] = useState(false);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [lastPlayedCommander, setLastPlayedCommander] = useState<string | null>(null);
  const [previousCommanders, setPreviousCommanders] = useState<{ name: string; partnerCommander?: string }[]>([]);
  const [hasStartedTyping, setHasStartedTyping] = useState(false);
  const listTouchCleanup = useRef<(() => void) | null>(null);
  // True once a search has come back empty, so we can show "No commanders
  // found" instead of an invisible, frozen-looking field.
  const [noResults, setNoResults] = useState(false);
  // The commander we actually fetch art for. It updates only when one is
  // chosen from the menu (or preset when editing), NEVER on every keystroke —
  // otherwise the art hooks below fire a Scryfall lookup per character, and
  // those pile up ahead of the search in the shared rate-limited queue.
  const [committedCommander, setCommittedCommander] = useState(value);
  const isTypingRef = useRef(false);
  const debounceTimer = useRef<NodeJS.Timeout>();
  // Tracks whether the text field currently has focus, so a search that
  // resolves after the user has dismissed the field doesn't re-open the list.
  const isFocusedRef = useRef(false);
  // Cancels the in-flight Scryfall request when a newer search starts, and
  // remembers the most recent query so a late-arriving response for an older
  // one is discarded instead of clobbering the list with stale results.
  const abortRef = useRef<AbortController | null>(null);
  const latestQueryRef = useRef("");

  // Wait until the user pauses, and don't fire off a network request for a
  // single character — "is:commander a" matches almost everything and returns a
  // huge payload for no useful signal.
  const SEARCH_DEBOUNCE_MS = 400;
  const MIN_QUERY_LENGTH = 2;
  const prefPlayerId = isUnsavedPlayer(playerId) ? undefined : playerId;
  // The plain hooks fetch art the batch pre-fetch hasn't cached (a freshly
  // searched card); the preference hooks swap in the player's saved art.
  const artUrl = useCommanderArt(committedCommander);
  const plainFullImageUrl = useCommanderFullImage(committedCommander);
  const preferenceArtUrl = useCommanderArtWithPreference(committedCommander, prefPlayerId);
  const preferenceFullImageUrl = useCommanderFullImageWithPreference(committedCommander, prefPlayerId);
  const fullImageUrl = pendingArt && pendingArt.commander === committedCommander
    ? pendingArt.variant.full
    : preferenceFullImageUrl || plainFullImageUrl;
  const plainDefaultArtUrl = useCommanderArt(defaultCommander || '');
  const plainDefaultFullImageUrl = useCommanderFullImage(defaultCommander || '');
  const preferenceDefaultArtUrl = useCommanderArtWithPreference(defaultCommander || '', prefPlayerId);
  const preferenceDefaultFullImageUrl = useCommanderFullImageWithPreference(defaultCommander || '', prefPlayerId);
  const pendingFor = (name: string) => (pendingArt && name && pendingArt.commander === name ? pendingArt.variant : undefined);
  const defaultArtUrl = pendingFor(defaultCommander || '')?.art || preferenceDefaultArtUrl || plainDefaultArtUrl;
  const defaultFullImageUrl = pendingFor(defaultCommander || '')?.full || preferenceDefaultFullImageUrl || plainDefaultFullImageUrl;

  // Art picked in this form, else the player's saved art. Read from the
  // already-loaded preference map: no extra Firestore or Scryfall request.
  const savedArt = (name: string) =>
    pendingFor(name)?.art || (prefPlayerId && peekCommanderArtPreference(prefPlayerId, name).pref?.artUrl) || undefined;
  const historyThumb = (name: string) =>
    savedArt(name) || getImageCache(name)?.art || undefined;

  // The mobile keyboard shrinks the *visual* viewport but NOT the layout
  // viewport (window.innerHeight) on iOS, so floating-ui's default overflow
  // detection thinks there's room below the input and drops the menu straight
  // behind the keyboard. We feed flip/shift/size a rootBoundary derived from the
  // visual viewport so the menu flips above and caps its height to the space
  // that's actually visible above the keyboard. A ref keeps the latest rect for
  // the middleware; a state bump forces a recompute when the keyboard moves.
  const visualRectRef = useRef<{ x: number; y: number; width: number; height: number }>({
    x: 0,
    y: 0,
    width: typeof window !== 'undefined' ? window.innerWidth : 0,
    height: typeof window !== 'undefined' ? window.innerHeight : 0,
  });
  const [viewportTick, setViewportTick] = useState(0);

  const { refs, floatingStyles, context, update, placement, isPositioned } = useFloating({
    open: showDropdown,
    onOpenChange: setShowDropdown,
    placement: 'bottom-start',
    // Reposition the menu as the page scrolls or the viewport resizes (e.g. the
    // mobile keyboard sliding up). Without this the menu is placed once on open
    // and gets "left behind" when its input moves — rendering detached.
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(8),
      flip({ padding: 8, rootBoundary: visualRectRef.current }),
      shift({ padding: 8, rootBoundary: visualRectRef.current }),
      size({
        padding: 8,
        rootBoundary: visualRectRef.current,
        apply({ availableHeight, rects, elements }) {
          Object.assign(elements.floating.style, {
            width: `${rects.reference.width}px`,
            // Never taller than the visible space in the chosen placement (so it
            // can't hide behind the keyboard), capped at a comfortable max and
            // floored so it doesn't collapse to a sliver mid-resize.
            maxHeight: `${Math.max(140, Math.min(Math.floor(availableHeight), 340))}px`,
          });
        },
      }),
    ],
  });

  // When the menu flips above the field, list it bottom-up and start scrolled
  // to the bottom, so the best match / most recent commander sits right next
  // to the field either way and the rest trail off away from it.
  const opensAbove = placement.startsWith('top');
  const listRef = useRef<HTMLUListElement | null>(null);
  const opensAboveRef = useRef(opensAbove);
  opensAboveRef.current = opensAbove;
  // Stays pinned to the field's end until the user touches the list: the menu
  // is placed before the keyboard finishes sliding up, and the shrink that
  // follows would otherwise push the closest row out of view.
  const stickRef = useRef(true);
  const pinScroll = useCallback(() => {
    const el = listRef.current;
    if (!el || !stickRef.current) return;
    el.scrollTop = opensAboveRef.current ? el.scrollHeight : 0;
  }, []);
  useLayoutEffect(() => {
    // Wait for the first placement: its height cap isn't applied before then,
    // so there'd be nothing to scroll yet.
    if (!showDropdown || !isPositioned) return;
    stickRef.current = true;
    pinScroll();
  }, [opensAbove, results, loading, showDropdown, isPositioned, pinScroll]);

  const setListRef = useCallback((el: HTMLUListElement | null) => {
    listRef.current = el;
    refs.setFloating(el);
    listTouchCleanup.current?.();
    listTouchCleanup.current = null;
    if (!el) return;
    const unstick = () => { stickRef.current = false; };
    el.addEventListener('touchstart', unstick, { passive: true });
    el.addEventListener('wheel', unstick, { passive: true });
    const resizes = new ResizeObserver(pinScroll);
    resizes.observe(el);
    const cleanupTouch = keepTouchScrollInList(el);
    listTouchCleanup.current = () => {
      cleanupTouch();
      resizes.disconnect();
      el.removeEventListener('touchstart', unstick);
      el.removeEventListener('wheel', unstick);
    };
  }, [refs, pinScroll]);

  // Track the visual viewport so the middleware above can exclude the keyboard.
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    const sync = () => {
      if (vv) {
        visualRectRef.current = { x: vv.offsetLeft, y: vv.offsetTop, width: vv.width, height: vv.height };
      } else {
        visualRectRef.current = { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
      }
      setViewportTick((t) => t + 1);
    };
    sync();
    vv?.addEventListener('resize', sync);
    vv?.addEventListener('scroll', sync);
    window.addEventListener('resize', sync);
    return () => {
      vv?.removeEventListener('resize', sync);
      vv?.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
    };
  }, []);

  // Recompute placement whenever the keyboard/viewport changes while open.
  useEffect(() => {
    if (showDropdown) update();
  }, [viewportTick, showDropdown, update]);

  const dismiss = useDismiss(context);
  const { getReferenceProps, getFloatingProps } = useInteractions([dismiss]);

  // On unmount, drop any pending debounce and abort an in-flight request so a
  // late response can't set state on a gone component.
  useEffect(() => {
    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      abortRef.current?.abort();
    };
  }, []);

  // Keep the committed commander in sync with externally-set values (edit-mode
  // preload, partner auto-fill) and with clears — but ignore the per-keystroke
  // updates that come from typing, which is what isTypingRef flags.
  useEffect(() => {
    if (!value) {
      setCommittedCommander("");
      return;
    }
    if (isTypingRef.current) {
      isTypingRef.current = false;
      return;
    }
    setCommittedCommander(value);
  }, [value]);

  // Drive the art preview off the committed commander. Show its art only when
  // the text still matches it (i.e. a real chosen card, not half-edited text);
  // otherwise fall back to the player's last-played default, or the placeholder.
  useEffect(() => {
    if (committedCommander && value === committedCommander) {
      setSelectedImage(pendingFor(committedCommander)?.art || preferenceArtUrl || artUrl);
    } else if (!value && defaultCommander && defaultArtUrl) {
      setSelectedImage(defaultArtUrl);
    } else {
      setSelectedImage(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, committedCommander, artUrl, preferenceArtUrl, defaultCommander, defaultArtUrl, pendingArt]);

  // Load last played commander suggestions
  useEffect(() => {
    if (!isUnsavedPlayer(playerId)) {
      const sortedGames = [...gamesData].sort((a: any, b: any) => new Date(b.dateCreated).getTime() - new Date(a.dateCreated).getTime());
      const commanders: { name: string; partnerCommander?: string }[] = [];
      let lastCommander: string | null = null;
      
      for (const game of sortedGames) {
        const playerInGame = (game.players as any[]).find((p: any) => p.playerId === playerId);
        if (playerInGame) {
          // Handle commander as string or array
          const isArray = Array.isArray(playerInGame.commander);
          let cmdString = isArray ? playerInGame.commander[0] : playerInGame.commander;
          let partnerCmd = isArray && playerInGame.commander.length > 1 ? playerInGame.commander[1] : undefined;

          // Drop the "Unknown"/empty placeholder so it never shows up as a
          // suggestion or the last-played default. Skip the play entirely if
          // it has no real primary commander; clear a placeholder partner.
          if (!isRealCommander(cmdString)) continue;
          if (!isRealCommander(partnerCmd)) partnerCmd = undefined;

          // Normalize partner order (sort alphabetically to ensure consistent ordering)
          if (partnerCmd) {
            const sorted = [cmdString, partnerCmd].sort();
            cmdString = sorted[0];
            partnerCmd = sorted[1];
          }
          
          // Set the first one we find as the last played
          if (!lastCommander) {
            lastCommander = cmdString;
            setLastPlayedCommander(cmdString);
          }
          // Collect all unique commanders this player has played (with normalized partners)
          if (!commanders.find(c => c.name === cmdString && c.partnerCommander === partnerCmd)) {
            commanders.push({ name: cmdString, partnerCommander: partnerCmd });
          }
        }
      }
      setPreviousCommanders(commanders);
    } else {
      setPreviousCommanders([]);
      setLastPlayedCommander(null);
    }
  }, [playerId, gamesData]);

  const searchCommanders = (query: string) => {
    const trimmed = query.trim();
    if (trimmed.length < MIN_QUERY_LENGTH) {
      setResults([]);
      setNoResults(false);
      setShowDropdown(false);
      setLoading(false);
      return;
    }

    // Cancel any request still in flight and mark this as the current query.
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    latestQueryRef.current = trimmed;

    setNoResults(false);
    setLoading(true);
    scryfallFetch(
      `https://api.scryfall.com/cards/search?q=is:commander+${encodeURIComponent(trimmed)}`,
      { signal: controller.signal }
    )
      .then(res => res.json())
      .then(data => {
        // A slower, older response may resolve after a newer one — ignore it so
        // it can't overwrite the results the user is actually waiting on.
        if (latestQueryRef.current !== trimmed) return;
        if (data.data && Array.isArray(data.data) && data.data.length > 0) {
          setResults(data.data.slice(0, 10).map((card: any) => ({
            name: card.name,
            id: card.id,
            image: savedArt(card.name)
              || card.image_uris?.small || card.image_uris?.normal
              || card.card_faces?.[0]?.image_uris?.small || undefined
          })));
          setNoResults(false);
          // Don't pop the list back open if the field was dismissed mid-search.
          if (isFocusedRef.current) setShowDropdown(true);
        } else {
          // Scryfall returns a 404 / empty set when nothing matches.
          setResults([]);
          setNoResults(true);
          if (isFocusedRef.current) setShowDropdown(true);
        }
        setLoading(false);
      })
      .catch((err) => {
        // An aborted request isn't a failure — a newer search supersedes it.
        if (err?.name === "AbortError") return;
        if (latestQueryRef.current !== trimmed) return;
        setResults([]);
        setLoading(false);
      });
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    // This value change is from typing — the sync effect must not treat it as a
    // committed commander and fetch art for it. (Art preview updates on select.)
    isTypingRef.current = true;
    onChange(val);

    // Any prior search is now irrelevant — drop its timer and in-flight request.
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    abortRef.current?.abort();

    // If input is empty, show previous commanders
    if (!val.trim()) {
      setResults(previousCommanders.map(cmd => ({ name: cmd.name, id: cmd.name, partnerCommander: cmd.partnerCommander, image: historyThumb(cmd.name) })));
      setNoResults(false);
      setShowDropdown(true);
      setLoading(false);
      return;
    }

    // User has started typing
    setHasStartedTyping(true);

    // Below the minimum, don't query or show a stale list — just wait.
    if (val.trim().length < MIN_QUERY_LENGTH) {
      setResults([]);
      setNoResults(false);
      setShowDropdown(false);
      setLoading(false);
      return;
    }

    // Open the menu and show the loading skeleton right away, so the dropdown
    // doesn't blink out during the debounce and the search feels responsive.
    setNoResults(false);
    setLoading(true);
    setShowDropdown(true);

    // Debounce so we only query once the user pauses, not on every keystroke.
    debounceTimer.current = setTimeout(() => {
      searchCommanders(val);
    }, SEARCH_DEBOUNCE_MS);
  };

  const handleSelect = (cardName: string, partnerCommander?: string) => {
    // A real card was chosen — commit it so the art preview fetches/loads for
    // it (this is the only place a typed-into field gets art).
    isTypingRef.current = false;
    setCommittedCommander(cardName);
    onChange(cardName);
    setShowDropdown(false);
    setResults([]);
    setNoResults(false);
    // Call the partner select callback if partner commander exists
    if (partnerCommander && onPartnerSelect) {
      onPartnerSelect(partnerCommander);
    }
  };

  const handleInputFocus = () => {
    isFocusedRef.current = true;
    // Show previous commanders when input is focused and empty
    if (!value.trim() && previousCommanders.length > 0) {
      setResults(previousCommanders.map(cmd => ({ name: cmd.name, id: cmd.name, partnerCommander: cmd.partnerCommander, image: historyThumb(cmd.name) })));
      setShowDropdown(true);
    }
  };

  const handleInputBlur = () => {
    // Dismiss the suggestions when the field loses focus — e.g. tapping the
    // mobile keyboard's Done/return — even if nothing was selected. Options
    // select on the row's onMouseDown, which fires before this blur, so taps
    // still register. Also cancel any pending debounced search so it can't
    // re-open the list after the keyboard is gone.
    isFocusedRef.current = false;
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    abortRef.current?.abort();
    setShowDropdown(false);
    setLoading(false);
  };

  const handleInputClick = () => {
    // When clicking an empty input, show previous commanders
    if (!value.trim() && previousCommanders.length > 0) {
      setResults(previousCommanders.map(cmd => ({ name: cmd.name, id: cmd.name, partnerCommander: cmd.partnerCommander, image: historyThumb(cmd.name) })));
      setShowDropdown(true);
    }
  };

  // The form's Return/Go key would otherwise submit the whole game with
  // whatever half-typed name is in the box. Take the top match instead, if one
  // is showing, and put the keyboard away.
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (value.trim() && showDropdown && !loading && results.length > 0) {
      handleSelect(results[0].name, results[0].partnerCommander);
    }
    e.currentTarget.blur();
  };

  return (
    <div className="commander-autocomplete">
      {/* Commander image preview — shimmers in instead of popping. */}
      <div className="commander-preview-slot">
        <ShimmerImage
          src={selectedImage || ''}
          alt={committedCommander || defaultCommander || 'commander'}
          title={committedCommander || defaultCommander || undefined}
          style={{ cursor: onCardClick ? 'pointer' : 'default' }}
          fallback={<div className="game-row-commander-img-placeholder">?</div>}
          onClick={(e) => {
            // This img sits inside the field's <label>, so a tap would otherwise
            // activate the label and focus the commander text input — popping the
            // mobile keyboard over the art selector. Cancel that default focus.
            e.preventDefault();
            if (onCardClick) {
              // Use the committed commander if there is one, else the default.
              const commanderName = committedCommander || defaultCommander;
              const imageUrl = committedCommander ? fullImageUrl : defaultFullImageUrl;
              if (commanderName) {
                onCardClick({ name: commanderName, imageUrl });
              }
            }
          }}
        />
      </div>
      <div style={{ flex: 1, minWidth: 0, position: 'relative' }}>
        <input
          ref={(el) => {
            refs.setReference(el);
            if (typeof inputRef === 'function') inputRef(el);
            else if (inputRef) (inputRef as React.MutableRefObject<HTMLInputElement | null>).current = el;
          }}
          type="text"
          value={value}
          onChange={handleInputChange}
          onFocus={handleInputFocus}
          onBlur={handleInputBlur}
          onClick={handleInputClick}
          enterKeyHint="done"
          // The suggested name comes from the parent (so a partner field shows
          // the partner, not the player's primary); fall back to history.
          // Keep "name" out of the placeholder and field name: iOS reads it as
          // a person's name and offers to AutoFill a contact.
          placeholder={hasStartedTyping ? "Find commander" : (placeholder ?? (defaultCommander || lastPlayedCommander || "Search commanders"))}
          name="commander-search"
          autoComplete="off"
          // Card names aren't dictionary words: iOS autocorrect turns "Atrax"
          // into "Attack" and leaves its bubble hanging over the form.
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          className="field-input"
          style={{ width: '100%' }}
          // Merged through floating-ui so its own handlers can't drop ours.
          {...getReferenceProps({ onKeyDown: handleKeyDown })}
        />
        {/* One floating menu for every state — loading skeleton, results, or
            "no results" — so it never blinks out or jumps between different
            boxes as a search resolves. */}
        {showDropdown && (loading || results.length > 0 || noResults) && (
          <FloatingPortal>
            <ul
              className="autocomplete-dropdown"
              ref={setListRef}
              style={{
                ...floatingStyles,
                margin: 0,
                padding: 0,
                listStyle: 'none'
              }}
              {...getFloatingProps()}
            >
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <li key={`sk-${i}`} className="ac-row ac-skeleton-row" aria-hidden="true">
                    <span className="ac-thumb skeleton" />
                    <span className="ac-skel-label skeleton skeleton-bar" />
                  </li>
                ))
              ) : results.length > 0 ? (
                (opensAbove ? [...results].reverse() : results).map((card, idx) => (
                  <li
                    key={`${card.id}|${card.partnerCommander ?? ''}|${idx}`}
                    className="ac-row"
                    onMouseDown={() => handleSelect(card.name, card.partnerCommander)}
                  >
                    <span className="ac-thumb">
                      {card.image ? (
                        <ShimmerImage src={card.image} alt={card.name} />
                      ) : (
                        <span className="ac-thumb-empty" aria-hidden="true" />
                      )}
                    </span>
                    <span className="ac-row-label">{card.name}{card.partnerCommander ? ` // ${card.partnerCommander}` : ''}</span>
                  </li>
                ))
              ) : (
                <li className="ac-row ac-empty">No commanders found</li>
              )}
            </ul>
          </FloatingPortal>
        )}
      </div>
    </div>
  );
};

type NewGameProps = {
  onSubmit: (gameData: any) => void | Promise<void>;
  onCancel?: () => void;
  // An unfinished form to pick up again, and where to report this one's
  // progress (null once it's back to its untouched state).
  draft?: { fields: unknown[]; notes: string } | null;
  onDraftChange?: (draft: { fields: PlayerField[]; notes: string } | null) => void;
  initialData?: {
    dateCreated: string;
    notes: string;
    players: Array<{
      playerId: string;
      commander: string | string[];
      placement: number;
    }>;
  };
};

interface PlayerField {
  // Stable across removals, so a row's own input state stays with that row.
  key: number;
  playerId: string;
  commander: string;
  partnerCommander: string;
  // The partner box is open (tapped "+ Add Partner", or the deck has one).
  partnerOpen: boolean;
  placement: number;
  addNew: boolean;
  newName: string;
  // The deck this player piloted most recently, offered as the default when the
  // commander field is left untouched. A partner pair defaults as a pair.
  lastPlayedCommander?: string;
  lastPlayedPartner?: string;
  // The player closed the suggested partner: keep it closed when the history
  // finishes loading.
  partnerDismissed?: boolean;
  // Art chosen for a player who isn't saved yet; saved with the game.
  pendingArt?: PendingArt;
}

let nextFieldKey = 1;

const NewGame: React.FC<NewGameProps> = ({ onSubmit, onCancel, initialData, draft, onDraftChange }) => {
  const players = usePlayers();
  const { games: gamesData } = useGames();
  const { activeSession, smartRefreshPlayers } = useSession();
  // Commander suggestions draw on a player's full history across every session,
  // not just the active one. Player rotation below still uses the current session.
  const { games: allGamesData } = useAllGames();
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const MIN_PLAYERS = 2;
  const MAX_PLAYERS = 8;
  const DEFAULT_PLAYERS = 4;
  // The deck a player piloted most recently (across all sessions), as
  // { commander, partner }. Partner order is normalized alphabetically to
  // match how pairs are stored on submit.
  function getLastPlayedDeck(playerId: string): { commander: string; partner: string } {
    if (isUnsavedPlayer(playerId)) return { commander: '', partner: '' };
    const sortedGames = [...allGamesData].sort((a: any, b: any) => new Date(b.dateCreated).getTime() - new Date(a.dateCreated).getTime());
    for (const game of sortedGames) {
      const playerInGame = (game.players as any[]).find((p: any) => p.playerId === playerId);
      if (!playerInGame) continue;
      const names: string[] = Array.isArray(playerInGame.commander)
        ? playerInGame.commander
        : [playerInGame.commander];
      // Skip the "Unknown"/empty placeholder and keep looking back for a
      // real commander to suggest as the default.
      const real = names.filter((n) => isRealCommander(n)).sort();
      if (real.length > 0) return { commander: real[0], partner: real[1] || '' };
    }
    return { commander: '', partner: '' };
  }

  // Helper to get the 4 players who played least recently
  function getLeastRecentlyPlayedPlayers() {
    // Map of playerId to last played date
    const lastPlayed: Record<string, string> = {};
    // Go through games in reverse chronological order
    const sortedGames = [...gamesData].sort((a: any, b: any) => new Date(b.dateCreated).getTime() - new Date(a.dateCreated).getTime());
    for (const game of sortedGames) {
      for (const p of game.players) {
        if (!lastPlayed[p.playerId]) {
          lastPlayed[p.playerId] = game.dateCreated;
        }
      }
    }
    // All player IDs from the player list
    const allPlayers = players.map(p => p.id);
    // Sort by last played date (oldest first, undefined last)
    const sortedByLastPlayed = allPlayers
      .map(pid => ({
        id: pid,
        last: lastPlayed[pid] || ''
      }))
      .sort((a, b) => {
        if (!a.last && !b.last) return 0;
        if (!a.last) return -1;
        if (!b.last) return 1;
        return new Date(a.last).getTime() - new Date(b.last).getTime();
      });
    return sortedByLastPlayed.slice(0, DEFAULT_PLAYERS).map(p => p.id);
  }

  const [playerFields, setPlayerFields] = useState<PlayerField[]>([]);
  const newNameRefs = useRef(new Map<number, HTMLInputElement | null>());
  const partnerRefs = useRef(new Map<number, HTMLInputElement | null>());

  // Fill the form once: from the game being edited, or (for a new game) with
  // the least recently played players as soon as the roster has loaded. Never
  // again after that, or a background data refresh would wipe the player's edits.
  const initializedRef = useRef(false);
  useEffect(() => {
    if (initializedRef.current) return;
    if (initialData) {
      initializedRef.current = true;
      setPlayerFields(
        initialData.players.map(p => {
          const commanders = Array.isArray(p.commander) ? [...p.commander].sort() : [p.commander];
          return {
            key: nextFieldKey++,
            playerId: p.playerId,
            commander: commanders[0] || '',
            partnerCommander: commanders[1] || '',
            partnerOpen: !!commanders[1],
            placement: p.placement,
            addNew: false,
            newName: ''
          };
        })
      );
      setNotes(initialData.notes || '');
      return;
    }
    if (draft) {
      initializedRef.current = true;
      setPlayerFields((draft.fields as PlayerField[]).map(f => ({ ...f, key: nextFieldKey++ })));
      setNotes(draft.notes);
      return;
    }
    if (players.length === 0) return;
    initializedRef.current = true;
    const defaultPlayers = getLeastRecentlyPlayedPlayers();
    setPlayerFields(
      Array(DEFAULT_PLAYERS).fill(null).map((_, i) => {
        const playerId = defaultPlayers[i] || '';
        const deck = getLastPlayedDeck(playerId);
        return {
          key: nextFieldKey++,
          playerId,
          commander: '',
          partnerCommander: '',
          partnerOpen: false,
          placement: i + 1,
          addNew: false,
          newName: '',
          lastPlayedCommander: deck.commander,
          lastPlayedPartner: deck.partner
        };
      })
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [players.length, initialData]);

  // The all-sessions game history loads asynchronously. Once it arrives,
  // backfill each field's last-played-commander hint without disturbing any
  // player/commander the user has already chosen.
  useEffect(() => {
    if (initialData) return;
    setPlayerFields(fields =>
      fields.map(f => {
        if (isUnsavedPlayer(f.playerId)) return f;
        const deck = getLastPlayedDeck(f.playerId);
        return { ...f, lastPlayedCommander: deck.commander, lastPlayedPartner: f.partnerDismissed ? '' : deck.partner };
      })
    );
    // eslint-disable-next-line
  }, [allGamesData]);

  const [notes, setNotes] = useState("");

  // Report the form as a draft once the player has changed something. Only what
  // they chose counts: the last-played hints fill in on their own later.
  const untouchedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!onDraftChange || initialData || playerFields.length === 0) return;
    const chosen = JSON.stringify({
      notes,
      fields: playerFields.map(f => [f.playerId, f.commander, f.partnerCommander, f.partnerOpen, f.placement, f.addNew, f.newName, f.pendingArt?.variant.id, !!f.partnerDismissed]),
    });
    if (untouchedRef.current === null) {
      // A resumed draft is already touched; a fresh form starts untouched.
      untouchedRef.current = draft ? '' : chosen;
      if (!draft) return;
    }
    onDraftChange(chosen === untouchedRef.current ? null : { fields: playerFields, notes });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerFields, notes]);
  const [selectedCard, setSelectedCard] = useState<{ name: string; imageUrl: string; fieldKey: number } | null>(null);

  const handlePlayerChange = (idx: number, playerId: string) => {
    // "+ Add new player…" isn't a real player: switch the row to a name box and
    // focus it right away, inside the tap, so iOS raises the keyboard.
    if (playerId === "__add__") {
      const key = playerFields[idx]?.key;
      flushSync(() => {
        setPlayerFields(fields => fields.map((f, i) =>
          i === idx
            ? { ...f, playerId: '', addNew: true, newName: '', commander: '', partnerCommander: '', partnerOpen: false, lastPlayedCommander: '', lastPlayedPartner: '', pendingArt: undefined }
            : f
        ));
      });
      if (key !== undefined) newNameRefs.current.get(key)?.focus();
      return;
    }

    setPlayerFields(fields => {
      // If the chosen player already occupies another slot, swap the two
      // players between slots rather than allowing a duplicate. Placement
      // belongs to the slot (Player 1 = Winner, etc.) and stays put; the
      // player and their commander travel together.
      const otherIdx = fields.findIndex((f, i) => i !== idx && f.playerId === playerId);
      if (otherIdx !== -1) {
        const carry = (f: PlayerField) => ({
          playerId: f.playerId,
          commander: f.commander,
          partnerCommander: f.partnerCommander,
          partnerOpen: f.partnerOpen,
          addNew: f.addNew,
          newName: f.newName,
          lastPlayedCommander: f.lastPlayedCommander,
          lastPlayedPartner: f.lastPlayedPartner,
          partnerDismissed: f.partnerDismissed,
          pendingArt: f.pendingArt,
        });
        const here = carry(fields[idx]);
        const there = carry(fields[otherIdx]);
        return fields.map((f, i) => {
          if (i === idx) return { ...f, ...there };
          if (i === otherIdx) return { ...f, ...here };
          return f;
        });
      }

      // Otherwise it's a normal pick of a player not yet in the game.
      const deck = getLastPlayedDeck(playerId);
      return fields.map((f, i) =>
        i === idx
          ? { ...f, playerId, addNew: false, newName: '', lastPlayedCommander: deck.commander, lastPlayedPartner: deck.partner, partnerDismissed: false, commander: '', partnerCommander: '', partnerOpen: false, pendingArt: undefined }
          : f
      );
    });
  };

  const handleCommanderChange = (idx: number, commander: string) => {
    setPlayerFields(fields => fields.map((f, i) =>
      i === idx ? { ...f, commander } : f
    ));
  };

  const handlePartnerCommanderChange = (idx: number, partnerCommander: string) => {
    setPlayerFields(fields => fields.map((f, i) =>
      i === idx ? { ...f, partnerCommander, partnerOpen: true } : f
    ));
  };

  // Open an empty partner box and put the cursor in it, inside the tap so iOS
  // raises the keyboard.
  const handleAddPartner = (idx: number) => {
    const key = playerFields[idx]?.key;
    flushSync(() => {
      setPlayerFields(fields => fields.map((f, i) =>
        i === idx ? { ...f, partnerOpen: true } : f
      ));
    });
    if (key !== undefined) partnerRefs.current.get(key)?.focus();
  };

  // Close the partner box (the player is running the primary alone this time).
  const handleRemovePartner = (idx: number) => {
    setPlayerFields(fields => fields.map((f, i) =>
      i === idx ? { ...f, partnerCommander: '', partnerOpen: false, lastPlayedPartner: '', partnerDismissed: true } : f
    ));
  };

  const handlePlacementChange = (idx: number, placement: number) => {
    setPlayerFields(fields => fields.map((f, i) =>
      i === idx ? { ...f, placement } : f
    ));
  };

  const handleNewPlayerName = (idx: number, name: string) => {
    setPlayerFields(fields => fields.map((f, i) =>
      i === idx ? { ...f, newName: name, playerId: name.trim() ? NEW_PLAYER_PREFIX + name.trim() : '' } : f
    ));
  };

  // A typed name that matches someone already in the season is that player.
  const handleNewPlayerBlur = (idx: number) => {
    const typed = playerFields[idx]?.newName.trim().toLowerCase();
    if (!typed) return;
    const existing = players.find(p => (p.name || '').trim().toLowerCase() === typed);
    if (existing) handlePlayerChange(idx, existing.id);
  };

  const handleChooseExisting = (idx: number) => {
    setPlayerFields(fields => fields.map((f, i) =>
      i === idx ? { ...f, playerId: '', addNew: false, newName: '', pendingArt: undefined } : f
    ));
  };

  const addPlayerField = () => {
    if (playerFields.length < MAX_PLAYERS) {
      setPlayerFields([...playerFields, {
        key: nextFieldKey++,
        playerId: '',
        commander: '',
        partnerCommander: '',
        partnerOpen: false,
        placement: playerFields.length + 1,
        addNew: false,
        newName: '',
        lastPlayedCommander: '',
        lastPlayedPartner: ''
      }]);
    }
  };

  const removePlayerField = (idx: number) => {
    if (playerFields.length > MIN_PLAYERS) {
      const newFields = playerFields.filter((_, i) => i !== idx);
      // Reassign placements after removal
      setPlayerFields(newFields.map((f, i) => ({ ...f, placement: i + 1 })));
    }
  };

  // Players typed in as new are created only now, when the game is saved, and
  // added to this season's roster; cancelling the form leaves nothing behind.
  // Their picked art is saved against the new player at the same time.
  const resolveNewPlayers = async (fields: PlayerField[]): Promise<Map<number, string>> => {
    const ids = new Map<number, string>();
    for (const f of fields) {
      if (!f.addNew || !f.newName.trim()) continue;
      const player = await findOrCreatePlayer(f.newName);
      ids.set(f.key, player.id);
    }
    if (ids.size === 0) return ids;
    await addPlayersToSessionRoster(activeSession, [...ids.values()]);
    for (const f of fields) {
      const id = ids.get(f.key);
      if (!id || !f.pendingArt) continue;
      try {
        await saveCommanderArtPreference(id, f.pendingArt.commander, f.pendingArt.variant);
      } catch (err) {
        // The art is a nicety; don't fail the game over it.
        console.warn("Couldn't save the new player's art:", err);
      }
    }
    smartRefreshPlayers().catch(() => {});
    return ids;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    // Validate all players have required fields
    // If commander is empty but lastPlayedCommander exists, use that
    const validPlayers = playerFields.filter(f => {
      const commander = f.commander.trim() || f.lastPlayedCommander;
      return f.playerId && commander;
    });
    if (validPlayers.length < MIN_PLAYERS) {
      alert(`Please add at least ${MIN_PLAYERS} players with commanders`);
      return;
    }

    // Placements may be shared — two (or more) players can tie for the same
    // finish, so no uniqueness check here.

    setIsSubmitting(true);
    try {
      let newIds: Map<number, string>;
      try {
        newIds = await resolveNewPlayers(validPlayers);
      } catch (err) {
        console.error("Couldn't create new players:", err);
        alert(saveErrorMessage(err, initialData ? 'Save Changes' : 'Create Game'));
        return;
      }

      // Build game data matching the backend structure
      const gameData = {
        players: validPlayers.map(f => {
          const playerId = newIds.get(f.key) || f.playerId;
          // Use commander if set, otherwise use lastPlayedCommander — and when the
          // default is used, the default partner (if any) comes with it.
          const usingDefault = !f.commander.trim();
          const primaryCommander = f.commander.trim() || f.lastPlayedCommander || '';
          const partnerCommander = f.partnerCommander.trim() || (usingDefault ? f.lastPlayedPartner || '' : '');
          // Use array for partners, string for single commander
          if (partnerCommander) {
            // Normalize partner order (sort alphabetically for consistency)
            const partners = [primaryCommander, partnerCommander].sort();
            return {
              playerId,
              commander: partners,
              placement: f.placement
            };
          }
          return {
            playerId,
            commander: primaryCommander,
            placement: f.placement
          };
        }),
        notes: notes.trim(),
        dateCreated: initialData ? initialData.dateCreated : new Date().toISOString()
      };

      gameData.players = withGapsAfterTies(gameData.players);
      // Sort players by placement (ascending - 1st place first)
      gameData.players.sort((a, b) => a.placement - b.placement);

      await onSubmit(gameData);
    } finally {
      setIsSubmitting(false);
    }
  };

  // The suggested partner shows (and submits) only while the suggested primary
  // is still in use — once the player types their own commander, the old
  // deck's partner no longer applies.
  const showDefaultPartner = (f: PlayerField) =>
    !f.commander && !f.partnerCommander && !!f.lastPlayedPartner;

  const selectedField = selectedCard ? playerFields.find(f => f.key === selectedCard.fieldKey) : undefined;
  const selectedFieldUnsaved = !!selectedField && isUnsavedPlayer(selectedField.playerId);

  return (
    <>
      <form className="new-game-form" onSubmit={handleSubmit}>
      <div className="form-section">
        <h3 className="section-title">Players & Results</h3>
        <div className="players-list">
          {playerFields.map((field, idx) => (
            <div key={field.key} className="player-entry">
              <div className="player-entry-header">
                <span className="player-number">Player {idx + 1}</span>
                {playerFields.length > MIN_PLAYERS && (
                  <button
                    type="button"
                    className="remove-player-btn"
                    onClick={() => removePlayerField(idx)}
                    aria-label={`Remove Player ${idx + 1}`}
                  >
                    ×
                  </button>
                )}
              </div>

              <div className="player-field-group" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div style={{ display: 'flex', gap: '0.875rem', alignItems: 'flex-end' }}>
                  <div style={{ flex: 1, position: 'relative' }}>
                    <label className="field-label" style={{ marginBottom: 0 }}>
                      Player Name
                      {!field.addNew ? (
                        <StaticDropdown
                          value={field.playerId}
                          onChange={(id) => handlePlayerChange(idx, id)}
                          options={[
                            ...players.map(p => ({ id: p.id, label: p.name })),
                            { id: "__add__", label: "+ Add new player…" }
                          ]}
                          placeholder="Select player"
                        />
                      ) : (
                        <input
                          ref={(el) => { newNameRefs.current.set(field.key, el); }}
                          type="text"
                          value={field.newName}
                          onChange={e => handleNewPlayerName(idx, e.target.value)}
                          onBlur={() => handleNewPlayerBlur(idx)}
                          onKeyDown={e => {
                            // Return finishes the name instead of submitting the game.
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              e.currentTarget.blur();
                            }
                          }}
                          enterKeyHint="done"
                          placeholder="New player's name"
                          autoCapitalize="words"
                          autoCorrect="off"
                          required
                          className="field-input"
                        />
                      )}
                    </label>
                    {field.addNew && (
                      <button
                        type="button"
                        className="choose-existing-btn"
                        onClick={() => handleChooseExisting(idx)}
                      >
                        Pick an existing player
                      </button>
                    )}
                  </div>
                  <div style={{ width: '100px', minWidth: '80px', position: 'relative', alignSelf: 'flex-start' }}>
                    <label className="field-label" style={{ marginBottom: 0 }}>
                      Placement
                      <StaticDropdown
                        value={String(field.placement)}
                        onChange={(val) => handlePlacementChange(idx, parseInt(val))}
                        options={Array.from({ length: playerFields.length }, (_, i) => {
                          const placement = i + 1;
                          let label = String(placement);
                          if (placement === 1) label = 'Winner';
                          else if (placement === 2) label = '2nd';
                          else if (placement === 3) label = '3rd';
                          else label = `${placement}th`;
                          return { id: String(placement), label };
                        })}
                        placeholder="Placement"
                      />
                    </label>
                  </div>
                </div>
                <label className="field-label" style={{ position: 'relative', marginTop: '0.5rem' }}>
                  Commander
                  <CommanderAutocomplete
                    value={field.commander}
                    onChange={val => handleCommanderChange(idx, val)}
                    playerId={field.playerId}
                    games={allGamesData}
                    defaultCommander={field.lastPlayedCommander}
                    pendingArt={field.pendingArt}
                    onCardClick={(card) => setSelectedCard({ ...card, fieldKey: field.key })}
                    onPartnerSelect={(partner) => {
                      // Auto-fill partner commander when selecting a commander with partner history
                      if (!field.partnerCommander || field.partnerCommander.trim() === '') {
                        handlePartnerCommanderChange(idx, partner);
                      }
                    }}
                  />
                </label>
                {(field.partnerOpen || field.partnerCommander || showDefaultPartner(field)) && (
                  <label className="field-label" style={{ position: 'relative', marginTop: '0.5rem' }}>
                    Partner Commander
                    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                      <CommanderAutocomplete
                        value={field.partnerCommander}
                        onChange={val => handlePartnerCommanderChange(idx, val)}
                        playerId={field.playerId}
                        games={allGamesData}
                        defaultCommander={showDefaultPartner(field) ? field.lastPlayedPartner : undefined}
                        placeholder={showDefaultPartner(field) ? field.lastPlayedPartner : "Search partner"}
                        pendingArt={field.pendingArt}
                        inputRef={(el) => { partnerRefs.current.set(field.key, el); }}
                        onCardClick={(card) => setSelectedCard({ ...card, fieldKey: field.key })}
                      />
                      <button
                        type="button"
                        onClick={() => handleRemovePartner(idx)}
                        className="remove-player-btn"
                        aria-label="Remove partner commander"
                        title="Remove partner commander"
                      >
                        ×
                      </button>
                    </div>
                  </label>
                )}
                {!field.partnerOpen && !field.partnerCommander && !showDefaultPartner(field) && (
                  <button
                    type="button"
                    onClick={() => handleAddPartner(idx)}
                    style={{
                      marginTop: '0.5rem',
                      padding: '0.5rem 0.75rem',
                      background: 'transparent',
                      border: '1.5px dashed var(--border)',
                      borderRadius: '0.5rem',
                      cursor: 'pointer',
                      color: 'var(--text-secondary)',
                      fontSize: '0.9rem',
                      transition: 'all 0.2s'
                    }}
                    onMouseOver={(e) => {
                      (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--accent)';
                      (e.currentTarget as HTMLButtonElement).style.color = 'var(--accent)';
                    }}
                    onMouseOut={(e) => {
                      (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--border)';
                      (e.currentTarget as HTMLButtonElement).style.color = 'var(--text-secondary)';
                    }}
                  >
                    + Add Partner Commander
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {playerFields.length < MAX_PLAYERS && (
          <button type="button" className="add-player-btn" onClick={addPlayerField}>
            + Add Another Player
          </button>
        )}
      </div>

      <div className="form-section">
        <label className="field-label">
          Game Notes (Optional)
          <textarea
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Add notes about this game (e.g., 'Epic 3-hour battle!', 'Anson pulled off an amazing combo win')..."
            className="field-input notes-input"
          />
        </label>
      </div>

      <FormActions
        submitLabel={initialData ? 'Save Changes' : 'Create Game'}
        loadingText={initialData ? 'Saving...' : 'Creating...'}
        onCancel={onCancel}
        isSubmitting={isSubmitting}
      />
    </form>

    <CardModal
      isOpen={!!selectedCard}
      imageUrl={selectedCard?.imageUrl || ""}
      cardName={selectedCard?.name || ""}
      // A player who isn't saved yet has nowhere to store art, so the pick is
      // held in the form and saved with the game.
      playerId={selectedField && !selectedFieldUnsaved ? selectedField.playerId : undefined}
      onPick={selectedFieldUnsaved ? (variant) => {
        const key = selectedCard!.fieldKey;
        const commander = selectedCard!.name;
        setPlayerFields(fields => fields.map(f =>
          f.key === key ? { ...f, pendingArt: { commander, variant } } : f
        ));
      } : undefined}
      pickedVariantId={
        selectedFieldUnsaved && selectedField?.pendingArt?.commander === selectedCard?.name
          ? selectedField?.pendingArt?.variant.id
          : undefined
      }
      onClose={() => setSelectedCard(null)}
    />
    </>
  );
};

export default NewGame;
