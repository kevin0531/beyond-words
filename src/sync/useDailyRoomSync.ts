import { useCallback, useEffect, useRef, useState } from 'react';
import { DAILY_RETENTION_MS } from '../engine/dailyStorage';
import { DailyEntry, DailyTopicRecord } from '../types/game';
import {
  mergeDailyEntries,
  sanitizeDailyEntry,
  sanitizeText,
} from '../utils/sanitize';
import { computePasswordVerifier } from './crypto';
import {
  DailyRoomAnnouncement,
  DailyRoomEvent,
  DailyRoomTransport,
  DailyTopicMetaPayload,
  extractTopicMeta,
  RoomLockInfo,
} from './dailyRoomTransport';
import { generateRoomCode, normalizeRoomCode, SyncStatus } from './transport';

export type DailyRoomRole = 'off' | 'host' | 'guest';

export interface OpenDailyRoomOptions {
  hostName: string;
  password?: string;
  isPublic?: boolean;
}

export interface PasswordPromptState {
  roomCode: string;
  lock: RoomLockInfo;
}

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
  hasPassword: boolean;
  isPublicRoom: boolean;
  syncStatus: SyncStatus;
  syncDetail: string;
  peerCount: number;
  passwordPrompt: PasswordPromptState | null;
  openRoom: (options?: OpenDailyRoomOptions) => void;
  joinRoom: (code: string, password?: string) => void;
  verifyAndJoinWithPassword: (
    code: string,
    password: string,
    expectedPassCheck?: string
  ) => Promise<boolean>;
  dismissPasswordPrompt: () => void;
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
  const [hasPassword, setHasPassword] = useState<boolean>(false);
  const [isPublicRoom, setIsPublicRoom] = useState<boolean>(true);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncDetail, setSyncDetail] = useState<string>('');
  const [peerCount, setPeerCount] = useState<number>(1);
  const [passwordPrompt, setPasswordPrompt] =
    useState<PasswordPromptState | null>(null);

  const clientIdRef = useRef<string>(createClientId());
  const transportRef = useRef<DailyRoomTransport | null>(null);
  const roleRef = useRef<DailyRoomRole>('off');
  const roomCodeRef = useRef<string | null>(null);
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
    roomCodeRef.current = null;
    setHasPassword(false);
    setSyncStatus('idle');
    setSyncDetail('');
    setPeerCount(1);
  }, []);

  const handleRoomEvent = useCallback(
    (event: DailyRoomEvent) => {
      if (event.type === 'PASSWORD_REQUIRED') {
        const lockedCode = roomCodeRef.current;
        if (!lockedCode) return;
        // Disconnect unauthorized connection and prompt user for room password
        destroyTransport();
        setPasswordPrompt({ roomCode: lockedCode, lock: event.lock });
        return;
      }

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
    [buildTopicRecord, destroyTransport, scheduleAutoResync]
  );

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
    (
      nextRole: 'host' | 'guest',
      code: string,
      password: string,
      announcement: DailyRoomAnnouncement | null
    ) => {
      destroyTransport();
      setPasswordPrompt(null);
      setRole(nextRole);
      roleRef.current = nextRole;
      setRoomCode(code);
      roomCodeRef.current = code;
      setHasPassword(Boolean(password.trim()));
      setIsPublicRoom(announcement?.isPublic ?? true);
      setPeerCount(1);

      const current = activeTopicRef.current;
      if (nextRole === 'host' && current) {
        seedLocalTopic(current);
      }

      const transport = new DailyRoomTransport(
        nextRole,
        code,
        clientIdRef.current,
        password,
        announcement,
        {
          onStatusChange: (status, detail) => {
            setSyncStatus(status);
            setSyncDetail(detail ?? '');
          },
          onPeerCountChange: (count) => {
            setPeerCount(Math.max(1, count));
          },
          onEvent: handleRoomEvent,
        }
      );

      transportRef.current = transport;

      if (nextRole === 'host' && current) {
        transport.publishFullTopic(current);
      }
    },
    [destroyTransport, handleRoomEvent, seedLocalTopic]
  );

  const openRoom = useCallback(
    (options?: OpenDailyRoomOptions) => {
      const code = generateRoomCode();
      const password = (options?.password ?? '').trim();
      const isPublic = options?.isPublic ?? true;
      const current = activeTopicRef.current;
      const announcement: DailyRoomAnnouncement = {
        isPublic,
        hostName: sanitizeText(options?.hostName, 16) || '房主',
        kind: current?.kind ?? 'photo',
        category: current?.category ?? '每日主題',
        hasPassword: Boolean(password),
      };
      startTransport('host', code, password, announcement);
    },
    [startTransport]
  );

  const joinRoom = useCallback(
    (inputCode: string, password = '') => {
      const code = normalizeRoomCode(inputCode);
      if (code.length < 4) return;
      startTransport('guest', code, password, null);
    },
    [startTransport]
  );

  const verifyAndJoinWithPassword = useCallback(
    async (
      inputCode: string,
      password: string,
      expectedPassCheck?: string
    ): Promise<boolean> => {
      const code = normalizeRoomCode(inputCode);
      const cleanPass = password.trim();
      if (code.length < 4 || !cleanPass) return false;

      if (expectedPassCheck) {
        const computed = await computePasswordVerifier(code, cleanPass);
        if (computed !== expectedPassCheck) {
          return false;
        }
      }

      startTransport('guest', code, cleanPass, null);
      return true;
    },
    [startTransport]
  );

  const dismissPasswordPrompt = useCallback(() => {
    setPasswordPrompt(null);
  }, []);

  const pushTopicUpdate = useCallback(
    (topic: DailyTopicRecord) => {
      activeTopicRef.current = topic;
      seedLocalTopic(topic);
      transportRef.current?.updateAnnouncementCategory(topic.category);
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
    hasPassword,
    isPublicRoom,
    syncStatus,
    syncDetail,
    peerCount,
    passwordPrompt,
    openRoom,
    joinRoom,
    verifyAndJoinWithPassword,
    dismissPasswordPrompt,
    resyncNow,
    leaveRoom: destroyTransport,
    pushTopicUpdate,
    sendEntryToRoom,
    sendDeleteEntryToRoom,
  };
}
