import { DailyEntry, DailyTopicKind, DailyTopicRecord } from '../types/game';
import {
  decryptJsonPayload,
  deriveRoomCrypto,
  encryptJsonPayload,
  RoomCryptoContext,
} from './crypto';
import { MqttWsClient } from './mqttWsClient';
import { DAILY_DIRECTORY_PREFIX, ListedDailyRoom } from './roomDirectory';
import { normalizeRoomCode, SyncStatus } from './transport';

export interface DailyTopicMetaPayload {
  id: string;
  kind: DailyTopicKind;
  dateKey: string;
  promptId: string;
  prompt: string;
  category: string;
  createdAt: number;
  expiresAt: number;
}

export interface RoomLockInfo {
  hasPassword: boolean;
  passCheck: string;
  hostName?: string;
}

export type DailyRoomEvent =
  | { type: 'META'; meta: DailyTopicMetaPayload }
  | { type: 'UPSERT_ENTRY'; topicId: string; entry: DailyEntry }
  | { type: 'DELETE_ENTRY'; topicId: string; entryId: string }
  | { type: 'SYNC_REQ'; requesterId: string }
  | { type: 'PASSWORD_REQUIRED'; lock: RoomLockInfo };

export interface DailyRoomAnnouncement {
  isPublic: boolean;
  hostName: string;
  kind: DailyTopicKind;
  category: string;
  hasPassword: boolean;
}

export interface DailyRoomCallbacks {
  onStatusChange: (status: SyncStatus, detail?: string) => void;
  onEvent: (event: DailyRoomEvent) => void;
  onPeerCountChange: (count: number) => void;
}

const MQTT_WSS_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];

function sanitizePathSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
}

export function extractTopicMeta(
  topic: DailyTopicRecord
): DailyTopicMetaPayload {
  return {
    id: topic.id,
    kind: topic.kind ?? 'photo',
    dateKey: topic.dateKey,
    promptId: topic.promptId,
    prompt: topic.prompt,
    category: topic.category,
    createdAt: topic.createdAt,
    expiresAt: topic.expiresAt,
  };
}

/**
 * End-to-End Encrypted (AES-256-GCM) MQTT-over-WSS sync transport for
 * Daily Photo & Daily Life rooms, with optional room password protection
 * and automatic live room directory publishing.
 */
export class DailyRoomTransport {
  readonly roomCode: string;
  readonly clientId: string;
  readonly role: 'host' | 'guest';

