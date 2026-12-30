import { DailyEntry, DailyTopicKind, DailyTopicRecord } from '../types/game';
import {
  decryptJsonPayload,
  deriveRoomCrypto,
  encryptJsonPayload,
  RoomCryptoContext,
} from './crypto';
import { MqttWsClient } from './mqttWsClient';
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

export type DailyRoomEvent =
  | { type: 'META'; meta: DailyTopicMetaPayload }
  | { type: 'UPSERT_ENTRY'; topicId: string; entry: DailyEntry }
  | { type: 'DELETE_ENTRY'; topicId: string; entryId: string }
  | { type: 'SYNC_REQ'; requesterId: string };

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
 * Daily Photo & Daily Life rooms.
 *
 * Entries are strictly scoped under `${ns}/t/${topicId}/e/${entryId}` so
 * switching or rerolling prompts always keeps photos & comments attached to
 * their own topic.
 */
export class DailyRoomTransport {
  readonly roomCode: string;
  readonly clientId: string;

  private readonly callbacks: DailyRoomCallbacks;
  private cryptoCtx: RoomCryptoContext | null = null;
  private client: MqttWsClient | null = null;
  private broadcastChannel: BroadcastChannel | null = null;
  private onlinePeers = new Set<string>();
  private destroyed = false;
  private pendingActions: Array<() => void> = [];
  private lastSyncReqAt = 0;

  constructor(
    roomCode: string,
    clientId: string,
    callbacks: DailyRoomCallbacks
  ) {
    this.roomCode = normalizeRoomCode(roomCode);
    this.clientId = clientId;
    this.callbacks = callbacks;
    this.onlinePeers.add(clientId);

    this.initBroadcastChannel();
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

  private initBroadcastChannel(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      this.broadcastChannel = new BroadcastChannel(
        `beyond-words-daily-v3-${this.roomCode}`
      );
      this.broadcastChannel.onmessage = (
        event: MessageEvent<{ senderId: string; payload: DailyRoomEvent }>
      ) => {
        if (this.destroyed) return;
        const data = event.data;
        if (!data || data.senderId === this.clientId) return;
        this.callbacks.onEvent(data.payload);
      };
    } catch {
      this.broadcastChannel = null;
    }
  }

  private async initEncryptedRelay(): Promise<void> {
    this.callbacks.onStatusChange('connecting', '正在建立加密同步連線…');

    try {
      const ctx = await deriveRoomCrypto(this.roomCode);
      if (this.destroyed) return;
      this.cryptoCtx = ctx;

      const ns = ctx.topicNamespace;
      const presenceTopic = `${ns}/p/${this.clientId}`;

      this.client = new MqttWsClient({
        brokerUrls: MQTT_WSS_BROKERS,
        clientId: `bw_${this.clientId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 18)}`,
        will: {
          topic: presenceTopic,
          payload: '',
          retain: true,
        },
        onConnected: () => {
          if (this.destroyed) return;
          this.callbacks.onStatusChange(
            'connected',
            '已加密連線，所有手機即時同步照片與留言'
          );
          this.client?.subscribe(`${ns}/#`);
          this.client?.publish(presenceTopic, '1', true);

          this.requestSyncFromPeers(true);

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
    const ns = this.cryptoCtx.topicNamespace;
    if (!topic.startsWith(`${ns}/`)) return;

    const sub = topic.slice(ns.length + 1);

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

    const decrypted = await decryptJsonPayload(this.cryptoCtx, payload);
    if (!decrypted || typeof decrypted !== 'object') return;
    const envelope = decrypted as Record<string, unknown>;

    // Ignore our own echoed publishes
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
      this.requestSyncFromPeers(force);
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.unbindLifecycleListeners();

    if (this.cryptoCtx && this.client?.isConnected) {
      this.client.publish(
        `${this.cryptoCtx.topicNamespace}/p/${this.clientId}`,
        '',
        true
      );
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
  }
}
