import { Card, GameSettings, GameState } from '../types/game';

const SESSION_STORAGE_KEY = 'beyond-words:session:v1';
const CUSTOM_CARDS_KEY = 'beyond-words:custom-cards:v1';
const SETTINGS_STORAGE_KEY = 'beyond-words:settings:v1';

export function saveUserSettings(settings: Partial<GameSettings>): void {
  try {
    const existing = loadUserSettings();
    localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ ...existing, ...settings })
    );
  } catch {
    // Ignore
  }
}

export function loadUserSettings(): Partial<GameSettings> {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Partial<GameSettings>)
      : {};
  } catch {
    return {};
  }
}

export function saveLocalSession(state: GameState): void {
  try {
    if (state.phase === 'lobby' || state.players.length === 0) return;
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota or private-mode errors
  }
}

export function loadLocalSession(): GameState | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GameState;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !Array.isArray(parsed.players) ||
      parsed.players.length === 0
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearLocalSession(): void {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function saveCustomCards(cards: Card[]): void {
  try {
    localStorage.setItem(CUSTOM_CARDS_KEY, JSON.stringify(cards));
  } catch {
    // Ignore
  }
}

export function loadCustomCards(): Card[] {
  try {
    const raw = localStorage.getItem(CUSTOM_CARDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Card[]) : [];
  } catch {
    return [];
  }
}
