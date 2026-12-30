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
  extractTopicMeta,
} from './dailyRoomTransport';
import { generateRoomCode, normalizeRoomCode, SyncStatus } from './transport';

export type DailyRoomRole = 'off' | 'host' | 'guest';

function createClientId(): string {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

interface UseDailyRoomSyncOptions {
  activeTopic: DailyTopicRecord | null;
  onReceiveSyncedTopic: (
    topic: DailyTopicRecord,
    options?: { switchActive?: boolean; notice?: string }
  ) => void;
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
  sendEntryToRoom: (topicId: string, entry: DailyEntry) => void;
  sendDeleteEntryToRoom: (topicId: string, entryId: string) => void;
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
  const currentRoomTopicIdRef = useRef<string | null>(null);
  const metaByTopicRef = useRef<Map<string, DailyTopicMetaPayload>>(new Map());
  const entriesByTopicRef = useRef<Map<string, Map<string, DailyEntry>>>(
    new Map()
  );
  const deletedByTopicRef = useRef<Map<string, Set<string>>>(new Map());
  const onReceiveRef = useRef(onReceiveSyncedTopic);
  const postUploadResyncTimerRef = useRef<number | null>(null);

  activeTopicRef.current = activeTopic;
  onReceiveRef.current = onReceiveSyncedTopic;

  useEffect(() => {
    return () => {
      if (postUploadResyncTimerRef.current !== null) {
        window.clearTimeout(postUploadResyncTimerRef.current);
      }
      transportRef.current?.destroy();
      transportRef.current = null;
    };
  }, []);

  const getEntryBucket = (topicId: string): Map<string, DailyEntry> => {
    let bucket = entriesByTopicRef.current.get(topicId);
    if (!bucket) {
      bucket = new Map();
      entriesByTopicRef.current.set(topicId, bucket);
    }
    return bucket;
  };

  const getDeletedBucket = (topicId: string): Set<string> => {
    let bucket = deletedByTopicRef.current.get(topicId);
    if (!bucket) {
      bucket = new Set();
      deletedByTopicRef.current.set(topicId, bucket);
    }
    return bucket;
  };

  const buildTopicRecord = useCallback(
    (topicId: string): DailyTopicRecord | null => {
      const meta = metaByTopicRef.current.get(topicId);
      if (!meta) return null;

      const now = Date.now();
      const deleted = deletedByTopicRef.current.get(topicId);
      const bucket = entriesByTopicRef.current.get(topicId);
      const entries = bucket
        ? Array.from(bucket.values())
            .filter((e) => !deleted?.has(e.id))
            .sort((a, b) => a.createdAt - b.createdAt)
        : [];

      return {
        id: meta.id,
        kind: meta.kind,
        dateKey: meta.dateKey,
        promptId: meta.promptId,
        prompt: meta.prompt,
        category: meta.category,
        createdAt: meta.createdAt,
        expiresAt: Math.max(meta.expiresAt, now + DAILY_RETENTION_MS),
        entries,
      };
    },
    []
  );

  const scheduleAutoResync = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (postUploadResyncTimerRef.current !== null) {
      window.clearTimeout(postUploadResyncTimerRef.current);
    }
    postUploadResyncTimerRef.current = window.setTimeout(() => {
      postUploadResyncTimerRef.current = null;
      transportRef.current?.resyncNow(false);
    }, 450);
  }, []);

  const handleRoomEvent = useCallback(
    (event: DailyRoomEvent) => {
      if (event.type === 'META') {
        const cleanMeta = sanitizeMeta(event.meta);
        if (!cleanMeta) return;
        const prevMeta = metaByTopicRef.current.get(cleanMeta.id);
        const switchedTopic = currentRoomTopicIdRef.current !== cleanMeta.id;
        const promptChanged = prevMeta && prevMeta.prompt !== cleanMeta.prompt;

        metaByTopicRef.current.set(cleanMeta.id, cleanMeta);
        currentRoomTopicIdRef.current = cleanMeta.id;

        const record = buildTopicRecord(cleanMeta.id);
        if (record) {
          activeTopicRef.current = record;
          onReceiveRef.current(record, {
            switchActive: true,
            notice:
              switchedTopic || promptChanged
                ? '房間主題已同步更新 ✓'
                : undefined,
          });
        }
        return;
      }

      if (event.type === 'UPSERT_ENTRY') {
        const cleanEntry = sanitizeDailyEntry(event.entry);
        if (!cleanEntry || !event.topicId) return;

        const deleted = getDeletedBucket(event.topicId);
        const bucket = getEntryBucket(event.topicId);
        const isBrandNew = !bucket.has(cleanEntry.id);

        deleted.delete(cleanEntry.id);
        bucket.set(cleanEntry.id, cleanEntry);

        const record = buildTopicRecord(event.topicId);
        if (record) {
          const isCurrentRoomTopic =
            currentRoomTopicIdRef.current === event.topicId;
          if (isCurrentRoomTopic) {
            activeTopicRef.current = record;
          }
          onReceiveRef.current(record, {
            switchActive: isCurrentRoomTopic,
            notice: isBrandNew
              ? `已同步 ${cleanEntry.authorName} 的最新照片／留言 ✓`
              : undefined,
          });
        }
        // After receiving a brand-new remote upload, ensure our socket & state stay fresh
        if (isBrandNew) {
          scheduleAutoResync();
        }
        return;
      }

      if (event.type === 'DELETE_ENTRY' && event.entryId) {
        const targetTopicId =
          event.topicId || currentRoomTopicIdRef.current || '';
        if (!targetTopicId) return;
        const deleted = getDeletedBucket(targetTopicId);
        if (deleted.has(event.entryId)) return;

        deleted.add(event.entryId);
        getEntryBucket(targetTopicId).delete(event.entryId);

        const record = buildTopicRecord(targetTopicId);
        if (record) {
          const isCurrentRoomTopic =
            currentRoomTopicIdRef.current === targetTopicId;
          if (isCurrentRoomTopic) {
            activeTopicRef.current = record;
          }
          onReceiveRef.current(record, {
            switchActive: isCurrentRoomTopic,
          });
        }
        return;
      }

      if (event.type === 'SYNC_REQ') {
        const transport = transportRef.current;
        const activeId = currentRoomTopicIdRef.current;
        if (!transport || !activeId) return;
        const record = buildTopicRecord(activeId);
        if (record) {
          transport.publishFullTopic(record);
        }
      }
    },
    [buildTopicRecord, scheduleAutoResync]
  );

  const destroyTransport = useCallback(() => {
    if (postUploadResyncTimerRef.current !== null) {
      window.clearTimeout(postUploadResyncTimerRef.current);
      postUploadResyncTimerRef.current = null;
    }
    transportRef.current?.destroy();
    transportRef.current = null;
    currentRoomTopicIdRef.current = null;
    metaByTopicRef.current.clear();
    entriesByTopicRef.current.clear();
    deletedByTopicRef.current.clear();
    setRole('off');
    roleRef.current = 'off';
    setRoomCode(null);
    setSyncStatus('idle');
    setSyncDetail('');
    setPeerCount(1);
  }, []);

  const seedLocalTopic = useCallback((topic: DailyTopicRecord) => {
    const meta = extractTopicMeta(topic);
    metaByTopicRef.current.set(topic.id, meta);
    currentRoomTopicIdRef.current = topic.id;
    const bucket = getEntryBucket(topic.id);
    const merged = mergeDailyEntries(Array.from(bucket.values()), topic.entries);
    entriesByTopicRef.current.set(
      topic.id,
      new Map(merged.map((e) => [e.id, e]))
    );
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
        seedLocalTopic(current);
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
    [destroyTransport, handleRoomEvent, seedLocalTopic]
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

  const pushTopicUpdate = useCallback(
    (topic: DailyTopicRecord) => {
      activeTopicRef.current = topic;
      seedLocalTopic(topic);
      // Broadcast full topic (meta + its own scoped entries) so switching or
      // rerolling keeps each topic's photos & comments strictly together!
      transportRef.current?.publishFullTopic(topic);
      scheduleAutoResync();
    },
    [scheduleAutoResync, seedLocalTopic]
  );

  const sendEntryToRoom = useCallback(
    (topicId: string, entry: DailyEntry) => {
      getDeletedBucket(topicId).delete(entry.id);
      getEntryBucket(topicId).set(entry.id, entry);
      if (
        !metaByTopicRef.current.has(topicId) &&
        activeTopicRef.current &&
        activeTopicRef.current.id === topicId
      ) {
        seedLocalTopic(activeTopicRef.current);
      }
      transportRef.current?.publishEntry(topicId, entry);
      // Automatically trigger a sync refresh right after uploading so both
      // sides stay 100% up-to-date without manual refresh.
      scheduleAutoResync();
    },
    [scheduleAutoResync, seedLocalTopic]
  );

  const sendDeleteEntryToRoom = useCallback(
    (topicId: string, entryId: string) => {
      getDeletedBucket(topicId).add(entryId);
      getEntryBucket(topicId).delete(entryId);
      transportRef.current?.publishDeleteEntry(topicId, entryId);
      scheduleAutoResync();
    },
    [scheduleAutoResync]
  );

  const resyncNow = useCallback(() => {
    transportRef.current?.resyncNow(true);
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
