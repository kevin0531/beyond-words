import { useCallback, useEffect, useRef, useState } from 'react';
import { DAILY_RETENTION_MS } from '../engine/dailyStorage';
import { DailyEntry, DailyTopicRecord } from '../types/game';
import {
  mergeDailyEntries,
  sanitizeDailyEntry,
  sanitizeText,
} from '../utils/sanitize';
import {
  DailyRoomEvent,
  DailyRoomTransport,
  DailyTopicMetaPayload,
} from './dailyRoomTransport';
import { generateRoomCode, normalizeRoomCode, SyncStatus } from './transport';

export type DailyRoomRole = 'off' | 'host' | 'guest';

function createClientId(): string {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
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

function sanitizeMeta(raw: DailyTopicMetaPayload): DailyTopicMetaPayload | null {
  const prompt = sanitizeText(raw.prompt, 160);
  if (!prompt) return null;
  const now = Date.now();
  const dateKeyRaw = sanitizeText(raw.dateKey, 16);
  const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(dateKeyRaw)
    ? dateKeyRaw
    : new Date().toISOString().slice(0, 10);

  return {
    id: sanitizeText(raw.id, 80) || `room-${dateKey}`,
    kind: raw.kind === 'life' ? 'life' : 'photo',
    dateKey,
    promptId: sanitizeText(raw.promptId, 64) || 'synced',
    prompt,
    category: sanitizeText(raw.category, 20) || '同步主題',
    createdAt:
      typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)
        ? raw.createdAt
        : now,
    expiresAt: Math.max(
      typeof raw.expiresAt === 'number' && Number.isFinite(raw.expiresAt)
        ? raw.expiresAt
        : 0,
      now + DAILY_RETENTION_MS
    ),
  };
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
  const roleRef = useRef<DailyRoomRole>('off');
  const activeTopicRef = useRef<DailyTopicRecord | null>(activeTopic);
  const syncedMetaRef = useRef<DailyTopicMetaPayload | null>(null);
  const entriesMapRef = useRef<Map<string, DailyEntry>>(new Map());
  const deletedIdsRef = useRef<Set<string>>(new Set());
  const onReceiveRef = useRef(onReceiveSyncedTopic);

  activeTopicRef.current = activeTopic;
  onReceiveRef.current = onReceiveSyncedTopic;

  useEffect(() => {
    return () => {
      transportRef.current?.destroy();
      transportRef.current = null;
    };
  }, []);

  const emitMergedTopic = useCallback(() => {
    if (roleRef.current === 'guest' && !syncedMetaRef.current) {
      return;
    }
    const base = syncedMetaRef.current ?? activeTopicRef.current;
    if (!base) return;
    const now = Date.now();
    const entries = Array.from(entriesMapRef.current.values())
      .filter((e) => !deletedIdsRef.current.has(e.id))
      .sort((a, b) => a.createdAt - b.createdAt);

    const merged: DailyTopicRecord = {
      id: base.id,
      kind: base.kind ?? 'photo',
      dateKey: base.dateKey,
      promptId: base.promptId,
      prompt: base.prompt,
      category: base.category,
      createdAt: base.createdAt,
      expiresAt: Math.max(base.expiresAt, now + DAILY_RETENTION_MS),
      entries,
    };

    activeTopicRef.current = merged;
    onReceiveRef.current(merged);
  }, []);

  const handleRoomEvent = useCallback(
    (event: DailyRoomEvent) => {
      if (event.type === 'META') {
        const cleanMeta = sanitizeMeta(event.meta);
        if (!cleanMeta) return;
        syncedMetaRef.current = cleanMeta;
        emitMergedTopic();
        return;
      }

      if (event.type === 'UPSERT_ENTRY') {
        const cleanEntry = sanitizeDailyEntry(event.entry);
        if (!cleanEntry) return;
        deletedIdsRef.current.delete(cleanEntry.id);
        entriesMapRef.current.set(cleanEntry.id, cleanEntry);
        emitMergedTopic();
        return;
      }

      if (event.type === 'DELETE_ENTRY' && event.entryId) {
        if (deletedIdsRef.current.has(event.entryId)) return;
        deletedIdsRef.current.add(event.entryId);
        entriesMapRef.current.delete(event.entryId);
        emitMergedTopic();
        return;
      }

      if (event.type === 'SYNC_REQ') {
        // Any phone that already holds the room topic immediately shares
        // current meta + all entries so late joiners see every existing photo!
        const meta = syncedMetaRef.current;
        const transport = transportRef.current;
        if (!transport || !meta) return;
        const entries = Array.from(entriesMapRef.current.values()).filter(
          (e) => !deletedIdsRef.current.has(e.id)
        );
        transport.publishFullTopic({
          ...meta,
          entries,
        });
      }
    },
    [emitMergedTopic]
  );

  const destroyTransport = useCallback(() => {
    transportRef.current?.destroy();
    transportRef.current = null;
    syncedMetaRef.current = null;
    entriesMapRef.current.clear();
    deletedIdsRef.current.clear();
    setRole('off');
    roleRef.current = 'off';
    setRoomCode(null);
    setSyncStatus('idle');
    setSyncDetail('');
    setPeerCount(1);
  }, []);

  const startTransport = useCallback(
    (nextRole: 'host' | 'guest', code: string) => {
      destroyTransport();
      setRole(nextRole);
      roleRef.current = nextRole;
      setRoomCode(code);
      setPeerCount(1);

      const current = activeTopicRef.current;
      if (nextRole === 'host' && current) {
        syncedMetaRef.current = {
          id: current.id,
          kind: current.kind ?? 'photo',
          dateKey: current.dateKey,
          promptId: current.promptId,
          prompt: current.prompt,
          category: current.category,
          createdAt: current.createdAt,
          expiresAt: current.expiresAt,
        };
        for (const e of current.entries) {
          entriesMapRef.current.set(e.id, e);
        }
      }

      const transport = new DailyRoomTransport(code, clientIdRef.current, {
        onStatusChange: (status, detail) => {
          setSyncStatus(status);
          setSyncDetail(detail ?? '');
        },
        onPeerCountChange: (count) => {
          setPeerCount(Math.max(1, count));
        },
        onEvent: handleRoomEvent,
      });

      transportRef.current = transport;

      if (nextRole === 'host' && current) {
        transport.publishFullTopic(current);
      }
    },
    [destroyTransport, handleRoomEvent]
  );

  const openRoom = useCallback(() => {
    const code = generateRoomCode();
    startTransport('host', code);
  }, [startTransport]);

  const joinRoom = useCallback(
    (inputCode: string) => {
      const code = normalizeRoomCode(inputCode);
      if (code.length < 4) return;
      startTransport('guest', code);
    },
    [startTransport]
  );

  const pushTopicUpdate = useCallback((topic: DailyTopicRecord) => {
    activeTopicRef.current = topic;
    syncedMetaRef.current = {
      id: topic.id,
      kind: topic.kind ?? 'photo',
      dateKey: topic.dateKey,
      promptId: topic.promptId,
      prompt: topic.prompt,
      category: topic.category,
      createdAt: topic.createdAt,
      expiresAt: topic.expiresAt,
    };
    const merged = mergeDailyEntries(
      Array.from(entriesMapRef.current.values()),
      topic.entries
    );
    entriesMapRef.current = new Map(merged.map((e) => [e.id, e]));
    transportRef.current?.publishTopicMeta(topic);
  }, []);

  const sendEntryToRoom = useCallback((entry: DailyEntry) => {
    deletedIdsRef.current.delete(entry.id);
    entriesMapRef.current.set(entry.id, entry);
    transportRef.current?.publishEntry(entry);
  }, []);

  const sendDeleteEntryToRoom = useCallback((entryId: string) => {
    deletedIdsRef.current.add(entryId);
    entriesMapRef.current.delete(entryId);
    transportRef.current?.publishDeleteEntry(entryId);
  }, []);

  const resyncNow = useCallback(() => {
    transportRef.current?.resyncNow();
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
