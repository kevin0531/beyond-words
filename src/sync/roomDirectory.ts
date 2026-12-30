import { DailyTopicKind } from '../types/game';
import { sanitizeText } from '../utils/sanitize';
import { MqttWsClient } from './mqttWsClient';
import { normalizeRoomCode } from './transport';

export interface ListedDailyRoom {
  roomCode: string;
  hostName: string;
  kind: DailyTopicKind;
  category: string;
  hasPassword: boolean;
  passCheck?: string;
  peerCount: number;
  updatedAt: number;
}

const DIRECTORY_PREFIX = 'bw2/lobby/daily/v1';
const DIRECTORY_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];
const ROOM_STALE_MS = 50_000;

export function sanitizeListedRoom(raw: unknown): ListedDailyRoom | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const roomCode = normalizeRoomCode(
    typeof obj.roomCode === 'string' ? obj.roomCode : ''
  );
  if (roomCode.length < 4) return null;

  const hasPassword = Boolean(obj.hasPassword);
  const passCheck =
    hasPassword && typeof obj.passCheck === 'string'
      ? obj.passCheck.replace(/[^a-f0-9]/gi, '').slice(0, 24)
      : undefined;

  return {
    roomCode,
    hostName: sanitizeText(obj.hostName, 16) || '房主',
    kind: obj.kind === 'life' ? 'life' : 'photo',
    category: sanitizeText(obj.category, 16) || '每日主題',
    hasPassword,
    passCheck,
    peerCount:
      typeof obj.peerCount === 'number' &&
      Number.isFinite(obj.peerCount) &&
      obj.peerCount >= 1
        ? Math.min(99, Math.floor(obj.peerCount))
        : 1,
    updatedAt:
      typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
        ? obj.updatedAt
        : Date.now(),
  };
}

/**
 * Live room directory listener (subscribes to public room announcements and
 * broadcasts a lightweight discovery ping so active rooms appear within ~1s).
 */
export class DailyRoomDirectoryClient {
  private client: MqttWsClient | null = null;
  private broadcastChannel: BroadcastChannel | null = null;
  private rooms = new Map<string, ListedDailyRoom>();
  private pruneTimer: ReturnType<typeof setInterval> | null = null;
  private destroyed = false;
  private readonly onRoomsChange: (rooms: ListedDailyRoom[]) => void;

  constructor(onRoomsChange: (rooms: ListedDailyRoom[]) => void) {
    this.onRoomsChange = onRoomsChange;
    this.initBroadcast();
    this.initMqtt();
    this.pruneTimer = setInterval(() => this.pruneStale(), 10_000);
  }

  private emit(): void {
    const now = Date.now();
    const list = Array.from(this.rooms.values())
      .filter((r) => now - r.updatedAt <= ROOM_STALE_MS)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    this.onRoomsChange(list);
  }

  private pruneStale(): void {
    const now = Date.now();
    let changed = false;
    for (const [code, room] of this.rooms.entries()) {
      if (now - room.updatedAt > ROOM_STALE_MS) {
        this.rooms.delete(code);
        changed = true;
      }
    }
    if (changed) this.emit();
  }

  private handleIncomingRoom(raw: unknown): void {
    const clean = sanitizeListedRoom(raw);
    if (!clean) return;
    this.rooms.set(clean.roomCode, { ...clean, updatedAt: Date.now() });
    this.emit();
  }

  private handleClosedRoom(roomCode: string): void {
    const cleanCode = normalizeRoomCode(roomCode);
    if (this.rooms.delete(cleanCode)) {
      this.emit();
    }
  }

  private initBroadcast(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      this.broadcastChannel = new BroadcastChannel('beyond-words-daily-lobby-v1');
      this.broadcastChannel.onmessage = (
        event: MessageEvent<{
          type: 'ANNOUNCE' | 'CLOSED' | 'PING';
          room?: ListedDailyRoom;
          roomCode?: string;
        }>
      ) => {
        if (this.destroyed || !event.data) return;
        if (event.data.type === 'ANNOUNCE' && event.data.room) {
          this.handleIncomingRoom(event.data.room);
        } else if (event.data.type === 'CLOSED' && event.data.roomCode) {
          this.handleClosedRoom(event.data.roomCode);
        }
      };
    } catch {
      this.broadcastChannel = null;
    }
  }

  private initMqtt(): void {
    const clientId = `bwl_${Date.now().toString(36)}${Math.random()
      .toString(36)
      .slice(2, 6)}`;

    this.client = new MqttWsClient({
      brokerUrls: DIRECTORY_BROKERS,
      clientId,
      onConnected: () => {
        if (this.destroyed) return;
        this.client?.subscribe(`${DIRECTORY_PREFIX}/r/#`);
        this.client?.subscribe(`${DIRECTORY_PREFIX}/closed`);
        this.refresh();
      },
      onDisconnected: () => {
        // Silent reconnect handled by MqttWsClient
      },
      onMessage: (topic, payload) => {
        if (this.destroyed) return;
        if (topic.startsWith(`${DIRECTORY_PREFIX}/r/`)) {
          const code = topic.slice(`${DIRECTORY_PREFIX}/r/`.length);
          if (!payload) {
            this.handleClosedRoom(code);
            return;
          }
          try {
            this.handleIncomingRoom(JSON.parse(payload));
          } catch {
            // Ignore malformed listing
          }
        } else if (topic === `${DIRECTORY_PREFIX}/closed` && payload) {
          try {
            const parsed = JSON.parse(payload) as { roomCode?: string };
            if (parsed.roomCode) this.handleClosedRoom(parsed.roomCode);
          } catch {
            // Ignore
          }
        }
      },
    });
  }

  refresh(): void {
    if (this.destroyed) return;
    this.broadcastChannel?.postMessage({ type: 'PING' });
    this.client?.publish(`${DIRECTORY_PREFIX}/ping`, String(Date.now()), false);
  }

  destroy(): void {
    this.destroyed = true;
    if (this.pruneTimer !== null) {
      clearInterval(this.pruneTimer);
      this.pruneTimer = null;
    }
    this.client?.destroy();
    this.client = null;
    try {
      this.broadcastChannel?.close();
    } catch {
      // Ignore
    }
    this.broadcastChannel = null;
  }
}

export const DAILY_DIRECTORY_PREFIX = DIRECTORY_PREFIX;
