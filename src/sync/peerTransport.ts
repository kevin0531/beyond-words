import Peer, { DataConnection } from 'peerjs';
import { GameState } from '../types/game';
import {
  normalizeRoomCode,
  roomCodeToPeerId,
  SyncMessage,
  SyncTransport,
  SyncTransportCallbacks,
} from './transport';

interface BroadcastEnvelope {
  senderId: string;
  target: 'host' | 'all';
  message: SyncMessage;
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

/**
 * Host-authoritative WebRTC P2P transport via PeerJS, paired with a
 * same-origin BroadcastChannel fast path so multi-tab local testing works
 * reliably even without external signaling access.
 */
export class PeerSyncTransport implements SyncTransport {
  readonly roomCode: string;
  readonly localPeerId: string;

  private readonly role: 'host' | 'guest';
  private readonly callbacks: SyncTransportCallbacks;
  private peer: Peer | null = null;
  private hostConnection: DataConnection | null = null;
  private guestConnections = new Map<string, DataConnection>();
  private broadcastChannel: BroadcastChannel | null = null;
  private destroyed = false;
  private latestState: GameState | null = null;
  private pendingGuestMessages: SyncMessage[] = [];
  private localChannelConnected = false;

  constructor(
    role: 'host' | 'guest',
    roomCode: string,
    clientId: string,
    callbacks: SyncTransportCallbacks
  ) {
    this.role = role;
    this.roomCode = normalizeRoomCode(roomCode);
    this.localPeerId =
      role === 'host' ? roomCodeToPeerId(this.roomCode) : clientId;
    this.callbacks = callbacks;

    this.initBroadcastChannel();
    this.initPeer();
  }

  private initBroadcastChannel(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      this.broadcastChannel = new BroadcastChannel(
        `beyond-words-room-${this.roomCode}`
      );
      this.broadcastChannel.onmessage = (
        event: MessageEvent<BroadcastEnvelope>
      ) => {
        if (this.destroyed) return;
        const payload = event.data;
        if (!payload || payload.senderId === this.localPeerId) return;

        if (this.role === 'host' && payload.target === 'host') {
          this.localChannelConnected = true;
          this.callbacks.onMessage(payload.message, payload.senderId);
        } else if (this.role === 'guest' && payload.target === 'all') {
          if (!this.localChannelConnected) {
            this.localChannelConnected = true;
            this.callbacks.onStatusChange('connected', '同裝置即時連線');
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
      this.role === 'host' ? '正在開啟同步房間…' : '正在連線至房主…'
    );

    try {
      this.peer =
        this.role === 'host'
          ? new Peer(this.localPeerId, PEER_CONFIG)
          : new Peer(PEER_CONFIG);
    } catch {
      // Fallback gracefully if PeerJS cannot initialize
      if (this.role === 'host') {
        this.callbacks.onStatusChange(
          'connected',
          '僅同瀏覽器分頁同步（離線模式）'
        );
      } else {
        this.callbacks.onStatusChange('error', '無法初始化同步連線');
      }
      return;
    }

    this.peer.on('open', () => {
      if (this.destroyed) return;
      if (this.role === 'host') {
        this.callbacks.onStatusChange('connected', '房間已開啟，等待加入');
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
        this.setupGuestConnection(conn);
      });
    }

    this.peer.on('disconnected', () => {
      if (this.destroyed) return;
      if (!this.localChannelConnected) {
        this.callbacks.onStatusChange('reconnecting', '訊號不穩，嘗試重連中…');
      }
      try {
        this.peer?.reconnect();
      } catch {
        // Ignore reconnect error
      }
    });

    this.peer.on('error', (err) => {
      if (this.destroyed) return;
      // If same-browser BroadcastChannel already connected, don't override with peer error
      if (this.localChannelConnected) return;

      const errType = (err as { type?: string })?.type;
      if (this.role === 'host' && this.broadcastChannel) {
        // Still usable for same-browser tabs, warn user clearly
        this.callbacks.onStatusChange(
          'connected',
          '跨裝置伺服器忙碌中（本機分頁仍可同步）'
        );
        return;
      }

      if (errType === 'peer-unavailable') {
        this.callbacks.onStatusChange(
          'error',
          '找不到此房號，請確認房主已開啟房間且房號正確'
        );
      } else {
        this.callbacks.onStatusChange(
          'error',
          '同步連線中斷，可重試或改用單機同屏繼續'
        );
      }
    });
  }

  private setupGuestConnection(conn: DataConnection): void {
    conn.on('open', () => {
      this.guestConnections.set(conn.peer, conn);
      if (this.latestState) {
        conn.send({
          type: 'STATE_SYNC',
          state: this.latestState,
          roomCode: this.roomCode,
        } satisfies SyncMessage);
      }
    });

    conn.on('data', (data) => {
      if (this.destroyed) return;
      if (data && typeof data === 'object' && 'type' in data) {
        this.callbacks.onMessage(data as SyncMessage, conn.peer);
      }
    });

    conn.on('close', () => {
      this.guestConnections.delete(conn.peer);
      this.callbacks.onPeerDisconnected?.(conn.peer);
    });

    conn.on('error', () => {
      this.guestConnections.delete(conn.peer);
      this.callbacks.onPeerDisconnected?.(conn.peer);
    });
  }

  private connectToHost(): void {
    if (!this.peer || this.destroyed) return;
    const hostPeerId = roomCodeToPeerId(this.roomCode);
    const conn = this.peer.connect(hostPeerId, { reliable: true });
    this.hostConnection = conn;

    conn.on('open', () => {
      if (this.destroyed) return;
      this.callbacks.onStatusChange('connected', '已連線至牌桌');
      for (const msg of this.pendingGuestMessages) {
        conn.send(msg);
      }
      this.pendingGuestMessages = [];
    });

    conn.on('data', (data) => {
      if (this.destroyed) return;
      if (data && typeof data === 'object' && 'type' in data) {
        this.callbacks.onMessage(data as SyncMessage, hostPeerId);
      }
    });

    conn.on('close', () => {
      if (this.destroyed || this.localChannelConnected) return;
      this.callbacks.onStatusChange('disconnected', '已與房主斷開連線');
    });

    conn.on('error', () => {
      if (this.destroyed || this.localChannelConnected) return;
      this.callbacks.onStatusChange('error', '連線發生錯誤，請重新加入房間');
    });
  }

  broadcastState(state: GameState): void {
    this.latestState = state;
    const message: SyncMessage = {
      type: 'STATE_SYNC',
      state,
      roomCode: this.roomCode,
    };

    for (const conn of this.guestConnections.values()) {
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
        } satisfies BroadcastEnvelope);
      } catch {
        // Ignore
      }
    }
  }

  sendToHost(message: SyncMessage): void {
    // Always try BroadcastChannel first for zero-latency same-origin tabs
    if (this.broadcastChannel) {
      try {
        this.broadcastChannel.postMessage({
          senderId: this.localPeerId,
          target: 'host',
          message,
        } satisfies BroadcastEnvelope);
      } catch {
        // Ignore
      }
    }

    if (this.hostConnection?.open) {
      try {
        this.hostConnection.send(message);
      } catch {
        this.pendingGuestMessages.push(message);
      }
    } else {
      this.pendingGuestMessages.push(message);
    }
  }

  destroy(): void {
    this.destroyed = true;
    for (const conn of this.guestConnections.values()) {
      try {
        conn.close();
      } catch {
        // Ignore
      }
    }
    this.guestConnections.clear();

    try {
      this.hostConnection?.close();
    } catch {
      // Ignore
    }
    this.hostConnection = null;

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
