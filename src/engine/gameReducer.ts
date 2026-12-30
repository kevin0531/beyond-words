import { getAllCards, getCardsByTier } from '../data/deck';
import {
  Card,
  CardReply,
  CardTier,
  GameAction,
  GameSettings,
  GameState,
  Player,
  TIER_ORDER,
} from '../types/game';

export const DEFAULT_SETTINGS: GameSettings = {
  ritualEnabled: true,
  timerEnabled: true,
  timerMinutes: 5,
  hapticsEnabled: true,
  allowAnyoneControl: false,
  remoteReplyMode: false,
  avoidAudioPrompts: true,
};

export interface RoundGateStatus {
  isGated: boolean;
  requiredPlayers: Player[];
  repliedPlayerIds: string[];
  missingReplyPlayers: Player[];
  allReplied: boolean;
  readByPlayerIds: string[];
  missingReadPlayers: Player[];
  allRead: boolean;
  canAdvanceTurn: boolean;
}

function createEmptyTierCounts(): Record<CardTier, number> {
  return {
    warmup: 0,
    star1: 0,
    star2: 0,
    star3: 0,
    closing: 0,
  };
}

function createSessionId(): string {
  return `sess-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

export function createInitialGameState(customCards: Card[] = []): GameState {
  return {
    sessionId: createSessionId(),
    startedAt: Date.now(),
    phase: 'lobby',
    players: [],
    currentTurnIndex: 0,
    currentTier: 'warmup',
    activeCard: null,
    drawnCardIds: [],
    skippedCardIds: [],
    savedCardIds: [],
    customCards,
    turnsCompletedInTier: createEmptyTierCounts(),
    dismissedTierPromptFor: [],
    highestTierReached: 'warmup',
    totalCardsDiscussed: 0,
    settings: { ...DEFAULT_SETTINGS },
  };
}

function tierRank(tier: CardTier): number {
  return TIER_ORDER.indexOf(tier);
}

function pickRandomCard(pool: Card[], seed?: number): Card | null {
  if (pool.length === 0) return null;
  const r =
    typeof seed === 'number'
      ? Math.abs(seed) % pool.length
      : Math.floor(Math.random() * pool.length);
  return pool[r] ?? pool[0];
}

export function getAvailableCardsForTier(
  state: GameState,
  tier: CardTier,
  excludeCardId?: string
): Card[] {
  const rawTierCards = getCardsByTier(tier, state.customCards);
  const tierCards = state.settings.avoidAudioPrompts
    ? rawTierCards.filter((c) => !c.audioRelated)
    : rawTierCards;
  const drawnSet = new Set(state.drawnCardIds);
  const skippedSet = new Set(state.skippedCardIds);

  const fresh = tierCards.filter(
    (c) => !drawnSet.has(c.id) && !skippedSet.has(c.id) && c.id !== excludeCardId
  );
  if (fresh.length > 0) return fresh;

  const recycleSkipped = tierCards.filter(
    (c) => !drawnSet.has(c.id) && c.id !== excludeCardId
  );
  if (recycleSkipped.length > 0) return recycleSkipped;

  return [];
}

export function getRoundGateStatus(state: GameState): RoundGateStatus {
  const active = state.activeCard;
  const requiredPlayers = state.players.filter((p) => p.connected !== false);
  const effectivePlayers =
    requiredPlayers.length > 0 ? requiredPlayers : state.players;

  const isGated = Boolean(
    state.settings.remoteReplyMode && active && active.isFlipped
  );

  if (!active || !active.isFlipped) {
    return {
      isGated: false,
      requiredPlayers: effectivePlayers,
      repliedPlayerIds: [],
      missingReplyPlayers: effectivePlayers,
      allReplied: false,
      readByPlayerIds: [],
      missingReadPlayers: effectivePlayers,
      allRead: false,
      canAdvanceTurn: true,
    };
  }

  const repliedSet = new Set(active.replies.map((r) => r.playerId));
  const missingReplyPlayers = effectivePlayers.filter(
    (p) => !repliedSet.has(p.id)
  );
  const allReplied =
    effectivePlayers.length > 0 && missingReplyPlayers.length === 0;

  const readSet = new Set(active.readByPlayerIds);
  const missingReadPlayers = effectivePlayers.filter((p) => !readSet.has(p.id));
  const allRead =
    allReplied && effectivePlayers.length > 0 && missingReadPlayers.length === 0;

  return {
    isGated,
    requiredPlayers: effectivePlayers,
    repliedPlayerIds: Array.from(repliedSet),
    missingReplyPlayers,
    allReplied,
    readByPlayerIds: Array.from(readSet),
    missingReadPlayers,
    allRead,
    canAdvanceTurn: !isGated || (allReplied && allRead),
  };
}

export function shouldSuggestTierUp(state: GameState): CardTier | null {
  const tier = state.currentTier;
  const nextIndex = tierRank(tier) + 1;
  if (nextIndex >= TIER_ORDER.length) return null;
  if (state.dismissedTierPromptFor.includes(tier)) return null;
  if (state.players.length === 0) return null;

  const completed = state.turnsCompletedInTier[tier] ?? 0;
  if (completed >= state.players.length) {
    return TIER_ORDER[nextIndex];
  }
  return null;
}

function advanceTurn(state: GameState): GameState {
  if (state.players.length === 0) return state;

  const nextTurnIndex = (state.currentTurnIndex + 1) % state.players.length;
  const discussedCard = state.activeCard?.isFlipped
    ? getAllCards(state.customCards).find(
        (c) => c.id === state.activeCard?.cardId
      )
    : undefined;

  const tierToIncrement = discussedCard?.tier ?? state.currentTier;
  const nextTierCounts = state.activeCard?.isFlipped
    ? {
        ...state.turnsCompletedInTier,
        [tierToIncrement]:
          (state.turnsCompletedInTier[tierToIncrement] ?? 0) + 1,
      }
    : state.turnsCompletedInTier;

  return {
    ...state,
    currentTurnIndex: nextTurnIndex,
    activeCard: null,
    turnsCompletedInTier: nextTierCounts,
    totalCardsDiscussed: state.activeCard?.isFlipped
      ? state.totalCardsDiscussed + 1
      : state.totalCardsDiscussed,
  };
}

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case 'REPLACE_STATE':
      return action.state;

    case 'START_GAME': {
      const players = action.players.filter((p) => p.name.trim().length > 0);
      if (players.length === 0) return state;

      const settings: GameSettings = {
        ...state.settings,
        ...action.settings,
      };
      const initialTier = action.initialTier ?? 'warmup';
      const customCards = action.customCards ?? state.customCards;

      return {
        sessionId: createSessionId(),
        startedAt: Date.now(),
        phase: settings.ritualEnabled ? 'ritual' : 'table',
        players,
        currentTurnIndex: 0,
        currentTier: initialTier,
        activeCard: null,
        drawnCardIds: [],
        skippedCardIds: [],
        savedCardIds: [],
        customCards,
        turnsCompletedInTier: createEmptyTierCounts(),
        dismissedTierPromptFor: [],
        highestTierReached: initialTier,
        totalCardsDiscussed: 0,
        settings,
      };
    }

    case 'COMPLETE_RITUAL':
      return {
        ...state,
        phase: 'table',
      };

    case 'SELECT_TIER': {
      if (action.tier === state.currentTier) return state;
      const highestTierReached =
        tierRank(action.tier) > tierRank(state.highestTierReached)
          ? action.tier
          : state.highestTierReached;

      return {
        ...state,
        currentTier: action.tier,
        activeCard: state.activeCard?.isFlipped ? state.activeCard : null,
        highestTierReached,
      };
    }

    case 'DRAW_CARD': {
      const currentPlayer = state.players[state.currentTurnIndex];
      if (!currentPlayer) return state;

      const available = getAvailableCardsForTier(state, state.currentTier);
      const chosen = pickRandomCard(available, action.seed);
      if (!chosen) return state;

      const highestTierReached =
        tierRank(state.currentTier) > tierRank(state.highestTierReached)
          ? state.currentTier
          : state.highestTierReached;

      return {
        ...state,
        highestTierReached,
        activeCard: {
          cardId: chosen.id,
          isFlipped: false,
          drawnByPlayerId: currentPlayer.id,
          answeringPlayerId: currentPlayer.id,
          isGroupAnswer: false,
          showFollowUps: false,
          resonanceCount: 0,
          startedAt: null,
          replies: [],
          readByPlayerIds: [],
        },
      };
    }

    case 'FLIP_CARD': {
      if (!state.activeCard) {
        const currentPlayer = state.players[state.currentTurnIndex];
        if (!currentPlayer) return state;
        const available = getAvailableCardsForTier(state, state.currentTier);
        const chosen = pickRandomCard(available);
        if (!chosen) return state;

        const highestTierReached =
          tierRank(state.currentTier) > tierRank(state.highestTierReached)
            ? state.currentTier
            : state.highestTierReached;

        return {
          ...state,
          highestTierReached,
          drawnCardIds: [...state.drawnCardIds, chosen.id],
          activeCard: {
            cardId: chosen.id,
            isFlipped: true,
            drawnByPlayerId: currentPlayer.id,
            answeringPlayerId: currentPlayer.id,
            isGroupAnswer: false,
            showFollowUps: false,
            resonanceCount: 0,
            startedAt: action.now ?? Date.now(),
            replies: [],
            readByPlayerIds: [],
          },
        };
      }

      if (state.activeCard.isFlipped) return state;

      const alreadyRecorded = state.drawnCardIds.includes(
        state.activeCard.cardId
      );
      return {
        ...state,
        drawnCardIds: alreadyRecorded
          ? state.drawnCardIds
          : [...state.drawnCardIds, state.activeCard.cardId],
        activeCard: {
          ...state.activeCard,
          isFlipped: true,
          startedAt: action.now ?? Date.now(),
        },
      };
    }

    case 'SWAP_CARD': {
      if (!state.activeCard) return state;
      const previousCardId = state.activeCard.cardId;
      const previousCard = getAllCards(state.customCards).find(
        (c) => c.id === previousCardId
      );
      const targetTier = previousCard?.tier ?? state.currentTier;

      const nextDrawn = state.drawnCardIds.filter((id) => id !== previousCardId);
      const nextSkipped = state.skippedCardIds.includes(previousCardId)
        ? state.skippedCardIds
        : [...state.skippedCardIds, previousCardId];

      const tempState: GameState = {
        ...state,
        drawnCardIds: nextDrawn,
        skippedCardIds: nextSkipped,
      };

      const pool = getAvailableCardsForTier(
        tempState,
        targetTier,
        previousCardId
      );
      const replacement = pickRandomCard(pool, action.seed);
      if (!replacement) return state;

      return {
        ...tempState,
        drawnCardIds: [...nextDrawn, replacement.id],
        activeCard: {
          ...state.activeCard,
          cardId: replacement.id,
          isFlipped: true,
          isGroupAnswer: false,
          showFollowUps: false,
          resonanceCount: 0,
          startedAt: action.now ?? Date.now(),
          replies: [],
          readByPlayerIds: [],
        },
      };
    }

    case 'DELEGATE_CARD': {
      if (!state.activeCard) return state;
      const exists = state.players.some((p) => p.id === action.targetPlayerId);
      if (!exists) return state;

      return {
        ...state,
        activeCard: {
          ...state.activeCard,
          answeringPlayerId: action.targetPlayerId,
          isGroupAnswer: false,
        },
      };
    }

    case 'TOGGLE_GROUP_ANSWER': {
      if (!state.activeCard) return state;
      return {
        ...state,
        activeCard: {
          ...state.activeCard,
          isGroupAnswer: !state.activeCard.isGroupAnswer,
        },
      };
    }

    case 'TOGGLE_FOLLOW_UPS': {
      if (!state.activeCard) return state;
      return {
        ...state,
        activeCard: {
          ...state.activeCard,
          showFollowUps: !state.activeCard.showFollowUps,
        },
      };
    }

    case 'ADD_RESONANCE': {
      if (!state.activeCard || !state.activeCard.isFlipped) return state;
      return {
        ...state,
        activeCard: {
          ...state.activeCard,
          resonanceCount: state.activeCard.resonanceCount + 1,
        },
      };
    }

    case 'TOGGLE_SAVE_CARD': {
      const targetId = action.cardId ?? state.activeCard?.cardId;
      if (!targetId) return state;

      const isSaved = state.savedCardIds.includes(targetId);
      return {
        ...state,
        savedCardIds: isSaved
          ? state.savedCardIds.filter((id) => id !== targetId)
          : [...state.savedCardIds, targetId],
      };
    }

    case 'SUBMIT_REPLY': {
      if (!state.activeCard || !state.activeCard.isFlipped) return state;
      const trimmed = action.text.trim();
      const photos = (action.photos ?? []).slice(0, 3);
      if (!trimmed && photos.length === 0) return state;

      const player = state.players.find((p) => p.id === action.playerId);
      if (!player) return state;

      const now = action.now ?? Date.now();
      const existingIdx = state.activeCard.replies.findIndex(
        (r) => r.playerId === action.playerId
      );

      let nextReplies: CardReply[];
      if (existingIdx >= 0) {
        nextReplies = state.activeCard.replies.map((r, idx) =>
          idx === existingIdx
            ? {
                ...r,
                playerName: player.name,
                playerColor: player.color,
                text: trimmed,
                photos,
                updatedAt: now,
              }
            : r
        );
      } else {
        nextReplies = [
          ...state.activeCard.replies,
          {
            id: `reply-${now.toString(36)}-${Math.random()
              .toString(36)
              .slice(2, 5)}`,
            playerId: player.id,
            playerName: player.name,
            playerColor: player.color,
            text: trimmed,
            photos,
            createdAt: now,
          },
        ];
      }

      // Whenever a new or edited reply arrives, reset read confirmations so
      // everyone confirms they have read the latest complete set of replies.
      return {
        ...state,
        activeCard: {
          ...state.activeCard,
          replies: nextReplies,
          readByPlayerIds: [],
        },
      };
    }

    case 'MARK_ROUND_READ': {
      if (!state.activeCard || !state.activeCard.isFlipped) return state;
      const playerExists = state.players.some((p) => p.id === action.playerId);
      if (!playerExists) return state;

      const gate = getRoundGateStatus(state);
      // Must wait until every active player has submitted a reply first
      if (!gate.allReplied) return state;

      if (state.activeCard.readByPlayerIds.includes(action.playerId)) {
        return state;
      }

      return {
        ...state,
        activeCard: {
          ...state.activeCard,
          readByPlayerIds: [
            ...state.activeCard.readByPlayerIds,
            action.playerId,
          ],
        },
      };
    }

    case 'NEXT_TURN': {
      const gate = getRoundGateStatus(state);
      if (!gate.canAdvanceTurn) {
        return state;
      }
      return advanceTurn(state);
    }

    case 'FORCE_NEXT_TURN':
      return advanceTurn(state);

    case 'DISMISS_TIER_PROMPT': {
      if (state.dismissedTierPromptFor.includes(action.tier)) return state;
      return {
        ...state,
        dismissedTierPromptFor: [...state.dismissedTierPromptFor, action.tier],
      };
    }

    case 'ACCEPT_TIER_UP': {
      const highestTierReached =
        tierRank(action.nextTier) > tierRank(state.highestTierReached)
          ? action.nextTier
          : state.highestTierReached;

      return {
        ...state,
        currentTier: action.nextTier,
        highestTierReached,
        dismissedTierPromptFor: state.dismissedTierPromptFor.includes(
          state.currentTier
        )
          ? state.dismissedTierPromptFor
          : [...state.dismissedTierPromptFor, state.currentTier],
      };
    }

    case 'ADD_CUSTOM_CARD': {
      const existingInTier = getCardsByTier(
        action.card.tier,
        state.customCards
      );
      const newCard: Card = {
        id: `custom-${action.card.tier}-${Date.now().toString(36)}-${Math.random()
          .toString(36)
          .slice(2, 5)}`,
        tier: action.card.tier,
        number: existingInTier.length + 1,
        prompt: action.card.prompt.trim(),
        followUps: action.card.followUps,
        isCustom: true,
      };

      return {
        ...state,
        customCards: [...state.customCards, newCard],
      };
    }

    case 'UPDATE_SETTINGS':
      return {
        ...state,
        settings: {
          ...state.settings,
          ...action.settings,
        },
      };

    case 'RESET_TIER_DECK': {
      const tierIds = new Set(
        getCardsByTier(action.tier, state.customCards).map((c) => c.id)
      );
      return {
        ...state,
        drawnCardIds: state.drawnCardIds.filter((id) => !tierIds.has(id)),
        skippedCardIds: state.skippedCardIds.filter((id) => !tierIds.has(id)),
      };
    }

    case 'FINISH_SESSION': {
      const countCurrent = state.activeCard?.isFlipped ? 1 : 0;
      return {
        ...state,
        phase: 'summary',
        totalCardsDiscussed: state.totalCardsDiscussed + countCurrent,
        activeCard: null,
      };
    }

    case 'RETURN_TO_LOBBY':
      return {
        ...createInitialGameState(state.customCards),
        settings: state.settings,
      };

    case 'SYNC_PLAYERS': {
      if (action.players.length === 0) return state;
      const safeIndex = state.currentTurnIndex % action.players.length;
      return {
        ...state,
        players: action.players,
        currentTurnIndex: safeIndex,
      };
    }

    default:
      return state;
  }
}

export function getCurrentPlayer(state: GameState): Player | undefined {
  return state.players[state.currentTurnIndex];
}
