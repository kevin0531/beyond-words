import { CardTier, DailyEntry, DailyTopicRecord, GameAction, TIER_ORDER } from '../types/game';

// Strictly allow compressed raster data URLs only (blocks external tracking URLs, SVG/XSS, javascript:)
const SAFE_IMAGE_DATA_URL_RE =
  /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+$/;

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const MAX_IMAGE_DATA_URL_CHARS = 700_000; // ~500 KB decoded
const MAX_PHOTOS_PER_ITEM = 3;
const MAX_DAILY_ENTRIES = 200;

export function sanitizeText(input: unknown, maxLength: number): string {
  if (typeof input !== 'string') return '';
  // Strip ASCII control chars except newline and tab
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
}

export function sanitizeColor(input: unknown, fallback = '#7FB3A8'): string {
  if (typeof input === 'string' && HEX_COLOR_RE.test(input)) {
    return input;
  }
  return fallback;
}

export function isSafeImageDataUrl(input: unknown): input is string {
  if (typeof input !== 'string') return false;
  if (input.length === 0 || input.length > MAX_IMAGE_DATA_URL_CHARS) return false;
  return SAFE_IMAGE_DATA_URL_RE.test(input);
}

export function sanitizePhotoList(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const clean: string[] = [];
  for (const item of input) {
    if (clean.length >= MAX_PHOTOS_PER_ITEM) break;
    if (isSafeImageDataUrl(item)) {
      clean.push(item);
    }
  }
  return clean;
}

export function isValidCardTier(input: unknown): input is CardTier {
  return typeof input === 'string' && TIER_ORDER.includes(input as CardTier);
}

/**
 * Validates and sanitizes an untrusted GameAction arriving over WebRTC from a guest peer.
 */
export function sanitizeGuestAction(
  action: unknown,
  senderClientId: string
): GameAction | null {
  if (!action || typeof action !== 'object' || !('type' in action)) return null;
  const raw = action as Record<string, unknown>;

  switch (raw.type) {
    case 'SUBMIT_REPLY': {
      if (raw.playerId !== senderClientId) return null;
      const text = sanitizeText(raw.text, 400);
      const photos = sanitizePhotoList(raw.photos);
      if (!text && photos.length === 0) return null;
      return {
        type: 'SUBMIT_REPLY',
        playerId: senderClientId,
        text,
        photos,
      };
    }

    case 'MARK_ROUND_READ': {
      if (raw.playerId !== senderClientId) return null;
      return { type: 'MARK_ROUND_READ', playerId: senderClientId };
    }

    case 'ADD_CUSTOM_CARD': {
      const card = raw.card as Record<string, unknown> | undefined;
      if (!card || !isValidCardTier(card.tier)) return null;
      const prompt = sanitizeText(card.prompt, 140);
      if (!prompt) return null;
      const followUpsRaw = Array.isArray(card.followUps) ? card.followUps : [];
      const f1 =
        sanitizeText(followUpsRaw[0], 80) ||
        '這個想法是從什麼時候開始的呢？';
      const f2 =
        sanitizeText(followUpsRaw[1], 80) ||
        '說出來之後，現在心裡有什麼感覺？';
      return {
        type: 'ADD_CUSTOM_CARD',
        card: {
          tier: card.tier,
          prompt,
          followUps: [f1, f2],
          audioRelated: Boolean(card.audioRelated),
        },
      };
    }

    case 'SELECT_TIER':
      return isValidCardTier(raw.tier)
        ? { type: 'SELECT_TIER', tier: raw.tier }
        : null;

    case 'DELEGATE_CARD':
      return typeof raw.targetPlayerId === 'string' &&
        raw.targetPlayerId.length <= 64
        ? { type: 'DELEGATE_CARD', targetPlayerId: raw.targetPlayerId }
        : null;

    case 'ACCEPT_TIER_UP':
      return isValidCardTier(raw.nextTier)
        ? { type: 'ACCEPT_TIER_UP', nextTier: raw.nextTier }
        : null;

    case 'DISMISS_TIER_PROMPT':
      return isValidCardTier(raw.tier)
        ? { type: 'DISMISS_TIER_PROMPT', tier: raw.tier }
        : null;

    case 'DRAW_CARD':
    case 'FLIP_CARD':
    case 'SWAP_CARD':
    case 'TOGGLE_GROUP_ANSWER':
    case 'TOGGLE_FOLLOW_UPS':
    case 'ADD_RESONANCE':
    case 'TOGGLE_SAVE_CARD':
    case 'NEXT_TURN':
      return { type: raw.type } as GameAction;

    default:
      // Reject host-only or unknown actions from guests (e.g. REPLACE_STATE, FORCE_NEXT_TURN, UPDATE_SETTINGS)
      return null;
  }
}

