import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createInitialGameState,
  gameReducer,
  getCurrentPlayer,
} from '../engine/gameReducer';
import {
  clearLocalSession,
  loadCustomCards,
  loadLocalSession,
  loadUserSettings,
  saveCustomCards,
  saveLocalSession,
  saveUserSettings,
} from '../engine/persistence';
import {
  GameAction,
  GameSettings,
  GameState,
  PLAYER_COLORS,
  Player,
} from '../types/game';
import {
  sanitizeGuestAction,
  sanitizeText,
} from '../utils/sanitize';
import { PeerSyncTransport } from './peerTransport';
import {
  generateRoomCode,
  normalizeRoomCode,
  SessionMode,
  SyncStatus,
  SyncTransport,
} from './transport';

function createClientId(): string {
  return `client-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
}

export interface UseGameSessionResult {
  state: GameState;
  mode: SessionMode;
  roomCode: string | null;
  syncStatus: SyncStatus;
  syncDetail: string;
  localPlayerId: string | null;
  canControlTurn: boolean;
  savedSession: GameState | null;
  dispatch: (action: GameAction) => void;
  startLocalGame: (
    playerNames: string[],
    settings?: Partial<GameSettings>
  ) => void;
  resumeLocalGame: () => void;
  discardSavedSession: () => void;
  createSyncRoom: (hostName: string, settings?: Partial<GameSettings>) => void;
  joinSyncRoom: (roomCode: string, guestName: string) => void;
  startSyncRoomGame: (settings?: Partial<GameSettings>) => void;
  convertToLocalMode: () => void;
  leaveSession: () => void;
}

export function useGameSession(): UseGameSessionResult {
  const [state, setState] = useState<GameState>(() => {
    const initial = createInitialGameState(loadCustomCards());
    const savedPrefs = loadUserSettings();
    return {
      ...initial,
      settings: {
        ...initial.settings,
        ...savedPrefs,
      },
    };
  });
  const [mode, setMode] = useState<SessionMode>('local');
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncDetail, setSyncDetail] = useState<string>('');
  const [localPlayerId, setLocalPlayerId] = useState<string | null>(null);
  const [savedSession, setSavedSession] = useState<GameState | null>(() =>
    loadLocalSession()
  );

  const clientIdRef = useRef<string>(createClientId());
  const transportRef = useRef<SyncTransport | null>(null);
  const stateRef = useRef<GameState>(state);
  const modeRef = useRef<SessionMode>(mode);

  stateRef.current = state;
  modeRef.current = mode;

  // Persist custom cards and user settings whenever they change
  useEffect(() => {
    saveCustomCards(state.customCards);
  }, [state.customCards]);

  useEffect(() => {
    saveUserSettings({
      avoidAudioPrompts: state.settings.avoidAudioPrompts,
      hapticsEnabled: state.settings.hapticsEnabled,
      timerEnabled: state.settings.timerEnabled,
      ritualEnabled: state.settings.ritualEnabled,
    });
  }, [
    state.settings.avoidAudioPrompts,
    state.settings.hapticsEnabled,
    state.settings.timerEnabled,
    state.settings.ritualEnabled,
  ]);

  // Auto-save active local session for quick resume
  useEffect(() => {
    if (mode === 'local' && (state.phase === 'table' || state.phase === 'ritual')) {
      saveLocalSession(state);
    }
  }, [mode, state]);

  // Clean up transport on unmount
  useEffect(() => {
    return () => {
      transportRef.current?.destroy();
      transportRef.current = null;
    };
  }, []);

  const applyHostAction = useCallback((action: GameAction) => {
    setState((prev) => {
      const next = gameReducer(prev, action);
      stateRef.current = next;
      if (modeRef.current === 'host') {
        transportRef.current?.broadcastState(next);
      }
      return next;
    });
  }, []);

  const dispatch = useCallback(
    (action: GameAction) => {
      if (modeRef.current === 'guest') {
        transportRef.current?.sendToHost({
          type: 'CLIENT_ACTION',
          clientId: clientIdRef.current,
          action,
        });
        return;
      }
      applyHostAction(action);
    },
    [applyHostAction]
  );

  const destroyTransport = useCallback(() => {
    transportRef.current?.destroy();
    transportRef.current = null;
    setRoomCode(null);
    setSyncStatus('idle');
    setSyncDetail('');
  }, []);

  const startLocalGame = useCallback(
    (playerNames: string[], settings?: Partial<GameSettings>) => {
      destroyTransport();
      setMode('local');
      modeRef.current = 'local';
      setLocalPlayerId(null);

      const players: Player[] = playerNames
        .map((n) => n.trim())
        .filter(Boolean)
        .slice(0, 8)
        .map((name, idx) => ({
          id: `local-${idx + 1}`,
          name,
          color: PLAYER_COLORS[idx % PLAYER_COLORS.length],
          connected: true,
        }));

      applyHostAction({
        type: 'START_GAME',
        players,
        settings,
      });
    },
    [applyHostAction, destroyTransport]
  );

  const resumeLocalGame = useCallback(() => {
    const loaded = loadLocalSession();
    if (!loaded) return;
    destroyTransport();
    setMode('local');
    modeRef.current = 'local';
    setLocalPlayerId(null);
    setState(loaded);
  }, [destroyTransport]);

  const discardSavedSession = useCallback(() => {
    clearLocalSession();
    setSavedSession(null);
  }, []);

  const createSyncRoom = useCallback(
    (hostName: string, settings?: Partial<GameSettings>) => {
      destroyTransport();
      const code = generateRoomCode();
      const hostId = clientIdRef.current;

      const hostPlayer: Player = {
        id: hostId,
        name: hostName.trim() || '房主',
        color: PLAYER_COLORS[0],
        isHost: true,
        connected: true,
      };

      const initialState: GameState = {
        ...createInitialGameState(stateRef.current.customCards),
        phase: 'lobby',
        players: [hostPlayer],
        settings: {
          ...stateRef.current.settings,
          ...settings,
        },
      };

      setMode('host');
      modeRef.current = 'host';
      setRoomCode(code);
      setLocalPlayerId(hostId);
      setState(initialState);
      stateRef.current = initialState;

      const transport = new PeerSyncTransport('host', code, hostId, {
        onStatusChange: (status, detail) => {
          setSyncStatus(status);
          setSyncDetail(detail ?? '');
        },
        onMessage: (message, fromPeerId) => {
          if (message.type === 'JOIN_REQUEST') {
            const safeClientId = sanitizeText(message.clientId, 64);
            if (!safeClientId) return;
            const safeName = sanitizeText(message.name, 14);
            setState((prev) => {
              const existingIdx = prev.players.findIndex(
                (p) => p.id === safeClientId
              );
              let nextPlayers: Player[];
              if (existingIdx >= 0) {
                nextPlayers = prev.players.map((p, idx) =>
                  idx === existingIdx
                    ? {
                        ...p,
                        name: safeName || p.name,
                        peerId: fromPeerId,
                        connected: true,
                      }
                    : p
                );
              } else {
                if (prev.players.length >= 8) {
                  return prev;
                }
                nextPlayers = [
                  ...prev.players,
                  {
                    id: safeClientId,
                    name: safeName || `玩家 ${prev.players.length + 1}`,
                    color:
                      PLAYER_COLORS[prev.players.length % PLAYER_COLORS.length],
                    peerId: fromPeerId,
                    isHost: false,
                    connected: true,
                  },
                ];
              }
              const next = { ...prev, players: nextPlayers };
              stateRef.current = next;
              transport.broadcastState(next);
              return next;
            });
          } else if (message.type === 'CLIENT_ACTION') {
            const safeClientId = sanitizeText(message.clientId, 64);
            if (!safeClientId) return;
            const sanitizedAction = sanitizeGuestAction(
              message.action,
              safeClientId
            );
            if (!sanitizedAction) return;

            // Host validates and applies sanitized action, then broadcasts to all
            const current = stateRef.current;
            const currentTurnPlayer = getCurrentPlayer(current);

            if (
              sanitizedAction.type === 'SUBMIT_REPLY' ||
              sanitizedAction.type === 'MARK_ROUND_READ'
            ) {
              applyHostAction(sanitizedAction);
              return;
            }

            const isAlwaysAllowed =
              sanitizedAction.type === 'ADD_RESONANCE' ||
              sanitizedAction.type === 'TOGGLE_FOLLOW_UPS' ||
              sanitizedAction.type === 'TOGGLE_SAVE_CARD' ||
              sanitizedAction.type === 'ADD_CUSTOM_CARD';

            const isTurnOwner = currentTurnPlayer?.id === safeClientId;
            if (
              isAlwaysAllowed ||
              isTurnOwner ||
              current.settings.allowAnyoneControl
            ) {
              applyHostAction(sanitizedAction);
            }
          }
        },
        onPeerDisconnected: (peerId) => {
          setState((prev) => {
            const nextPlayers = prev.players.map((p) =>
              p.peerId === peerId ? { ...p, connected: false } : p
            );
            const next = { ...prev, players: nextPlayers };
            stateRef.current = next;
            transport.broadcastState(next);
            return next;
          });
        },
      });

      transportRef.current = transport;
      transport.broadcastState(initialState);
    },
    [applyHostAction, destroyTransport]
  );

  const joinSyncRoom = useCallback(
    (inputCode: string, guestName: string) => {
      const code = normalizeRoomCode(inputCode);
      if (code.length < 4) return;

      destroyTransport();
      const guestId = clientIdRef.current;

      setMode('guest');
      modeRef.current = 'guest';
      setRoomCode(code);
      setLocalPlayerId(guestId);

      const transport = new PeerSyncTransport('guest', code, guestId, {
        onStatusChange: (status, detail) => {
          setSyncStatus(status);
          setSyncDetail(detail ?? '');
        },
        onMessage: (message) => {
          if (
            message.type === 'STATE_SYNC' &&
            message.state &&
            typeof message.state === 'object' &&
            Array.isArray(message.state.players)
          ) {
            setState(message.state);
            stateRef.current = message.state;
          } else if (message.type === 'ROOM_CLOSED') {
            setSyncStatus('disconnected');
            setSyncDetail(sanitizeText(message.reason, 120));
          }
        },
      });

      transportRef.current = transport;
      transport.sendToHost({
        type: 'JOIN_REQUEST',
        clientId: guestId,
        name: guestName.trim() || '旅人',
      });
    },
    [destroyTransport]
  );

  const startSyncRoomGame = useCallback(
    (settings?: Partial<GameSettings>) => {
      if (modeRef.current !== 'host') return;
      const players = stateRef.current.players;
      if (players.length === 0) return;

      applyHostAction({
        type: 'START_GAME',
        players,
        settings,
      });
    },
    [applyHostAction]
  );

  const convertToLocalMode = useCallback(() => {
    destroyTransport();
    setMode('local');
    modeRef.current = 'local';
    setLocalPlayerId(null);
  }, [destroyTransport]);

  const leaveSession = useCallback(() => {
    destroyTransport();
    setMode('local');
    modeRef.current = 'local';
    setLocalPlayerId(null);
    clearLocalSession();
    setSavedSession(null);
    setState((prev) => ({
      ...createInitialGameState(prev.customCards),
      settings: prev.settings,
    }));
  }, [destroyTransport]);

  const currentPlayer = getCurrentPlayer(state);
  const canControlTurn =
    mode === 'local' ||
    mode === 'host' ||
    state.settings.allowAnyoneControl ||
    (localPlayerId !== null && currentPlayer?.id === localPlayerId);

  return {
    state,
    mode,
    roomCode,
    syncStatus,
    syncDetail,
    localPlayerId,
    canControlTurn,
    savedSession,
    dispatch,
    startLocalGame,
    resumeLocalGame,
    discardSavedSession,
    createSyncRoom,
    joinSyncRoom,
    startSyncRoomGame,
    convertToLocalMode,
    leaveSession,
  };
}