  private readonly password: string;
  private readonly callbacks: DailyRoomCallbacks;
  private announcement: DailyRoomAnnouncement | null;
  private cryptoCtx: RoomCryptoContext | null = null;
  private client: MqttWsClient | null = null;
  private broadcastChannel: BroadcastChannel | null = null;
  private lobbyBroadcastChannel: BroadcastChannel | null = null;
  private onlinePeers = new Set<string>();
  private destroyed = false;
  private pendingActions: Array<() => void> = [];
  private lastSyncReqAt = 0;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    role: 'host' | 'guest',
    roomCode: string,
    clientId: string,
    password: string,
    announcement: DailyRoomAnnouncement | null,
    callbacks: DailyRoomCallbacks
  ) {
    this.role = role;
    this.roomCode = normalizeRoomCode(roomCode);
    this.clientId = clientId;
    this.password = password.trim();
    this.announcement = announcement;
    this.callbacks = callbacks;
    this.onlinePeers.add(clientId);

    this.initBroadcastChannels();
    this.bindLifecycleListeners();
    void this.initEncryptedRelay();
  }

  private handleVisibilityOrOnline = (): void => {
    if (this.destroyed) return;
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'hidden'
    ) {
      return;
    }
    this.resyncNow();
  };

  private bindLifecycleListeners(): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    document.addEventListener(
      'visibilitychange',
      this.handleVisibilityOrOnline
    );
    window.addEventListener('online', this.handleVisibilityOrOnline);
  }

  private unbindLifecycleListeners(): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    document.removeEventListener(
      'visibilitychange',
      this.handleVisibilityOrOnline
    );
    window.removeEventListener('online', this.handleVisibilityOrOnline);
  }

  private initBroadcastChannels(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      this.broadcastChannel = new BroadcastChannel(
        `beyond-words-daily-v3-${this.roomCode}`
      );
      this.broadcastChannel.onmessage = (
        event: MessageEvent<{
          senderId: string;
          passCheck?: string;
          payload: DailyRoomEvent;
        }>
      ) => {
        if (this.destroyed) return;
        const data = event.data;
        if (!data || data.senderId === this.clientId) return;
        if (
          data.payload.type !== 'PASSWORD_REQUIRED' &&
          data.payload.type !== 'SYNC_REQ' &&
          data.passCheck &&
          this.cryptoCtx &&
          data.passCheck !== this.cryptoCtx.passCheck
        ) {
          return;
        }
        this.callbacks.onEvent(data.payload);
      };
    } catch {
      this.broadcastChannel = null;
    }

    if (this.role === 'host') {
      try {
        this.lobbyBroadcastChannel = new BroadcastChannel(
          'beyond-words-daily-lobby-v1'
        );
        this.lobbyBroadcastChannel.onmessage = (
          event: MessageEvent<{ type?: string }>
        ) => {
          if (this.destroyed) return;
          if (event.data?.type === 'PING') {
            this.publishDirectoryListing();
          }
        };
      } catch {
        this.lobbyBroadcastChannel = null;
      }
    }
  }

  private buildListingPayload(): ListedDailyRoom | null {
    if (
      this.role !== 'host' ||
      !this.announcement ||
      !this.announcement.isPublic ||
      !this.cryptoCtx
    ) {
      return null;
    }
    return {
      roomCode: this.roomCode,
      hostName: this.announcement.hostName,
      kind: this.announcement.kind,
      category: this.announcement.category,
      hasPassword: this.announcement.hasPassword,
      passCheck: this.announcement.hasPassword
        ? this.cryptoCtx.passCheck
        : undefined,
      peerCount: this.onlinePeers.size,
      updatedAt: Date.now(),
    };
  }

  private publishDirectoryListing(): void {
    const listing = this.buildListingPayload();
    if (!listing) return;

    try {
      this.lobbyBroadcastChannel?.postMessage({
        type: 'ANNOUNCE',
        room: listing,
      });
    } catch {
      // Ignore
    }

    if (this.client?.isConnected) {
      this.client.publish(
        `${DAILY_DIRECTORY_PREFIX}/r/${this.roomCode}`,
        JSON.stringify(listing),
        true
      );
    }
  }

  private publishLockBanner(): void {
    if (this.role !== 'host' || !this.cryptoCtx || !this.client?.isConnected) {
      return;
    }
    const lock: RoomLockInfo = {
      hasPassword: Boolean(this.password),
      passCheck: this.cryptoCtx.passCheck,
      hostName: this.announcement?.hostName,
    };
    this.client.publish(
      `${this.cryptoCtx.topicNamespace}/lock`,
      JSON.stringify(lock),
      true
    );
  }

  updateAnnouncementCategory(category: string): void {
    if (!this.announcement) return;
    this.announcement = { ...this.announcement, category };
    this.publishDirectoryListing();
  }

  private async initEncryptedRelay(): Promise<void> {
    this.callbacks.onStatusChange('connecting', '正在建立加密同步連線…');

    try {
      const ctx = await deriveRoomCrypto(this.roomCode, this.password);
      if (this.destroyed) return;
      this.cryptoCtx = ctx;

      const ns = ctx.topicNamespace;
      const presenceTopic = `${ns}/p/${this.clientId}`;
      const willTopic =
        this.role === 'host' && this.announcement?.isPublic
          ? `${DAILY_DIRECTORY_PREFIX}/r/${this.roomCode}`
          : presenceTopic;

      this.client = new MqttWsClient({
        brokerUrls: MQTT_WSS_BROKERS,
        clientId: `bw_${this.clientId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 18)}`,
        will: {
          topic: willTopic,
          payload: '',
          retain: true,
        },
        onConnected: () => {
          if (this.destroyed) return;
          this.callbacks.onStatusChange(
            'connected',
            this.password
              ? '已加密連線（密碼保護中）'
              : '已加密連線，所有手機即時同步照片與留言'
          );
          this.client?.subscribe(`${ns}/#`);
          this.client?.publish(presenceTopic, '1', true);

          if (this.role === 'host') {
            this.publishLockBanner();
            if (this.announcement?.isPublic) {
              this.client?.subscribe(`${DAILY_DIRECTORY_PREFIX}/ping`);
              this.publishDirectoryListing();
              if (this.heartbeatTimer !== null) {
                clearInterval(this.heartbeatTimer);
              }
              this.heartbeatTimer = setInterval(() => {
                if (!this.destroyed) {
                  this.publishDirectoryListing();
                }
              }, 16_000);
            }
          } else {
            this.requestSyncFromPeers(true);
          }

          const queued = [...this.pendingActions];
          this.pendingActions = [];
          for (const fn of queued) fn();
        },
        onDisconnected: (reason) => {
          if (this.destroyed) return;
          this.callbacks.onStatusChange('reconnecting', reason);
        },
        onMessage: (topic, payload) => {
          if (this.destroyed || !this.cryptoCtx) return;
          void this.handleMqttMessage(topic, payload);
        },
      });
    } catch {
      if (!this.destroyed) {
        this.callbacks.onStatusChange('error', '瀏覽器不支援加密同步連線');
      }
    }
  }

  private async handleMqttMessage(
    topic: string,
    payload: string
  ): Promise<void> {
    if (!this.cryptoCtx) return;

    // Lobby discovery ping -> host re-announces immediately
    if (topic === `${DAILY_DIRECTORY_PREFIX}/ping` && this.role === 'host') {
      this.publishDirectoryListing();
      return;
    }

    const ns = this.cryptoCtx.topicNamespace;
    if (!topic.startsWith(`${ns}/`)) return;

    const sub = topic.slice(ns.length + 1);

    // Room lock info (plaintext metadata only — contains verifier hash, never password)
    if (sub === 'lock' && payload) {
      if (this.role === 'guest') {
        try {
          const lock = JSON.parse(payload) as RoomLockInfo;
          if (lock.hasPassword && lock.passCheck !== this.cryptoCtx.passCheck) {
            this.callbacks.onEvent({ type: 'PASSWORD_REQUIRED', lock });
          }
        } catch {
          // Ignore
        }
      }
      return;
    }

    // Presence sub-topic
    if (sub.startsWith('p/')) {
      const peerId = sub.slice(2);
      if (payload === '') {
        this.onlinePeers.delete(peerId);
      } else {
        this.onlinePeers.add(peerId);
      }
      this.onlinePeers.add(this.clientId);
      this.callbacks.onPeerCountChange(this.onlinePeers.size);
      if (this.role === 'host') {
        this.publishDirectoryListing();
      }
      return;
    }

    // Topic-scoped retained tombstone: t/<topicId>/e/<entryId>
    if (sub.startsWith('t/') && payload === '') {
      const match = /^t\/([^/]+)\/e\/([^/]+)$/.exec(sub);
      if (match) {
        this.callbacks.onEvent({
          type: 'DELETE_ENTRY',
          topicId: match[1],
          entryId: match[2],
        });
      }
      return;
    }

    if (!payload) return;

    // Unencrypted lightweight sync ping so passwordless joiners still get lock banner from host
    if (sub === 'hello') {
      if (this.role === 'host' && payload !== this.clientId) {
        this.publishLockBanner();
        this.callbacks.onEvent({ type: 'SYNC_REQ', requesterId: payload });
      }
      return;
    }

    const decrypted = await decryptJsonPayload(this.cryptoCtx, payload);
    if (!decrypted || typeof decrypted !== 'object') {
      // Decryption failed -> likely wrong password for a locked room
      return;
    }
    const envelope = decrypted as Record<string, unknown>;

    if (envelope.__senderId === this.clientId) {
      return;
    }

    if (sub === 'meta') {
      const meta = (envelope.data ?? envelope) as DailyTopicMetaPayload;
      this.callbacks.onEvent({ type: 'META', meta });
    } else if (sub.startsWith('t/')) {
      const match = /^t\/([^/]+)\/e\/([^/]+)$/.exec(sub);
      if (match) {
        const topicId =
          typeof envelope.topicId === 'string' && envelope.topicId
            ? envelope.topicId
            : match[1];
        const entry = (envelope.data ?? envelope) as DailyEntry;
        this.callbacks.onEvent({ type: 'UPSERT_ENTRY', topicId, entry });
      }
    } else if (sub === 'del') {
      const entryId = envelope.entryId;
      const topicId =
        typeof envelope.topicId === 'string' ? envelope.topicId : '';
      if (typeof entryId === 'string' && entryId) {
        this.callbacks.onEvent({ type: 'DELETE_ENTRY', topicId, entryId });
      }
    } else if (sub === 'req') {
      const requesterId = envelope.requesterId;
      if (typeof requesterId === 'string' && requesterId !== this.clientId) {
        this.callbacks.onEvent({ type: 'SYNC_REQ', requesterId });
      }
    }
  }

  private runWhenReady(fn: () => void): void {
    if (this.cryptoCtx && this.client?.isConnected) {
      fn();
    } else {
      this.pendingActions.push(fn);
    }
  }

  private postLocalBroadcast(payload: DailyRoomEvent): void {
    if (!this.broadcastChannel) return;
    try {
      this.broadcastChannel.postMessage({
        senderId: this.clientId,
        passCheck: this.cryptoCtx?.passCheck,
        payload,
      });
    } catch {
      // Ignore
    }
  }

  requestSyncFromPeers(force = false): void {
    const now = Date.now();
    if (!force && now - this.lastSyncReqAt < 2500) {
      return;
    }
    this.lastSyncReqAt = now;

    this.postLocalBroadcast({ type: 'SYNC_REQ', requesterId: this.clientId });
    this.runWhenReady(() => {
      if (!this.cryptoCtx || !this.client) return;
      const ctx = this.cryptoCtx;
      // Send lightweight hello so Host replies with lock info even if guest lacks password yet
      this.client.publish(`${ctx.topicNamespace}/hello`, this.clientId, false);
      void encryptJsonPayload(ctx, {
        __senderId: this.clientId,
        requesterId: this.clientId,
      }).then((encrypted) => {
        if (!this.destroyed) {
          this.client?.publish(`${ctx.topicNamespace}/req`, encrypted, false);
        }
      });
    });
  }

  publishTopicMeta(topic: DailyTopicRecord): void {
    const meta = extractTopicMeta(topic);
    this.postLocalBroadcast({ type: 'META', meta });
    this.runWhenReady(() => {
      if (!this.cryptoCtx || !this.client) return;
      const ctx = this.cryptoCtx;
      void encryptJsonPayload(ctx, {
        __senderId: this.clientId,
        data: meta,
      }).then((encrypted) => {
        if (!this.destroyed) {
          this.client?.publish(`${ctx.topicNamespace}/meta`, encrypted, true);
        }
      });
    });
  }

  publishFullTopic(topic: DailyTopicRecord): void {
    this.publishTopicMeta(topic);
    for (const entry of topic.entries) {
      this.publishEntry(topic.id, entry);
    }
  }

  publishEntry(topicId: string, entry: DailyEntry): void {
    this.postLocalBroadcast({ type: 'UPSERT_ENTRY', topicId, entry });
    this.runWhenReady(() => {
      if (!this.cryptoCtx || !this.client) return;
      const ctx = this.cryptoCtx;
      const safeTopicId = sanitizePathSegment(topicId);
      const safeEntryId = sanitizePathSegment(entry.id);
      if (!safeTopicId || !safeEntryId) return;
      void encryptJsonPayload(ctx, {
        __senderId: this.clientId,
        topicId,
        data: entry,
      }).then((encrypted) => {
        if (!this.destroyed) {
          this.client?.publish(
            `${ctx.topicNamespace}/t/${safeTopicId}/e/${safeEntryId}`,
            encrypted,
            true
          );
        }
      });
    });
  }

  publishDeleteEntry(topicId: string, entryId: string): void {
    this.postLocalBroadcast({ type: 'DELETE_ENTRY', topicId, entryId });
    this.runWhenReady(() => {
      if (!this.cryptoCtx || !this.client) return;
      const ctx = this.cryptoCtx;
      const safeTopicId = sanitizePathSegment(topicId);
      const safeEntryId = sanitizePathSegment(entryId);
      if (!safeTopicId || !safeEntryId) return;
      this.client.publish(
        `${ctx.topicNamespace}/t/${safeTopicId}/e/${safeEntryId}`,
        '',
        true
      );
      void encryptJsonPayload(ctx, {
        __senderId: this.clientId,
        topicId,
        entryId,
      }).then((encrypted) => {
        if (!this.destroyed) {
          this.client?.publish(`${ctx.topicNamespace}/del`, encrypted, false);
        }
      });
    });
  }

  resyncNow(force = true): void {
    if (this.destroyed) return;
    if (!this.client) {
      void this.initEncryptedRelay();
      return;
    }
    if (!this.client.isConnected) {
      this.client.reconnectNow();
    } else if (this.cryptoCtx) {
      this.client.subscribe(`${this.cryptoCtx.topicNamespace}/#`);
      this.client.publish(
        `${this.cryptoCtx.topicNamespace}/p/${this.clientId}`,
        '1',
        true
      );
      if (this.role === 'host') {
        this.publishLockBanner();
        this.publishDirectoryListing();
      } else {
        this.requestSyncFromPeers(force);
      }
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.unbindLifecycleListeners();

    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    if (this.cryptoCtx && this.client?.isConnected) {
      this.client.publish(
        `${this.cryptoCtx.topicNamespace}/p/${this.clientId}`,
        '',
        true
      );
      if (this.role === 'host' && this.announcement?.isPublic) {
        this.client.publish(
          `${DAILY_DIRECTORY_PREFIX}/r/${this.roomCode}`,
          '',
          true
        );
        this.client.publish(
          `${DAILY_DIRECTORY_PREFIX}/closed`,
          JSON.stringify({ roomCode: this.roomCode }),
          false
        );
      }
    }

    if (this.role === 'host') {
      try {
        this.lobbyBroadcastChannel?.postMessage({
          type: 'CLOSED',
          roomCode: this.roomCode,
        });
      } catch {
        // Ignore
      }
    }

    this.client?.destroy();
    this.client = null;
    this.cryptoCtx = null;

    try {
      this.broadcastChannel?.close();
    } catch {
      // Ignore
    }
    this.broadcastChannel = null;

    try {
      this.lobbyBroadcastChannel?.close();
    } catch {
      // Ignore
    }
    this.lobbyBroadcastChannel = null;
  }
}