/**
 * Validates and sanitizes an imported DailyTopicRecord JSON object to prevent
 * malformed data crashes, tracking-pixel URLs, or oversized payloads.
 */
export function sanitizeImportedDailyTopic(
  raw: unknown
): DailyTopicRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const prompt = sanitizeText(obj.prompt, 160);
  if (!prompt || !Array.isArray(obj.entries)) return null;

  const dateKeyRaw = sanitizeText(obj.dateKey, 16);
  const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(dateKeyRaw)
    ? dateKeyRaw
    : new Date().toISOString().slice(0, 10);

  const kind = obj.kind === 'photo' ? 'photo' : 'life';
  const now = Date.now();
  const createdAt =
    typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
      ? obj.createdAt
      : now;
  const expiresAt =
    typeof obj.expiresAt === 'number' && Number.isFinite(obj.expiresAt)
      ? obj.expiresAt
      : now;

  const entries: DailyEntry[] = [];
  for (const item of obj.entries.slice(0, MAX_DAILY_ENTRIES)) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Record<string, unknown>;
    const text = sanitizeText(e.text, 500);
    const photos = sanitizePhotoList(e.photos);
    if (!text && photos.length === 0) continue;

    entries.push({
      id:
        sanitizeText(e.id, 64) ||
        `entry-${now.toString(36)}-${entries.length}`,
      authorName: sanitizeText(e.authorName, 20) || '旅人',
      authorColor: sanitizeColor(e.authorColor),
      text,
      photos,
      createdAt:
        typeof e.createdAt === 'number' && Number.isFinite(e.createdAt)
          ? e.createdAt
          : now,
    });
  }

  return {
    id: sanitizeText(obj.id, 80) || `${kind}-${dateKey}-${now.toString(36)}`,
    kind,
    dateKey,
    promptId: sanitizeText(obj.promptId, 64) || `imported-${now.toString(36)}`,
    prompt,
    category: sanitizeText(obj.category, 20) || '匯入主題',
    createdAt,
    expiresAt,
    entries,
  };
}

/**
 * Validates and sanitizes a single DailyEntry arriving over WebRTC from a peer.
 */
export function sanitizeDailyEntry(raw: unknown): DailyEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const text = sanitizeText(obj.text, 500);
  const photos = sanitizePhotoList(obj.photos);
  if (!text && photos.length === 0) return null;

  const now = Date.now();
  return {
    id:
      sanitizeText(obj.id, 64) ||
      `entry-${now.toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    authorName: sanitizeText(obj.authorName, 20) || '旅人',
    authorColor: sanitizeColor(obj.authorColor),
    text,
    photos,
    createdAt:
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
        ? obj.createdAt
        : now,
  };
}

/**
 * Merges two DailyEntry arrays deduplicated by id and ordered chronologically.
 */
export function mergeDailyEntries(
  base: DailyEntry[],
  incoming: DailyEntry[]
): DailyEntry[] {
  const byId = new Map<string, DailyEntry>();
  for (const e of base) {
    byId.set(e.id, e);
  }
  for (const e of incoming) {
    if (!byId.has(e.id)) {
      byId.set(e.id, e);
    }
  }
  return Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt);
}
