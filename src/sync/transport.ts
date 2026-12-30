import { GameAction, GameState } from '../types/game';

export type SessionMode = 'local' | 'host' | 'guest';

export type SyncStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'
  | 'error';

export type SyncMessage =
  | {
      type: 'JOIN_REQUEST';
      clientId: string;
      name: string;
    }
  | {
      type: 'STATE_SYNC';
      state: GameState;
      roomCode: string;
    }
  | {
      type: 'CLIENT_ACTION';
      clientId: string;
      action: GameAction;
    }
  | {
      type: 'ROOM_CLOSED';
      reason: string;
    };

export interface SyncTransportCallbacks {
  onStatusChange: (status: SyncStatus, detail?: string) => void;
  onMessage: (message: SyncMessage, fromPeerId: string) => void;
  onPeerDisconnected?: (peerId: string) => void;
}

export interface SyncTransport {
  readonly roomCode: string;
  readonly localPeerId: string;
  broadcastState(state: GameState): void;
  sendToHost(message: SyncMessage): void;
  destroy(): void;
}

// Easy-to-read uppercase room code alphabet (avoids 0/O, 1/I/L confusion)
const ROOM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 6): string {
  let result = '';
  const values = new Uint32Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(values);
    for (let i = 0; i < length; i++) {
      result += ROOM_ALPHABET[values[i] % ROOM_ALPHABET.length];
    }
  } else {
    for (let i = 0; i < length; i++) {
      result +=
        ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
    }
  }
  return result;
}

export function normalizeRoomCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

export function roomCodeToPeerId(roomCode: string): string {
  return `bw-room-v1-${normalizeRoomCode(roomCode)}`;
}
