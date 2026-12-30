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
  | { type: 'UPSERT_ENTRY'; entry: DailyEntry }
  | { type: 'DELETE_ENTRY'; entryId: string }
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
 * - Works across 100% of mobile 4G/5G CGNAT networks, iOS Safari, Android Chrome,
 *   and LINE/IG in-app browsers (pure TLS WebSocket, zero WebRTC UDP/NAT failures).
 * - Each photo entry lives on its own retained encrypted sub-topic so concurrent
 *   uploads never overwrite each other and late joiners or camera-returning phones
 *   instantly receive the full room history.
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
        `beyond-words-daily-v2-${this.roomCode}`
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

          // Request current topic + existing photos from any online peer in the room
          this.requestSyncFromPeers();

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

    // Deleted entry retained tombstone (empty payload)
    if (sub.startsWith('e/') && payload === '') {
      const entryId = sub.slice(2);
      if (entryId) {
        this.callbacks.onEvent({ type: 'DELETE_ENTRY', entryId });
      }
      return;
    }

    if (!payload) return;

    const decrypted = await decryptJsonPayload(this.cryptoCtx, payload);
    if (!decrypted || typeof decrypted !== 'object') return;
    const envelope = decrypted as Record<string, unknown>;

    // Ignore our own echoed publishes from the broker
    if (envelope.__senderId === this.clientId) {
      return;
    }

    if (sub === 'meta') {
      const meta = (envelope.data ?? envelope) as DailyTopicMetaPayload;
      this.callbacks.onEvent({ type: 'META', meta });
    } else if (sub.startsWith('e/')) {
      const entry = (envelope.data ?? envelope) as DailyEntry;
      this.callbacks.onEvent({ type: 'UPSERT_ENTRY', entry });
    } else if (sub === 'del') {
      const id = envelope.entryId;
      if (typeof id === 'string' && id) {
        this.callbacks.onEvent({ type: 'DELETE_ENTRY', entryId: id });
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

  requestSyncFromPeers(): void {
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
      this.publishEntry(entry);
    }
  }

  publishEntry(entry: DailyEntry): void {
    this.postLocalBroadcast({ type: 'UPSERT_ENTRY', entry });
    this.runWhenReady(() => {
      if (!this.cryptoCtx || !this.client) return;
      const ctx = this.cryptoCtx;
      const safeId = entry.id.replace(/[^a-zA-Z0-9_-]/g, '');
      if (!safeId) return;
      void encryptJsonPayload(ctx, {
        __senderId: this.clientId,
        data: entry,
      }).then((encrypted) => {
        if (!this.destroyed) {
          this.client?.publish(
            `${ctx.topicNamespace}/e/${safeId}`,
            encrypted,
            true
          );
        }
      });
    });
  }

  publishDeleteEntry(entryId: string): void {
    this.postLocalBroadcast({ type: 'DELETE_ENTRY', entryId });
    this.runWhenReady(() => {
      if (!this.cryptoCtx || !this.client) return;
      const ctx = this.cryptoCtx;
      const safeId = entryId.replace(/[^a-zA-Z0-9_-]/g, '');
      if (!safeId) return;
      // Clear retained entry on broker so future joiners never receive it
      this.client.publish(`${ctx.topicNamespace}/e/${safeId}`, '', true);
      // Broadcast delete event to currently connected phones
      void encryptJsonPayload(ctx, {
        __senderId: this.clientId,
        entryId,
      }).then((encrypted) => {
        if (!this.destroyed) {
          this.client?.publish(`${ctx.topicNamespace}/del`, encrypted, false);
        }
      });
    });
  }

  resyncNow(): void {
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
      this.requestSyncFromPeers();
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
