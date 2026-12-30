import Peer, { DataConnection } from 'peerjs';
import { DailyEntry, DailyTopicRecord } from '../types/game';
import { normalizeRoomCode, SyncStatus } from './transport';

export type DailySyncMessage =
  | {
      type: 'DAILY_HELLO';
      clientId: string;
    }
  | {
      type: 'DAILY_TOPIC_SYNC';
      topic: DailyTopicRecord;
      peerCount: number;
    }
  | {
      type: 'DAILY_ADD_ENTRY';
      entry: DailyEntry;
    }
  | {
      type: 'DAILY_DELETE_ENTRY';
      entryId: string;
    };

interface DailyBroadcastEnvelope {
  senderId: string;
  target: 'host' | 'all';
  message: DailySyncMessage;
}

export interface DailyRoomCallbacks {
  onStatusChange: (status: SyncStatus, detail?: string) => void;
  onMessage: (message: DailySyncMessage, fromPeerId: string) => void;
  onPeerCountChange: (count: number) => void;
}

const PEER_CONFIG = {
  debug: 0,
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ],
  },
};

export function dailyRoomCodeToPeerId(roomCode: string): string {
  return `bw-daily-v1-${normalizeRoomCode(roomCode)}`;
}

/**
 * Host-authoritative WebRTC P2P sync transport for Daily Photo & Daily Life
 * rooms, paired with same-origin BroadcastChannel for instant multi-tab sync.
 */
export class DailyRoomTransport {
  readonly roomCode: string;
  readonly localPeerId: string;

  private readonly role: 'host' | 'guest';
  private readonly callbacks: DailyRoomCallbacks;
  private peer: Peer | null = null;
  private hostConn: DataConnection | null = null;
  private guestConns = new Map<string, DataConnection>();
  private localTabPeers = new Set<string>();
  private broadcastChannel: BroadcastChannel | null = null;
  private destroyed = false;
  private latestTopic: DailyTopicRecord | null = null;
  private pendingGuestMessages: DailySyncMessage[] = [];
  private localChannelConnected = false;

  constructor(
    role: 'host' | 'guest',
    roomCode: string,
    clientId: string,
    callbacks: DailyRoomCallbacks
  ) {
    this.role = role;
    this.roomCode = normalizeRoomCode(roomCode);
    this.localPeerId =
      role === 'host' ? dailyRoomCodeToPeerId(this.roomCode) : clientId;
    this.callbacks = callbacks;

    this.initBroadcastChannel();
    this.initPeer();
  }

  getConnectedCount(): number {
    // Host itself + remote WebRTC peers + unique same-origin local tab peers
    const uniquePeers = new Set<string>([
      ...this.guestConns.keys(),
      ...this.localTabPeers,
    ]);
    return 1 + uniquePeers.size;
  }

  private notifyPeerCount(): void {
    if (this.role === 'host') {
      this.callbacks.onPeerCountChange(this.getConnectedCount());
    }
  }

