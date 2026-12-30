import { useCallback, useEffect, useRef, useState } from 'react';
import { DAILY_RETENTION_MS } from '../engine/dailyStorage';
import { DailyEntry, DailyTopicRecord } from '../types/game';
import {
  mergeDailyEntries,
  sanitizeDailyEntry,
  sanitizeImportedDailyTopic,
} from '../utils/sanitize';
import { DailyRoomTransport } from './dailyRoomTransport';
import { generateRoomCode, normalizeRoomCode, SyncStatus } from './transport';

export type DailyRoomRole = 'off' | 'host' | 'guest';

function createClientId(): string {
  return `daily-peer-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

interface UseDailyRoomSyncOptions {
  activeTopic: DailyTopicRecord | null;
  onReceiveSyncedTopic: (topic: DailyTopicRecord) => void;
}

export interface UseDailyRoomSyncResult {
  role: DailyRoomRole;
  roomCode: string | null;
  syncStatus: SyncStatus;
  syncDetail: string;
  peerCount: number;
  openRoom: () => void;
  joinRoom: (code: string) => void;
  resyncNow: () => void;
  leaveRoom: () => void;
  pushTopicUpdate: (topic: DailyTopicRecord) => void;
  sendEntryToRoom: (entry: DailyEntry) => void;
  sendDeleteEntryToRoom: (entryId: string) => void;
}

export function useDailyRoomSync({
  activeTopic,
  onReceiveSyncedTopic,
}: UseDailyRoomSyncOptions): UseDailyRoomSyncResult {
  const [role, setRole] = useState<DailyRoomRole>('off');
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncDetail, setSyncDetail] = useState<string>('');
  const [peerCount, setPeerCount] = useState<number>(1);

  const clientIdRef = useRef<string>(createClientId());
  const transportRef = useRef<DailyRoomTransport | null>(null);
  const activeTopicRef = useRef<DailyTopicRecord | null>(activeTopic);
  const roleRef = useRef<DailyRoomRole>(role);
  const onReceiveRef = useRef(onReceiveSyncedTopic);

  activeTopicRef.current = activeTopic;
  roleRef.current = role;
  onReceiveRef.current = onReceiveSyncedTopic;

  useEffect(() => {
    return () => {
      transportRef.current?.destroy();
      transportRef.current = null;
    };
  }, []);

  const destroyTransport = useCallback(() => {
    transportRef.current?.destroy();
    transportRef.current = null;
    setRole('off');
    roleRef.current = 'off';
    setRoomCode(null);
    setSyncStatus('idle');
    setSyncDetail('');
    setPeerCount(1);
  }, []);

  const openRoom = useCallback(() => {
    destroyTransport();
    const code = generateRoomCode();
    setRole('host');
    roleRef.current = 'host';
    setRoomCode(code);
    setPeerCount(1);

    const transport = new DailyRoomTransport('host', code, clientIdRef.current, {
      onStatusChange: (status, detail) => {
        setSyncStatus(status);
        setSyncDetail(detail ?? '');
      },
      onPeerCountChange: (count) => {
        setPeerCount(count);
        if (activeTopicRef.current) {
          transport.broadcastTopic(activeTopicRef.current);
        }
      },
      onMessage: (message) => {
        const current = activeTopicRef.current;
        if (!current) return;

        if (message.type === 'DAILY_HELLO') {
          transport.broadcastTopic(current);
          return;
        }

        if (message.type === 'DAILY_ADD_ENTRY') {
          const safeEntry = sanitizeDailyEntry(message.entry);
          if (!safeEntry) return;
          const updated: DailyTopicRecord = {
            ...current,
            entries: mergeDailyEntries(current.entries, [safeEntry]),
          };
          activeTopicRef.current = updated;
          onReceiveRef.current(updated);
          transport.broadcastTopic(updated);
          return;
        }

        if (
          message.type === 'DAILY_DELETE_ENTRY' &&
          typeof message.entryId === 'string'
        ) {
          const updated: DailyTopicRecord = {
            ...current,
            entries: current.entries.filter((e) => e.id !== message.entryId),
          };
          activeTopicRef.current = updated;
          onReceiveRef.current(updated);
          transport.broadcastTopic(updated);
        }
      },
    });

    transportRef.current = transport;
    if (activeTopicRef.current) {
      transport.broadcastTopic(activeTopicRef.current);
    }
  }, [destroyTransport]);

  const joinRoom = useCallback(
    (inputCode: string) => {
      const code = normalizeRoomCode(inputCode);
      if (code.length < 4) return;
      destroyTransport();

      setRole('guest');
      roleRef.current = 'guest';
      setRoomCode(code);
      setPeerCount(2);

      const transport = new DailyRoomTransport(
        'guest',
        code,
        clientIdRef.current,
        {
          onStatusChange: (status, detail) => {
            setSyncStatus(status);
            setSyncDetail(detail ?? '');
          },
          onPeerCountChange: (count) => {
            setPeerCount(count);
          },
          onMessage: (message) => {
            if (message.type === 'DAILY_TOPIC_SYNC') {
              const sanitized = sanitizeImportedDailyTopic(message.topic);
              if (!sanitized) return;
              const now = Date.now();
              const synced: DailyTopicRecord = {
                ...sanitized,
                expiresAt: Math.max(sanitized.expiresAt, now + DAILY_RETENTION_MS),
              };
              activeTopicRef.current = synced;
              if (typeof message.peerCount === 'number' && message.peerCount >= 1) {
                setPeerCount(message.peerCount);
              }
              onReceiveRef.current(synced);
            }
          },
        }
      );

      transportRef.current = transport;
      transport.sendToHost({
        type: 'DAILY_HELLO',
        clientId: clientIdRef.current,
      });
    },
    [destroyTransport]
  );

  const pushTopicUpdate = useCallback((topic: DailyTopicRecord) => {
    activeTopicRef.current = topic;
    if (roleRef.current === 'host') {
      transportRef.current?.broadcastTopic(topic);
    }
  }, []);

  const sendEntryToRoom = useCallback((entry: DailyEntry) => {
    if (roleRef.current === 'guest') {
      transportRef.current?.sendToHost({
        type: 'DAILY_ADD_ENTRY',
        entry,
      });
    }
  }, []);

  const sendDeleteEntryToRoom = useCallback((entryId: string) => {
    if (roleRef.current === 'guest') {
      transportRef.current?.sendToHost({
        type: 'DAILY_DELETE_ENTRY',
        entryId,
      });
    }
  }, []);

  const resyncNow = useCallback(() => {
    transportRef.current?.ensureConnectedAndResync();
  }, []);

  return {
    role,
    roomCode,
    syncStatus,
    syncDetail,
    peerCount,
    openRoom,
    joinRoom,
    resyncNow,
    leaveRoom: destroyTransport,
    pushTopicUpdate,
    sendEntryToRoom,
    sendDeleteEntryToRoom,
  };
}
