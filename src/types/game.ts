export type CardTier = 'warmup' | 'star1' | 'star2' | 'star3' | 'closing';

export interface TierMeta {
  id: CardTier;
  label: string;
  shortLabel: string;
  stars: number;
  subtitle: string;
  description: string;
  accentHex: string;
  recommendedTurnsPerPlayer: number;
  nextTier?: CardTier;
}

export interface Card {
  id: string;
  tier: CardTier;
  number: number;
  prompt: string;
  followUps: [string, string];
  isCustom?: boolean;
  /** True when prompt or follow-ups rely on sound, music, songs, or hearing experiences */
  audioRelated?: boolean;
}

export interface Player {
  id: string;
  name: string;
  color: string;
  peerId?: string;
  isHost?: boolean;
  connected?: boolean;
}

export interface CardReply {
  id: string;
  playerId: string;
  playerName: string;
  playerColor: string;
  text: string;
  photos?: string[];
  createdAt: number;
  updatedAt?: number;
}

export interface ActiveCardState {
  cardId: string;
  isFlipped: boolean;
  drawnByPlayerId: string;
  answeringPlayerId: string;
  isGroupAnswer: boolean;
  showFollowUps: boolean;
  resonanceCount: number;
  startedAt: number | null;
  replies: CardReply[];
  readByPlayerIds: string[];
}

export interface GameSettings {
  ritualEnabled: boolean;
  timerEnabled: boolean;
  timerMinutes: number;
  hapticsEnabled: boolean;
  allowAnyoneControl: boolean;
  remoteReplyMode: boolean;
  /** Deaf / hard-of-hearing inclusive filter: skip sound & music prompts */
  avoidAudioPrompts: boolean;
}

export type GamePhase = 'lobby' | 'ritual' | 'table' | 'summary';

export interface GameState {
  sessionId: string;
  startedAt: number;
  phase: GamePhase;
  players: Player[];
  currentTurnIndex: number;
  currentTier: CardTier;
  activeCard: ActiveCardState | null;
  drawnCardIds: string[];
  skippedCardIds: string[];
  savedCardIds: string[];
  customCards: Card[];
  turnsCompletedInTier: Record<CardTier, number>;
  dismissedTierPromptFor: CardTier[];
  highestTierReached: CardTier;
  totalCardsDiscussed: number;
  settings: GameSettings;
}

export interface DailyEntry {
  id: string;
  authorName: string;
  authorColor: string;
  text: string;
  photos: string[];
  createdAt: number;
}

export type DailyTopicKind = 'life' | 'photo';

export interface DailyTopicRecord {
  id: string;
  kind?: DailyTopicKind;
  dateKey: string; // YYYY-MM-DD
  promptId: string;
  prompt: string;
  category: string;
  createdAt: number;
  expiresAt: number; // createdAt + 30 days
  entries: DailyEntry[];
}

export type GameAction =
  | {
      type: 'START_GAME';
      players: Player[];
      settings?: Partial<GameSettings>;
      initialTier?: CardTier;
      customCards?: Card[];
    }
  | { type: 'COMPLETE_RITUAL' }
  | { type: 'SELECT_TIER'; tier: CardTier }
  | { type: 'DRAW_CARD'; seed?: number }
  | { type: 'FLIP_CARD'; now?: number }
  | { type: 'SWAP_CARD'; seed?: number; now?: number }
  | { type: 'DELEGATE_CARD'; targetPlayerId: string }
  | { type: 'TOGGLE_GROUP_ANSWER' }
  | { type: 'TOGGLE_FOLLOW_UPS' }
  | { type: 'ADD_RESONANCE' }
  | { type: 'TOGGLE_SAVE_CARD'; cardId?: string }
  | {
      type: 'SUBMIT_REPLY';
      playerId: string;
      text: string;
      photos?: string[];
      now?: number;
    }
  | { type: 'MARK_ROUND_READ'; playerId: string }
  | { type: 'NEXT_TURN' }
  | { type: 'FORCE_NEXT_TURN' }
  | { type: 'DISMISS_TIER_PROMPT'; tier: CardTier }
  | { type: 'ACCEPT_TIER_UP'; nextTier: CardTier }
  | { type: 'ADD_CUSTOM_CARD'; card: Omit<Card, 'id' | 'number' | 'isCustom'> }
  | { type: 'UPDATE_SETTINGS'; settings: Partial<GameSettings> }
  | { type: 'RESET_TIER_DECK'; tier: CardTier }
  | { type: 'FINISH_SESSION' }
  | { type: 'RETURN_TO_LOBBY' }
  | { type: 'SYNC_PLAYERS'; players: Player[] }
  | { type: 'REPLACE_STATE'; state: GameState };

export const PLAYER_COLORS = [
  '#7FB3A8',
  '#D8B46C',
  '#C88A78',
  '#9B8EC4',
  '#7AA7C7',
  '#C79A6B',
  '#A5B886',
  '#C98CA7',
] as const;

export const TIER_ORDER: CardTier[] = [
  'warmup',
  'star1',
  'star2',
  'star3',
  'closing',
];