  private initBroadcastChannel(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      this.broadcastChannel = new BroadcastChannel(
        `beyond-words-daily-room-${this.roomCode}`
      );
      this.broadcastChannel.onmessage = (
        event: MessageEvent<DailyBroadcastEnvelope>
      ) => {
        if (this.destroyed) return;
        const payload = event.data;
        if (!payload || payload.senderId === this.localPeerId) return;

        if (this.role === 'host' && payload.target === 'host') {
          this.localChannelConnected = true;
          this.localTabPeers.add(payload.senderId);
          this.notifyPeerCount();
          this.callbacks.onMessage(payload.message, payload.senderId);
        } else if (this.role === 'guest' && payload.target === 'all') {
          if (!this.localChannelConnected) {
            this.localChannelConnected = true;
            this.callbacks.onStatusChange('connected', '已即時同步連線');
          }
          this.callbacks.onMessage(payload.message, payload.senderId);
        }
      };
    } catch {
      this.broadcastChannel = null;
    }
  }

  private initPeer(): void {
    this.callbacks.onStatusChange(
      'connecting',
      this.role === 'host' ? '正在開啟同步房…' : '正在連線至同步房…'
    );

    try {
      this.peer =
        this.role === 'host'
          ? new Peer(this.localPeerId, PEER_CONFIG)
          : new Peer(PEER_CONFIG);
    } catch {
      if (this.role === 'host') {
        this.callbacks.onStatusChange('connected', '房間已開啟（本機分頁模式）');
      } else {
        this.callbacks.onStatusChange('error', '無法初始化同步連線');
      }
      return;
    }

    this.peer.on('open', () => {
      if (this.destroyed) return;
      if (this.role === 'host') {
        this.callbacks.onStatusChange('connected', '同步房已開啟，掃碼即可加入');
        this.notifyPeerCount();
      } else {
        this.connectToHost();
      }
    });

    if (this.role === 'host') {
      this.peer.on('connection', (conn) => {
        if (this.destroyed) {
          conn.close();
          return;
        }
        this.setupGuestConn(conn);
      });
    }

    this.peer.on('disconnected', () => {
      if (this.destroyed || this.localChannelConnected) return;
      this.callbacks.onStatusChange('reconnecting', '訊號不穩，嘗試重連中…');
      try {
        this.peer?.reconnect();
      } catch {
        // Ignore
      }
    });

    this.peer.on('error', (err) => {
      if (this.destroyed || this.localChannelConnected) return;
      const errType = (err as { type?: string })?.type;
      if (this.role === 'host' && this.broadcastChannel) {
        this.callbacks.onStatusChange(
          'connected',
          '跨裝置伺服器忙碌中（本機分頁仍可同步）'
        );
        return;
      }
      if (errType === 'peer-unavailable') {
        this.callbacks.onStatusChange(
          'error',
          '找不到此同步房，請確認房主手機仍開著此頁面且房號正確'
        );
      } else {
        this.callbacks.onStatusChange('error', '同步連線失敗，請稍後重試');
      }
    });
  }

  private setupGuestConn(conn: DataConnection): void {
    conn.on('open', () => {
      this.guestConns.set(conn.peer, conn);
      this.notifyPeerCount();
      if (this.latestTopic) {
        conn.send({
          type: 'DAILY_TOPIC_SYNC',
          topic: this.latestTopic,
          peerCount: this.getConnectedCount(),
        } satisfies DailySyncMessage);
      }
    });

    conn.on('data', (data) => {
      if (this.destroyed) return;
      if (data && typeof data === 'object' && 'type' in data) {
        this.callbacks.onMessage(data as DailySyncMessage, conn.peer);
      }
    });

    conn.on('close', () => {
      this.guestConns.delete(conn.peer);
      this.notifyPeerCount();
    });

    conn.on('error', () => {
      this.guestConns.delete(conn.peer);
      this.notifyPeerCount();
    });
  }

  private connectToHost(): void {
    if (!this.peer || this.destroyed) return;
    const hostPeerId = dailyRoomCodeToPeerId(this.roomCode);
    const conn = this.peer.connect(hostPeerId, { reliable: true });
    this.hostConn = conn;

    conn.on('open', () => {
      if (this.destroyed) return;
      this.callbacks.onStatusChange('connected', '已連線，照片與留言將即時同步');
      for (const msg of this.pendingGuestMessages) {
        conn.send(msg);
      }
      this.pendingGuestMessages = [];
    });

    conn.on('data', (data) => {
      if (this.destroyed) return;
      if (data && typeof data === 'object' && 'type' in data) {
        this.callbacks.onMessage(data as DailySyncMessage, hostPeerId);
      }
    });

    conn.on('close', () => {
      if (this.destroyed || this.localChannelConnected) return;
      this.callbacks.onStatusChange('disconnected', '已與房主斷開連線');
    });

    conn.on('error', () => {
      if (this.destroyed || this.localChannelConnected) return;
      this.callbacks.onStatusChange('error', '連線異常，請重新加入房間');
    });
  }

  broadcastTopic(topic: DailyTopicRecord): void {
    this.latestTopic = topic;
    const message: DailySyncMessage = {
      type: 'DAILY_TOPIC_SYNC',
      topic,
      peerCount: this.getConnectedCount(),
    };

    for (const conn of this.guestConns.values()) {
      if (conn.open) {
        try {
          conn.send(message);
        } catch {
          // Ignore individual peer send errors
        }
      }
    }

    if (this.broadcastChannel) {
      try {
        this.broadcastChannel.postMessage({
          senderId: this.localPeerId,
          target: 'all',
          message,
        } satisfies DailyBroadcastEnvelope);
      } catch {
        // Ignore
      }
    }
  }

  sendToHost(message: DailySyncMessage): void {
    if (this.broadcastChannel) {
      try {
        this.broadcastChannel.postMessage({
          senderId: this.localPeerId,
          target: 'host',
          message,
        } satisfies DailyBroadcastEnvelope);
      } catch {
        // Ignore
      }
    }

    if (this.hostConn?.open) {
      try {
        this.hostConn.send(message);
      } catch {
        this.pendingGuestMessages.push(message);
      }
    } else {
      this.pendingGuestMessages.push(message);
    }
  }

  destroy(): void {
    this.destroyed = true;
    for (const conn of this.guestConns.values()) {
      try {
        conn.close();
      } catch {
        // Ignore
      }
    }
    this.guestConns.clear();
    this.localTabPeers.clear();

    try {
      this.hostConn?.close();
    } catch {
      // Ignore
    }
    this.hostConn = null;

    try {
      this.peer?.destroy();
    } catch {
      // Ignore
    }
    this.peer = null;

    try {
      this.broadcastChannel?.close();
    } catch {
      // Ignore
    }
    this.broadcastChannel = null;
  }
}
