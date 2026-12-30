import Peer, { DataConnection } from 'peerjs';
import { DailyEntry, DailyTopicRecord } from '../types/game';
import { ChunkReassembler, encodeForWebRTC } from './chunking';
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
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
    ],
  },
};

export function dailyRoomCodeToPeerId(roomCode: string): string {
  return `bw-daily-v1-${normalizeRoomCode(roomCode)}`;
}

function sendChunked(conn: DataConnection, payload: DailySyncMessage): void {
  const frames = encodeForWebRTC(payload);
  for (const frame of frames) {
    conn.send(frame);
  }
}

/**
 * Host-authoritative WebRTC P2P sync transport for Daily Photo & Daily Life
 * rooms, with 14 KB SCTP-safe chunking, pure JSON serialization (iOS Safari
 * safe), camera-return auto-reconnect, and BroadcastChannel fast path.
 */
export class DailyRoomTransport {
  readonly roomCode: string;
  readonly localPeerId: string;

  private readonly role: 'host' | 'guest';
  private readonly callbacks: DailyRoomCallbacks;
  private peer: Peer | null = null;
  private hostConn: DataConnection | null = null;
  private guestConns = new Map<string, DataConnection>();
  private reassemblers = new Map<string, ChunkReassembler>();
  private localTabPeers = new Set<string>();
  private broadcastChannel: BroadcastChannel | null = null;
  private destroyed = false;
  private latestTopic: DailyTopicRecord | null = null;
  private pendingGuestMessages: DailySyncMessage[] = [];
  private localChannelConnected = false;
  private retryTimer: number | null = null;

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
    this.bindLifecycleListeners();
  }

  private getReassembler(peerKey: string): ChunkReassembler {
    let reassembler = this.reassemblers.get(peerKey);
    if (!reassembler) {
      reassembler = new ChunkReassembler();
      this.reassemblers.set(peerKey, reassembler);
    }
    return reassembler;
  }

  getConnectedCount(): number {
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

  private handleVisibilityOrOnline = (): void => {
    if (this.destroyed) return;
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'hidden'
    ) {
      return;
    }
    this.ensureConnectedAndResync();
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

  /**
   * Called automatically when returning from native Camera app / screen wake,
   * or manually when the user clicks "重新同步".
   */
  ensureConnectedAndResync(): void {
    if (this.destroyed) return;

    if (!this.peer || this.peer.destroyed) {
      this.initPeer();
      return;
    }

    if (this.peer.disconnected) {
      try {
        this.peer.reconnect();
      } catch {
        this.initPeer();
        return;
      }
    }

    if (this.role === 'host') {
      if (this.latestTopic) {
        this.broadcastTopic(this.latestTopic);
      }
      return;
    }

    // Guest: if DataChannel dropped while backgrounded (e.g. taking a photo), reconnect cleanly
    if (!this.hostConn || !this.hostConn.open) {
      this.callbacks.onStatusChange('reconnecting', '正在重新連線同步照片…');
      this.connectToHost();
    } else {
      // Channel is open: request a fresh full sync from host
      this.sendToHost({
        type: 'DAILY_HELLO',
        clientId: this.localPeerId,
      });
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
    if (this.destroyed) return;
    this.callbacks.onStatusChange(
      'connecting',
      this.role === 'host' ? '正在開啟同步房…' : '正在連線至同步房…'
    );

    try {
      this.peer?.destroy();
    } catch {
      // Ignore
    }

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
        // Ignore reconnect error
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
        this.callbacks.onStatusChange(
          'error',
          '同步連線不穩，點「重新同步」再試一次'
        );
      }
    });
  }

  private setupGuestConn(conn: DataConnection): void {
    const pushInitialTopic = () => {
      this.guestConns.set(conn.peer, conn);
      this.notifyPeerCount();
      if (this.latestTopic) {
        try {
          sendChunked(conn, {
            type: 'DAILY_TOPIC_SYNC',
            topic: this.latestTopic,
            peerCount: this.getConnectedCount(),
          });
        } catch {
          // Ignore send errors
        }
      }
    };

    if (conn.open) {
      pushInitialTopic();
    } else {
      conn.on('open', pushInitialTopic);
    }

    conn.on('data', (raw) => {
      if (this.destroyed) return;
      const assembled = this.getReassembler(conn.peer).receive(raw);
      if (assembled && typeof assembled === 'object' && 'type' in assembled) {
        this.callbacks.onMessage(assembled as DailySyncMessage, conn.peer);
      }
    });

    conn.on('close', () => {
      this.guestConns.delete(conn.peer);
      this.reassemblers.delete(conn.peer);
      this.notifyPeerCount();
    });

    conn.on('error', () => {
      this.guestConns.delete(conn.peer);
      this.reassemblers.delete(conn.peer);
      this.notifyPeerCount();
    });
  }

  private connectToHost(): void {
    if (!this.peer || this.destroyed) return;
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

    try {
      this.hostConn?.close();
    } catch {
      // Ignore
    }

    const hostPeerId = dailyRoomCodeToPeerId(this.roomCode);
    // Use pure JSON serialization for 100% iOS Safari / Android WebView stability
    const conn = this.peer.connect(hostPeerId, {
      reliable: true,
      serialization: 'json',
    });
    this.hostConn = conn;

    conn.on('open', () => {
      if (this.destroyed) return;
      this.callbacks.onStatusChange('connected', '已連線，照片與留言將即時同步');

      // Always send fresh DAILY_HELLO first so Host sends latest photos
      try {
        sendChunked(conn, {
          type: 'DAILY_HELLO',
          clientId: this.localPeerId,
        });
      } catch {
        // Ignore
      }

      // Flush any entries created while disconnected / returning from Camera
      const queued = [...this.pendingGuestMessages];
      this.pendingGuestMessages = [];
      for (const msg of queued) {
        if (msg.type === 'DAILY_HELLO') continue;
        try {
          sendChunked(conn, msg);
        } catch {
          this.pendingGuestMessages.push(msg);
        }
      }
    });

    conn.on('data', (raw) => {
      if (this.destroyed) return;
      const assembled = this.getReassembler(hostPeerId).receive(raw);
      if (assembled && typeof assembled === 'object' && 'type' in assembled) {
        this.callbacks.onMessage(assembled as DailySyncMessage, hostPeerId);
      }
    });

    conn.on('close', () => {
      if (this.destroyed || this.localChannelConnected) return;
      this.reassemblers.delete(hostPeerId);
      this.callbacks.onStatusChange(
        'reconnecting',
        '與房主暫時斷線，自動重連中…'
      );
      this.retryTimer = window.setTimeout(() => {
        if (!this.destroyed && (!this.hostConn || !this.hostConn.open)) {
          this.connectToHost();
        }
      }, 2500);
    });

    conn.on('error', () => {
      if (this.destroyed || this.localChannelConnected) return;
      this.callbacks.onStatusChange(
        'error',
        '連線異常，請點「重新同步」或確認房主仍在房內'
      );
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
          sendChunked(conn, message);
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
        sendChunked(this.hostConn, message);
        return;
      } catch {
        // Fall through to queue + reconnect
      }
    }

    this.pendingGuestMessages.push(message);
    if (this.role === 'guest' && this.peer && !this.peer.destroyed) {
      this.ensureConnectedAndResync();
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.unbindLifecycleListeners();
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

    for (const conn of this.guestConns.values()) {
      try {
        conn.close();
      } catch {
        // Ignore
      }
    }
    this.guestConns.clear();
    this.reassemblers.clear();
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
