import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Calendar,
  Camera,
  Check,
  Copy,
  Download,
  FileJson,
  ImagePlus,
  Loader2,
  Lock,
  LockOpen,
  QrCode,
  RefreshCw,
  Send,
  Share2,
  Shuffle,
  Trash2,
  Unplug,
  Upload,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import {
  pickDailyPhotoPromptForDate,
  pickRandomDailyPhotoPrompt,
} from '../data/dailyPhotoPrompts';
import {
  formatDateKey,
  pickDailyPromptForDate,
  pickRandomDailyPrompt,
} from '../data/dailyPrompts';
import {
  DAILY_RETENTION_DAYS,
  DAILY_RETENTION_MS,
  deleteDailyTopic,
  getDaysRemaining,
  loadActiveDailyTopics,
  saveDailyTopic,
} from '../engine/dailyStorage';
import { getCanonicalAppUrl } from '../sync/chunking';
import {
  DailyRoomDirectoryClient,
  ListedDailyRoom,
} from '../sync/roomDirectory';
import { normalizeRoomCode } from '../sync/transport';
import { useDailyRoomSync } from '../sync/useDailyRoomSync';
import {
  DailyEntry,
  DailyTopicKind,
  DailyTopicRecord,
  PLAYER_COLORS,
} from '../types/game';
import {
  exportDailyTopicJson,
  parseImportedDailyTopic,
  renderDailyTopicPoster,
} from '../utils/dailyExport';
import { compressImageFile } from '../utils/imageCompress';
import { ModalDialog } from './ModalDialog';

interface DailyLifeScreenProps {
  kind: DailyTopicKind;
  avoidAudioPrompts: boolean;
  initialRoomCode?: string;
}

const LAST_AUTHOR_KEY = 'beyond-words:daily-last-author:v1';

function createTopicForToday(
  kind: DailyTopicKind,
  avoidAudio: boolean
): DailyTopicRecord {
  const now = Date.now();
  const dateKey = formatDateKey(new Date(now));
  const picked =
    kind === 'photo'
      ? pickDailyPhotoPromptForDate(dateKey)
      : pickDailyPromptForDate(dateKey, avoidAudio);

  return {
    id: `${kind}-${dateKey}-${now.toString(36)}`,
    kind,
    dateKey,
    promptId: picked.id,
    prompt: picked.prompt,
    category: picked.category,
    createdAt: now,
    expiresAt: now + DAILY_RETENTION_MS,
    entries: [],
  };
}

function colorForName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return PLAYER_COLORS[hash % PLAYER_COLORS.length];
}

export function DailyLifeScreen({
  kind,
  avoidAudioPrompts,
  initialRoomCode = '',
}: DailyLifeScreenProps) {
  const isPhotoMode = kind === 'photo';
  const [topics, setTopics] = useState<DailyTopicRecord[]>([]);
  const [activeTopicId, setActiveTopicId] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);

  const [authorName, setAuthorName] = useState<string>(() => {
    try {
      return localStorage.getItem(LAST_AUTHOR_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [text, setText] = useState<string>('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [compressing, setCompressing] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');

  // Live Sync Room & Directory UI state
  const [showJoinInput, setShowJoinInput] = useState<boolean>(false);
  const [joinCodeInput, setJoinCodeInput] = useState<string>(initialRoomCode);
  const [showQrPanel, setShowQrPanel] = useState<boolean>(true);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const autoJoinedRef = useRef<boolean>(false);

  // Live room directory (online public rooms)
  const [listedRooms, setListedRooms] = useState<ListedDailyRoom[]>([]);
  const directoryRef = useRef<DailyRoomDirectoryClient | null>(null);

  // Create Room modal (optional password + public listing toggle)
  const [createRoomOpen, setCreateRoomOpen] = useState<boolean>(false);
  const [createHostName, setCreateHostName] = useState<string>('');
  const [createIsPublic, setCreateIsPublic] = useState<boolean>(true);
  const [createUsePassword, setCreateUsePassword] = useState<boolean>(false);
  const [createPassword, setCreatePassword] = useState<string>('');

  // Join Locked Room password modal
  const [pendingLockedRoom, setPendingLockedRoom] = useState<{
    roomCode: string;
    hostName?: string;
    passCheck?: string;
  } | null>(null);
  const [passwordInput, setPasswordInput] = useState<string>('');
  const [passwordError, setPasswordError] = useState<string>('');

  const [exportOpen, setExportOpen] = useState<boolean>(false);
  const [posterUrl, setPosterUrl] = useState<string>('');
  const [renderingPoster, setRenderingPoster] = useState<boolean>(false);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const importJsonRef = useRef<HTMLInputElement | null>(null);

  const activeTopic = useMemo(
    () => topics.find((t) => t.id === activeTopicId) ?? topics[0] ?? null,
    [topics, activeTopicId]
  );

  const persistTopicLocally = useCallback(
    async (updated: DailyTopicRecord, keepEmptyInDb = false) => {
      const normalized: DailyTopicRecord = {
        ...updated,
        kind: updated.kind ?? kind,
      };
      setTopics((prev) => {
        const exists = prev.some((t) => t.id === normalized.id);
        const next = exists
          ? prev.map((t) => (t.id === normalized.id ? normalized : t))
          : [normalized, ...prev];
        return next.sort((a, b) => b.createdAt - a.createdAt);
      });
      if (normalized.entries.length > 0 || keepEmptyInDb) {
        await saveDailyTopic(normalized);
      } else {
        await deleteDailyTopic(normalized.id);
      }
      return normalized;
    },
    [kind]
  );

  const handleReceiveSyncedTopic = useCallback(
    (
      synced: DailyTopicRecord,
      options?: { switchActive?: boolean; notice?: string }
    ) => {
      const normalized: DailyTopicRecord = {
        ...synced,
        kind: synced.kind ?? kind,
      };
      // Synchronously refresh React UI immediately before awaiting IndexedDB
      setTopics((prev) => {
        const exists = prev.some((t) => t.id === normalized.id);
        const cleaned = prev.filter(
          (t) => t.id === normalized.id || t.entries.length > 0
        );
        const next = exists
          ? cleaned.map((t) => (t.id === normalized.id ? normalized : t))
          : [normalized, ...cleaned];
        return next.sort((a, b) => b.createdAt - a.createdAt);
      });
      if (options?.switchActive !== false) {
        setActiveTopicId(normalized.id);
      }
      if (options?.notice) {
        setStatusMessage(options.notice);
        window.setTimeout(() => setStatusMessage(''), 2600);
      }
      if (normalized.entries.length > 0) {
        void saveDailyTopic(normalized);
      } else {
        void deleteDailyTopic(normalized.id);
      }
    },
    [kind]
  );

  const roomSync = useDailyRoomSync({
    activeTopic,
    onReceiveSyncedTopic: handleReceiveSyncedTopic,
  });

  // Load saved topics (empty ones are automatically purged); create an unsaved
  // in-memory draft for today if none exists yet.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setStatusMessage('');

    void loadActiveDailyTopics().then((allLoaded) => {
      if (cancelled) return;
      const filtered = allLoaded.filter((t) => (t.kind ?? 'life') === kind);
      const todayKey = formatDateKey();
      const hasToday = filtered.some((t) => t.dateKey === todayKey);

      if (filtered.length === 0 || !hasToday) {
        const draft = createTopicForToday(kind, avoidAudioPrompts);
        const merged = [draft, ...filtered];
        setTopics(merged);
        setActiveTopicId(draft.id);
        setLoading(false);
      } else {
        setTopics(filtered);
        setActiveTopicId(filtered[0].id);
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [kind]);

  // Auto-join when opened via ?dailyRoom=XXXXXX QR invite link
  useEffect(() => {
    if (
      !loading &&
      initialRoomCode &&
      !autoJoinedRef.current &&
      roomSync.role === 'off'
    ) {
      autoJoinedRef.current = true;
      setShowQrPanel(false);
      roomSync.joinRoom(initialRoomCode);
    }
  }, [loading, initialRoomCode, roomSync]);

  // Generate QR Code whenever inside a sync room (so anyone in the room can invite others)
  useEffect(() => {
    if (roomSync.role === 'off' || !roomSync.roomCode) {
      setQrDataUrl('');
      return;
    }
    const url = `${getCanonicalAppUrl()}?dailyRoom=${roomSync.roomCode}&kind=${kind}`;
    void QRCode.toDataURL(url, {
      width: 200,
      margin: 2,
      color: { dark: '#141923', light: '#F6F2EB' },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [roomSync.role, roomSync.roomCode, kind]);

  // Subscribe to Live Room Directory whenever not currently in a room
  useEffect(() => {
    if (roomSync.role !== 'off') {
      directoryRef.current?.destroy();
      directoryRef.current = null;
      return;
    }
    const dir = new DailyRoomDirectoryClient((rooms) => {
      setListedRooms(rooms);
    });
    directoryRef.current = dir;
    return () => {
      dir.destroy();
      directoryRef.current = null;
    };
  }, [roomSync.role]);

  // Surface password modal automatically if joining via code/QR hits a locked room
  useEffect(() => {
    if (roomSync.passwordPrompt) {
      setPendingLockedRoom({
        roomCode: roomSync.passwordPrompt.roomCode,
        hostName: roomSync.passwordPrompt.lock.hostName,
        passCheck: roomSync.passwordPrompt.lock.passCheck,
      });
      setPasswordInput('');
      setPasswordError('');
    }
  }, [roomSync.passwordPrompt]);

  const matchingListedRooms = useMemo(
    () => listedRooms.filter((r) => r.kind === kind),
    [listedRooms, kind]
  );

  const handleOpenCreateRoomModal = () => {
    setCreateHostName(authorName.trim() || '房主');
    setCreateIsPublic(true);
    setCreateUsePassword(false);
    setCreatePassword('');
    setCreateRoomOpen(true);
  };

  const handleConfirmCreateRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanHost = createHostName.trim() || '房主';
    const cleanPass = createUsePassword ? createPassword.trim() : '';
    if (createUsePassword && !cleanPass) return;

    if (!authorName.trim()) {
      setAuthorName(cleanHost);
      try {
        localStorage.setItem(LAST_AUTHOR_KEY, cleanHost);
      } catch {
        // Ignore
      }
    }

    setCreateRoomOpen(false);
    setShowJoinInput(false);
    setShowQrPanel(true);
    roomSync.openRoom({
      hostName: cleanHost,
      password: cleanPass,
      isPublic: createIsPublic,
    });
  };

  const handleTapListedRoom = (room: ListedDailyRoom) => {
    if (room.hasPassword) {
      setPendingLockedRoom({
        roomCode: room.roomCode,
        hostName: room.hostName,
        passCheck: room.passCheck,
      });
      setPasswordInput('');
      setPasswordError('');
      return;
    }
    setShowQrPanel(false);
    roomSync.joinRoom(room.roomCode);
  };

  const handleSubmitRoomPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingLockedRoom) return;
    const ok = await roomSync.verifyAndJoinWithPassword(
      pendingLockedRoom.roomCode,
      passwordInput,
      pendingLockedRoom.passCheck
    );
    if (!ok) {
      setPasswordError('密碼不正確，請重新輸入');
      return;
    }
    setPendingLockedRoom(null);
    setPasswordInput('');
    setPasswordError('');
    setShowQrPanel(false);
  };

  const recentAuthors = useMemo(() => {
    if (!activeTopic) return [];
    const seen = new Set<string>();
    const list: string[] = [];
    for (const e of activeTopic.entries) {
      if (!seen.has(e.authorName)) {
        seen.add(e.authorName);
        list.push(e.authorName);
      }
    }
    return list.slice(0, 6);
  }, [activeTopic]);

  const showNotice = (msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => setStatusMessage(''), 2600);
  };

  const persistAndBroadcast = async (updated: DailyTopicRecord) => {
    const saved = await persistTopicLocally(updated, roomSync.role !== 'off');
    if (roomSync.role === 'host') {
      roomSync.pushTopicUpdate(saved);
    }
  };

  const handleSelectTopic = (topic: DailyTopicRecord) => {
    // Auto-delete any empty unsaved draft topics when switching away without an active room
    if (roomSync.role === 'off') {
      const emptiesToDelete = topics.filter(
        (t) => t.id !== topic.id && t.entries.length === 0
      );
      if (emptiesToDelete.length > 0) {
        setTopics((prev) =>
          prev.filter((t) => t.id === topic.id || t.entries.length > 0)
        );
        for (const empty of emptiesToDelete) {
          void deleteDailyTopic(empty.id);
        }
      }
    }
    setActiveTopicId(topic.id);
    if (roomSync.role === 'host') {
      roomSync.pushTopicUpdate(topic);
    }
  };

  const handleLeaveSyncRoom = () => {
    roomSync.leaveRoom();
    // If leaving a room whose topic still has zero entries, auto-delete it
    if (activeTopic && activeTopic.entries.length === 0) {
      void deleteDailyTopic(activeTopic.id);
      const nonEmptyOthers = topics.filter(
        (t) => t.id !== activeTopic.id && t.entries.length > 0
      );
      if (nonEmptyOthers.length > 0) {
        setTopics(nonEmptyOthers);
        setActiveTopicId(nonEmptyOthers[0].id);
      }
    }
  };

  const handleRerollPrompt = async () => {
    if (!activeTopic) return;
    const next = isPhotoMode
      ? pickRandomDailyPhotoPrompt(activeTopic.promptId)
      : pickRandomDailyPrompt(avoidAudioPrompts, activeTopic.promptId);

    // If the current topic already has photos or comments, preserve it intact
    // in the 15-day history and create a fresh topic card for the new prompt!
    if (activeTopic.entries.length > 0) {
      const now = Date.now();
      const dateKey = formatDateKey(new Date(now));
      const freshTopic: DailyTopicRecord = {
        id: `${kind}-${dateKey}-${now.toString(36)}`,
        kind,
        dateKey,
        promptId: next.id,
        prompt: next.prompt,
        category: next.category,
        createdAt: now,
        expiresAt: now + DAILY_RETENTION_MS,
        entries: [],
      };
      await persistAndBroadcast(freshTopic);
      setActiveTopicId(freshTopic.id);
      showNotice(
        '已保留原主題照片與留言，並切換到全新題目！'
      );
      return;
    }

    const updated: DailyTopicRecord = {
      ...activeTopic,
      kind,
      promptId: next.id,
      prompt: next.prompt,
      category: next.category,
    };
    await persistAndBroadcast(updated);
    showNotice(
      isPhotoMode ? '已換上新的身邊隨手拍主題' : '已為今天換上新的生活隨機主題'
    );
  };

  const handleFilesSelected = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) return;

    const remaining = Math.max(0, 3 - photos.length);
    if (remaining === 0) {
      showNotice('每則留言最多可附 3 張照片');
      return;
    }

    setCompressing(true);
    try {
      const nextPhotos: string[] = [];
      for (const file of files.slice(0, remaining)) {
        const compressed = await compressImageFile(file, {
          maxDimension: 720,
          quality: 0.68,
          maxDataUrlChars: 135_000,
        });
        nextPhotos.push(compressed);
      }
      setPhotos((prev) => [...prev, ...nextPhotos].slice(0, 3));
    } catch {
      showNotice('照片讀取失敗，請換一張試試看');
    } finally {
      setCompressing(false);
    }
  };

  const handleAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTopic) return;
    const trimmedText = text.trim();
    if (!trimmedText && photos.length === 0) return;

    const name = authorName.trim() || '旅人';
    try {
      localStorage.setItem(LAST_AUTHOR_KEY, name);
    } catch {
      // Ignore
    }

    const newEntry: DailyEntry = {
      id: `entry-${Date.now().toString(36)}-${Math.random()
        .toString(36)
        .slice(2, 5)}`,
      authorName: name,
      authorColor: colorForName(name),
      text: trimmedText,
      photos: [...photos],
      createdAt: Date.now(),
    };

    const updated: DailyTopicRecord = {
      ...activeTopic,
      kind,
      entries: [...activeTopic.entries, newEntry],
    };

    await persistTopicLocally(updated);
    if (roomSync.role !== 'off') {
      roomSync.sendEntryToRoom(activeTopic.id, newEntry);
    }

    setText('');
    setPhotos([]);
    showNotice(
      roomSync.role !== 'off'
        ? '已發布並即時同步給房間內所有手機！'
        : isPhotoMode
          ? `已發布到今天的隨手拍（離線保存 ${DAILY_RETENTION_DAYS} 天）`
          : `已記錄到今天的生活主題（離線保存 ${DAILY_RETENTION_DAYS} 天）`
    );
  };

  const handleDeleteEntry = async (entryId: string) => {
    if (!activeTopic) return;
    const updated: DailyTopicRecord = {
      ...activeTopic,
      entries: activeTopic.entries.filter((e) => e.id !== entryId),
    };
    const isNowEmptyWithoutRoom =
      updated.entries.length === 0 && roomSync.role === 'off';

    if (isNowEmptyWithoutRoom) {
      await deleteDailyTopic(updated.id);
      const others = topics.filter(
        (t) => t.id !== updated.id && t.entries.length > 0
      );
      if (others.length > 0) {
        setTopics(others);
        setActiveTopicId(others[0].id);
        showNotice('該主題已無留言，已自動移除');
        return;
      }
    }

    await persistTopicLocally(updated, roomSync.role !== 'off');
    if (roomSync.role !== 'off') {
      roomSync.sendDeleteEntryToRoom(activeTopic.id, entryId);
    }
  };

  const handleCreateNewTopicCard = async () => {
    const now = Date.now();
    const dateKey = formatDateKey(new Date(now));
    const picked = isPhotoMode
      ? pickRandomDailyPhotoPrompt(activeTopic?.promptId)
      : pickRandomDailyPrompt(avoidAudioPrompts, activeTopic?.promptId);

    // If current topic is empty and not in a room, replace it cleanly instead of keeping an empty card
    if (activeTopic && activeTopic.entries.length === 0 && roomSync.role === 'off') {
      await deleteDailyTopic(activeTopic.id);
    }

    const fresh: DailyTopicRecord = {
      id: `${kind}-${dateKey}-${now.toString(36)}`,
      kind,
      dateKey,
      promptId: picked.id,
      prompt: picked.prompt,
      category: picked.category,
      createdAt: now,
      expiresAt: now + DAILY_RETENTION_MS,
      entries: [],
    };
    setTopics((prev) => {
      const kept = prev.filter((t) => t.entries.length > 0);
      return [fresh, ...kept].sort((a, b) => b.createdAt - a.createdAt);
    });
    setActiveTopicId(fresh.id);
    if (roomSync.role === 'host') {
      await saveDailyTopic(fresh);
      roomSync.pushTopicUpdate(fresh);
    }
    showNotice(
      isPhotoMode ? '已開啟一個新的每日拍照主題' : '已開啟一個新的每日生活主題'
    );
  };

  const handleDeleteTopic = async (id: string) => {
    await deleteDailyTopic(id);
    const remaining = topics.filter((t) => t.id !== id);
    if (remaining.length === 0) {
      const draft = createTopicForToday(kind, avoidAudioPrompts);
      setTopics([draft]);
      setActiveTopicId(draft.id);
      if (roomSync.role === 'host') {
        await saveDailyTopic(draft);
        roomSync.pushTopicUpdate(draft);
      }
    } else {
      setTopics(remaining);
      if (activeTopicId === id) {
        setActiveTopicId(remaining[0].id);
        if (roomSync.role === 'host') roomSync.pushTopicUpdate(remaining[0]);
      }
    }
  };

  const handleCopyInviteLink = async () => {
    if (!roomSync.roomCode) return;
    const url = `${getCanonicalAppUrl()}?dailyRoom=${roomSync.roomCode}&kind=${kind}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore
    }
  };

  const handleOpenExport = async () => {
    if (!activeTopic) return;
    setExportOpen(true);
    setRenderingPoster(true);
    setPosterUrl('');
    try {
      const url = await renderDailyTopicPoster({ ...activeTopic, kind });
      setPosterUrl(url);
    } catch {
      showNotice('紀念圖產生失敗，請改用 JSON 備份匯出');
    } finally {
      setRenderingPoster(false);
    }
  };

  const handleDownloadPoster = () => {
    if (!posterUrl || !activeTopic) return;
    const prefix = isPhotoMode ? 'photo' : 'daily';
    const link = document.createElement('a');
    link.href = posterUrl;
    link.download = `beyond-words-${prefix}-${activeTopic.dateKey}.png`;
    link.click();
    showNotice('已下載主題紀念長圖 PNG');
  };

  const handleSharePoster = async () => {
    if (!posterUrl || !activeTopic) return;
    const prefix = isPhotoMode ? 'photo' : 'daily';
    try {
      const res = await fetch(posterUrl);
      const blob = await res.blob();
      const file = new File(
        [blob],
        `beyond-words-${prefix}-${activeTopic.dateKey}.png`,
        { type: 'image/png' }
      );
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `言之外 · ${activeTopic.dateKey} ${
            isPhotoMode ? '每日隨手拍' : '每日生活主題'
          }`,
          text: activeTopic.prompt,
          files: [file],
        });
        return;
      }
    } catch {
      // Fallback to direct download
    }
    handleDownloadPoster();
  };

  const handleImportJson = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const raw = await file.text();
      const imported = parseImportedDailyTopic(raw);
      if (!imported) {
        showNotice('檔案格式不正確，請選擇本 App 匯出的主題 JSON 檔');
        return;
      }

      const now = Date.now();
      const existing = topics.find(
        (t) =>
          t.id === imported.id ||
          (t.dateKey === imported.dateKey && t.prompt === imported.prompt)
      );

      if (existing) {
        const existingIds = new Set(existing.entries.map((e) => e.id));
        const mergedEntries = [
          ...existing.entries,
          ...imported.entries.filter((e) => !existingIds.has(e.id)),
        ].sort((a, b) => a.createdAt - b.createdAt);

        const mergedTopic: DailyTopicRecord = {
          ...existing,
          kind,
          entries: mergedEntries,
          expiresAt: Math.max(existing.expiresAt, now + DAILY_RETENTION_MS),
        };
        await persistAndBroadcast(mergedTopic);
        setActiveTopicId(mergedTopic.id);
        showNotice('已合併朋友的照片與留言到此主題！');
      } else {
        const savedCopy: DailyTopicRecord = {
          ...imported,
          kind,
          expiresAt: Math.max(imported.expiresAt ?? 0, now + DAILY_RETENTION_MS),
        };
        await persistAndBroadcast(savedCopy);
        setActiveTopicId(savedCopy.id);
        showNotice(`已匯入朋友的主題紀錄（保存 ${DAILY_RETENTION_DAYS} 天）`);
      }
    } catch {
      showNotice('讀取匯入檔案失敗');
    }
  };

  return (
    <div className="space-y-4 pb-6">
      <input
        ref={importJsonRef}
        type="file"
        accept="application/json,.json"
        onChange={handleImportJson}
        className="hidden"
      />

      {/* Live Multi-Phone Sync Room Bar + Public Room Directory */}
      <section
        aria-label="多機即時同步房"
        className="rounded-2xl bg-[#1D2432]/90 border border-white/10 p-3.5 space-y-3"
      >
        {roomSync.role === 'off' ? (
          <>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 min-w-0">
                <Wifi className="w-4 h-4 text-[#D8B46C] shrink-0" />
                <span className="text-xs text-[#EDEAE3]">
                  多支手機即時同步看彼此照片
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleOpenCreateRoomModal}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-[#D8B46C] hover:bg-[#e1c07d] text-[#141923] transition-colors cursor-pointer"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  開同步房
                </button>
                <button
                  type="button"
                  onClick={() => setShowJoinInput((v) => !v)}
                  className="px-2.5 py-1.5 rounded-xl text-xs font-medium bg-white/[0.08] hover:bg-white/14 text-[#EDEAE3] transition-colors cursor-pointer"
                >
                  輸房號加入
                </button>
              </div>
            </div>

            {showJoinInput && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = normalizeRoomCode(joinCodeInput);
                  if (clean.length >= 4) {
                    setShowQrPanel(false);
                    roomSync.joinRoom(clean);
                    setShowJoinInput(false);
                  }
                }}
                className="flex items-center gap-2 pt-1"
              >
                <input
                  type="text"
                  value={joinCodeInput}
                  maxLength={6}
                  onChange={(e) =>
                    setJoinCodeInput(normalizeRoomCode(e.target.value))
                  }
                  placeholder="輸入 6 碼房號"
                  className="flex-1 rounded-xl bg-[#141923] border border-white/15 focus:border-[#D8B46C] focus:outline-none px-3 py-2 text-xs tracking-[0.2em] uppercase text-[#EDEAE3]"
                />
                <button
                  type="submit"
                  disabled={normalizeRoomCode(joinCodeInput).length < 4}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#7FB3A8] disabled:opacity-40 text-[#141923] cursor-pointer"
                >
                  加入
                </button>
              </form>
            )}

            {/* Live Room Directory List */}
            <div className="pt-2.5 border-t border-white/10 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#9DA6B8]">
                  <Users className="w-3.5 h-3.5 text-[#7FB3A8]" />
                  線上同步房清單（{matchingListedRooms.length}）
                </span>
                <button
                  type="button"
                  onClick={() => directoryRef.current?.refresh()}
                  className="inline-flex items-center gap-1 text-[11px] text-[#9DA6B8] hover:text-[#EDEAE3] cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  重新整理
                </button>
              </div>

              {matchingListedRooms.length === 0 ? (
                <p className="text-[11px] text-[#9DA6B8]/75 py-1">
                  目前沒有公開中的{isPhotoMode ? '每日拍照' : '每日主題'}同步房，點「開同步房」就能開一間讓大家加入。
                </p>
              ) : (
                <ul className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                  {matchingListedRooms.map((room) => (
                    <li
                      key={room.roomCode}
                      className="rounded-xl bg-[#141923]/85 border border-white/10 px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-medium text-[#EDEAE3] truncate">
                            {room.hostName} 的房間
                          </span>
                          <span className="text-[10px] tracking-[0.12em] text-[#D8B46C] font-semibold">
                            {room.roomCode}
                          </span>
                          {room.hasPassword ? (
                            <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-full bg-[#C88A78]/20 text-[#E6B09F]">
                              <Lock className="w-2.5 h-2.5" />
                              需密碼
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-full bg-[#7FB3A8]/18 text-[#7FB3A8]">
                              <LockOpen className="w-2.5 h-2.5" />
                              開放
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#9DA6B8] truncate">
                          {room.category} · {room.peerCount} 台在線
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleTapListedRoom(room)}
                        className="shrink-0 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#7FB3A8] hover:bg-[#91c4b9] text-[#141923] transition-colors cursor-pointer"
                      >
                        進入
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    roomSync.syncStatus === 'connected'
                      ? 'bg-[#7FB3A8]'
                      : roomSync.syncStatus === 'error' ||
                          roomSync.syncStatus === 'disconnected'
                        ? 'bg-[#C88A78]'
                        : 'bg-[#D8B46C]'
                  }`}
                />
                <span className="text-xs font-medium text-[#EDEAE3]">
                  同步房{' '}
                  <strong className="tracking-[0.16em] text-[#D8B46C]">
                    {roomSync.roomCode}
                  </strong>
                </span>
                {roomSync.hasPassword && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-full bg-[#C88A78]/20 text-[#E6B09F]">
                    <Lock className="w-2.5 h-2.5" />
                    密碼
                  </span>
                )}
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/10 text-[#9DA6B8] tabular-nums">
                  {roomSync.peerCount} 台在線
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    roomSync.resyncNow();
                    showNotice('正在重新同步最新照片與留言…');
                  }}
                  title="重新同步房間內所有照片與留言"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] bg-white/10 hover:bg-white/15 text-[#EDEAE3] cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  重整
                </button>
                <button
                  type="button"
                  onClick={() => setShowQrPanel((v) => !v)}
                  className="px-2.5 py-1 rounded-lg text-[11px] bg-white/10 hover:bg-white/15 text-[#EDEAE3] cursor-pointer"
                >
                  {showQrPanel ? '收合 QR' : '顯示 QR'}
                </button>
                <button
                  type="button"
                  onClick={handleLeaveSyncRoom}
                  title="結束即時同步（無留言的空白主題將自動清除）"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] bg-white/[0.06] hover:bg-[#C88A78]/20 text-[#9DA6B8] hover:text-[#EDEAE3] cursor-pointer"
                >
                  <Unplug className="w-3 h-3" />
                  離開
                </button>
              </div>
            </div>

            {roomSync.syncDetail && (
              <p className="text-[11px] text-[#9DA6B8]">
                {roomSync.syncDetail}
              </p>
            )}

            {showQrPanel && qrDataUrl && (
              <div className="flex items-center gap-3.5 bg-[#141923]/85 rounded-2xl p-3 border border-white/10">
                <img
                  src={qrDataUrl}
                  alt={`同步房 ${roomSync.roomCode} QR Code`}
                  className="w-24 h-24 rounded-xl shrink-0"
                />
                <div className="space-y-2 min-w-0">
                  <p className="text-xs text-[#EDEAE3] leading-relaxed">
                    其他手機掃碼或輸入房號{' '}
                    <span className="font-semibold text-[#D8B46C]">
                      {roomSync.roomCode}
                    </span>{' '}
                    即可即時互看照片與留言。
                  </p>
                  <button
                    type="button"
                    onClick={handleCopyInviteLink}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium bg-white/10 hover:bg-white/15 text-[#EDEAE3] cursor-pointer"
                  >
                    {copiedLink ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#7FB3A8]" />
                        已複製邀請連結
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        複製同步連結
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 15-Day Offline History Strip */}
      <section
        aria-label={`近 ${DAILY_RETENTION_DAYS} 天主題紀錄`}
        className="space-y-2"
      >
        <div className="flex items-center justify-between text-xs text-[#9DA6B8] gap-2">
          <span className="inline-flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5" />
            可離線使用 · 保存 {DAILY_RETENTION_DAYS} 天
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => importJsonRef.current?.click()}
              title="匯入朋友的主題 JSON 合併共賞"
              className="inline-flex items-center gap-1 text-[#9DA6B8] hover:text-[#EDEAE3] cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              匯入主題
            </button>
            <button
              type="button"
              onClick={handleCreateNewTopicCard}
              className="text-[#D8B46C] hover:underline cursor-pointer"
            >
              + 開新主題
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {topics.map((topic) => {
            const isActive = topic.id === activeTopic?.id;
            const daysLeft = getDaysRemaining(topic.expiresAt);
            return (
              <button
                key={topic.id}
                type="button"
                onClick={() => handleSelectTopic(topic)}
                className={`shrink-0 text-left px-3 py-2 rounded-2xl border transition-all cursor-pointer min-w-[126px] ${
                  isActive
                    ? 'bg-[#F6F2EB] text-[#141923] border-transparent shadow-sm'
                    : 'bg-[#1D2432]/80 text-[#EDEAE3] border-white/10 hover:bg-white/10'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold tabular-nums">
                    {topic.dateKey.slice(5)}
                  </span>
                  <span
                    className={
                      isActive ? 'text-[#586071]' : 'text-[#9DA6B8]/80'
                    }
                  >
                    餘 {daysLeft} 天
                  </span>
                </div>
                <p
                  className={`text-[11px] truncate mt-0.5 ${
                    isActive ? 'text-[#3C4454]' : 'text-[#9DA6B8]'
                  }`}
                >
                  {topic.category} · {topic.entries.length} 則
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {statusMessage && (
        <div className="rounded-xl bg-[#7FB3A8]/15 border border-[#7FB3A8]/40 px-3.5 py-2 text-xs text-[#7FB3A8]">
          {statusMessage}
        </div>
      )}

      {loading || !activeTopic ? (
        <div className="py-16 text-center text-xs text-[#9DA6B8]">
          載入今日主題中…
        </div>
      ) : (
        <>
          {/* Active Topic Paper Card */}
          <section className="rounded-3xl bg-[#F6F2EB] text-[#1E232E] p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold text-[#1E232E]"
                style={{
                  backgroundColor: isPhotoMode
                    ? 'rgba(216, 180, 108, 0.42)'
                    : 'rgba(127, 179, 168, 0.34)',
                }}
              >
                {isPhotoMode && <Camera className="w-3 h-3" />}
                {activeTopic.category}
              </span>
              <span className="text-xs text-[#586071] tabular-nums">
                {activeTopic.dateKey} · 剩餘{' '}
                {getDaysRemaining(activeTopic.expiresAt)} 天保存
              </span>
            </div>

            <div className="space-y-1.5">
              <p className="font-serif-card text-xl font-semibold leading-[1.65] text-[#1E232E]">
                {activeTopic.prompt}
              </p>
              {isPhotoMode && (
                <p className="text-xs text-[#586071]">
                  身旁唾手可得，不用擺拍，隨手拍一張再留句話就行！
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-black/10 flex-wrap">
              <div className="flex items-center gap-1.5">
                {roomSync.role !== 'guest' && (
                  <button
                    type="button"
                    onClick={handleRerollPrompt}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-medium bg-black/[0.06] hover:bg-black/10 text-[#1E232E] transition-colors cursor-pointer"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    隨機換題
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleOpenExport}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold bg-[#1E232E] text-[#F6F2EB] hover:bg-[#2c3444] transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  匯出主題
                </button>
                {topics.length > 1 && roomSync.role !== 'guest' && (
                  <button
                    type="button"
                    aria-label="刪除此主題"
                    onClick={() => handleDeleteTopic(activeTopic.id)}
                    className="p-1.5 rounded-full text-[#586071] hover:text-[#9c3f2e] hover:bg-black/5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Add Entry Form (Photo-First in Photo Mode, Thought+Photo in Life Mode) */}
          <form
            onSubmit={handleAddEntry}
            className="rounded-3xl bg-[#1D2432]/95 border border-white/10 p-4 space-y-3"
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-[#9DA6B8]">
                  你的暱稱
                </label>
                {recentAuthors.length > 0 && (
                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                    {recentAuthors.map((name) => (
                      <button
                        key={name}
                        type="button"
                        onClick={() => setAuthorName(name)}
                        className="px-2 py-0.5 rounded-full text-[10px] bg-white/[0.06] hover:bg-white/12 text-[#9DA6B8] hover:text-[#EDEAE3] cursor-pointer"
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <input
                type="text"
                value={authorName}
                maxLength={14}
                onChange={(e) => setAuthorName(e.target.value)}
                placeholder="輸入名字，例如：小語"
                className="w-full rounded-xl bg-[#141923] border border-white/12 focus:border-[#D8B46C] focus:outline-none px-3 py-2 text-sm text-[#EDEAE3]"
              />
            </div>

            {/* Photo-First Action Bar when in Daily Photo Mode */}
            {isPhotoMode && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={compressing || photos.length >= 3}
                  onClick={() => cameraInputRef.current?.click()}
                  className="py-3 px-3 rounded-2xl bg-[#D8B46C]/15 border border-[#D8B46C]/45 hover:bg-[#D8B46C]/25 disabled:opacity-40 text-xs font-semibold text-[#EDEAE3] flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Camera className="w-4 h-4 text-[#D8B46C]" />
                  隨手拍一張
                </button>
                <button
                  type="button"
                  disabled={compressing || photos.length >= 3}
                  onClick={() => galleryInputRef.current?.click()}
                  className="py-3 px-3 rounded-2xl bg-white/[0.06] border border-white/12 hover:bg-white/12 disabled:opacity-40 text-xs font-medium text-[#EDEAE3] flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  {compressing ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#D8B46C]" />
                  ) : (
                    <ImagePlus className="w-4 h-4 text-[#7FB3A8]" />
                  )}
                  從相簿選照
                </button>
              </div>
            )}

            {/* Selected Photo Thumbnails */}
            {photos.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap">
                {photos.map((src, idx) => (
                  <div
                    key={idx}
                    className="relative w-20 h-20 rounded-xl overflow-hidden border border-white/15"
                  >
                    <img
                      src={src}
                      alt={`已選照片 ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      aria-label="移除這張照片"
                      onClick={() =>
                        setPhotos((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/75 text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={isPhotoMode ? 2 : 3}
              maxLength={500}
              placeholder={
                isPhotoMode
                  ? '順手留一句話介紹這張照片（選填，只發照片也可以）…'
                  : '寫下今天對這個主題的想法、小故事，或搭配現場拍照／上傳照片…'
              }
              className="w-full rounded-xl bg-[#141923] border border-white/12 focus:border-[#D8B46C] focus:outline-none px-3 py-2.5 text-sm text-[#EDEAE3] placeholder:text-[#9DA6B8]/60 resize-none"
            />

            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFilesSelected}
              className="hidden"
            />
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleFilesSelected}
              className="hidden"
            />

            <div className="flex items-center justify-between gap-2 pt-1">
              {!isPhotoMode ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={compressing || photos.length >= 3}
                    onClick={() => cameraInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-white/[0.06] hover:bg-white/12 disabled:opacity-40 text-[#EDEAE3] transition-colors cursor-pointer"
                  >
                    <Camera className="w-4 h-4 text-[#D8B46C]" />
                    現場拍照
                  </button>
                  <button
                    type="button"
                    disabled={compressing || photos.length >= 3}
                    onClick={() => galleryInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-white/[0.06] hover:bg-white/12 disabled:opacity-40 text-[#EDEAE3] transition-colors cursor-pointer"
                  >
                    {compressing ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#D8B46C]" />
                    ) : (
                      <ImagePlus className="w-4 h-4 text-[#7FB3A8]" />
                    )}
                    上傳照片
                  </button>
                </div>
              ) : (
                <span className="text-[11px] text-[#9DA6B8]">
                  已附 {photos.length}/3 張照片
                </span>
              )}

              <button
                type="submit"
                disabled={
                  compressing ||
                  (text.trim().length === 0 && photos.length === 0)
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[#D8B46C] hover:bg-[#e1c07d] disabled:opacity-40 text-[#141923] transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <Send className="w-3.5 h-3.5" />
                {isPhotoMode ? '發布隨手拍' : '發布留言'}
              </button>
            </div>
          </form>

          {/* Entries Feed */}
          <section aria-label="本主題留言列表" className="space-y-3">
            <div className="flex items-center justify-between text-xs text-[#9DA6B8]">
              <span>
                {isPhotoMode
                  ? `大家的隨手拍（${activeTopic.entries.length} 則）`
                  : `本主題大家留下的片刻（${activeTopic.entries.length} 則）`}
              </span>
              <span>最多附 3 張照片／則</span>
            </div>

            {activeTopic.entries.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/12 bg-[#1D2432]/40 py-8 px-4 text-center space-y-1.5">
                <p className="text-sm text-[#EDEAE3]">
                  {isPhotoMode
                    ? '還沒人交今天的隨手拍作業'
                    : '還沒有人記錄今天的瞬間'}
                </p>
                <p className="text-xs text-[#9DA6B8]">
                  {isPhotoMode
                    ? '看看手邊，隨手拍一張搶當今天的頭香吧！'
                    : '拍張隨手照或寫幾句話，成為今天第一位分享的人吧！'}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {activeTopic.entries.map((entry) => (
                  <article
                    key={entry.id}
                    className="rounded-2xl bg-[#1D2432]/90 border border-white/10 p-4 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: entry.authorColor }}
                        />
                        <span className="text-sm font-medium text-[#EDEAE3]">
                          {entry.authorName}
                        </span>
                        <span className="text-[11px] text-[#9DA6B8] tabular-nums">
                          {new Date(entry.createdAt).toLocaleTimeString(
                            'zh-TW',
                            { hour: '2-digit', minute: '2-digit' }
                          )}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label="刪除這則留言"
                        onClick={() => handleDeleteEntry(entry.id)}
                        className="p-1.5 rounded-lg text-[#9DA6B8]/70 hover:text-[#C88A78] hover:bg-white/5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {entry.photos.length > 0 && (
                      <div
                        className={`grid gap-2 ${
                          entry.photos.length === 1
                            ? 'grid-cols-1'
                            : entry.photos.length === 2
                              ? 'grid-cols-2'
                              : 'grid-cols-3'
                        }`}
                      >
                        {entry.photos.map((src, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setLightboxSrc(src)}
                            className="rounded-xl overflow-hidden border border-white/10 aspect-[4/3] bg-black/25 cursor-pointer"
                          >
                            <img
                              src={src}
                              alt={`${entry.authorName} 分享的照片 ${idx + 1}`}
                              className="w-full h-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    )}

                    {entry.text && (
                      <p className="text-sm text-[#EDEAE3]/92 leading-relaxed whitespace-pre-wrap break-words">
                        {entry.text}
                      </p>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* Export Single Topic Modal */}
      <ModalDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        title={isPhotoMode ? '匯出這個每日隨手拍' : '匯出這個每日主題'}
        subtitle={`可存成精選雜誌長圖分享到 LINE／IG，或匯出 JSON 備份檔永久留存（超過 ${DAILY_RETENTION_DAYS} 天也能隨時匯回）。`}
      >
        <div className="space-y-4">
          {renderingPoster ? (
            <div className="py-12 flex flex-col items-center gap-2 text-xs text-[#9DA6B8]">
              <Loader2 className="w-6 h-6 animate-spin text-[#D8B46C]" />
              <span>正在排版合成主題紀念長圖…</span>
            </div>
          ) : posterUrl ? (
            <div className="rounded-2xl overflow-hidden border border-white/12 max-h-[46dvh] overflow-y-auto bg-[#141923]">
              <img
                src={posterUrl}
                alt="每日主題紀念長圖預覽"
                className="w-full h-auto block"
              />
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!posterUrl}
              onClick={handleDownloadPoster}
              className="py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-40 text-xs font-medium text-[#EDEAE3] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              下載 PNG 長圖
            </button>
            <button
              type="button"
              disabled={!posterUrl}
              onClick={handleSharePoster}
              className="py-2.5 px-3 rounded-xl bg-[#D8B46C] hover:bg-[#e1c07d] disabled:opacity-40 text-xs font-semibold text-[#141923] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              分享給朋友
            </button>
          </div>

          {activeTopic && (
            <button
              type="button"
              onClick={() => {
                exportDailyTopicJson({ ...activeTopic, kind });
                showNotice('已匯出主題 JSON 備份檔');
              }}
              className="w-full py-2.5 px-3 rounded-xl border border-white/15 hover:bg-white/5 text-xs text-[#EDEAE3] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5 text-[#7FB3A8]" />
              匯出主題封存檔（.json，可永久保存或傳朋友合併）
            </button>
          )}
        </div>
      </ModalDialog>

      {/* Create Sync Room Modal (Public Listing + Optional Password) */}
      <ModalDialog
        open={createRoomOpen}
        onClose={() => setCreateRoomOpen(false)}
        title="建立即時同步房"
        subtitle="可自由決定是否出現在公開同步房清單，以及是否設定進房密碼。"
      >
        <form onSubmit={handleConfirmCreateRoom} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#9DA6B8]">
              房主暱稱（顯示於房間清單）
            </label>
            <input
              type="text"
              value={createHostName}
              maxLength={14}
              onChange={(e) => setCreateHostName(e.target.value)}
              placeholder="例如：小凱"
              className="w-full rounded-xl bg-[#141923] border border-white/15 focus:border-[#D8B46C] focus:outline-none px-3.5 py-2.5 text-sm text-[#EDEAE3]"
            />
          </div>

          <label className="flex items-center justify-between gap-3 rounded-2xl bg-[#141923]/80 border border-white/10 p-3 cursor-pointer">
            <div>
              <span className="text-sm text-[#EDEAE3] block">
                顯示於「線上同步房清單」
              </span>
              <span className="text-xs text-[#9DA6B8]">
                開啟後朋友免掃碼也能直接從清單看到並點擊進入
              </span>
            </div>
            <input
              type="checkbox"
              checked={createIsPublic}
              onChange={(e) => setCreateIsPublic(e.target.checked)}
              className="w-5 h-5 accent-[#7FB3A8] shrink-0 cursor-pointer"
            />
          </label>

          <div className="rounded-2xl bg-[#141923]/80 border border-white/10 p-3 space-y-3">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <span className="text-sm text-[#EDEAE3] block">
                  設定進房密碼
                </span>
                <span className="text-xs text-[#9DA6B8]">
                  開啟後其他人必須輸入正確密碼才能進房並解密照片
                </span>
              </div>
              <input
                type="checkbox"
                checked={createUsePassword}
                onChange={(e) => setCreateUsePassword(e.target.checked)}
                className="w-5 h-5 accent-[#D8B46C] shrink-0 cursor-pointer"
              />
            </label>

            {createUsePassword && (
              <input
                type="text"
                value={createPassword}
                maxLength={16}
                required
                onChange={(e) => setCreatePassword(e.target.value)}
                placeholder="輸入房間密碼（如 1234 或英文詞）"
                className="w-full rounded-xl bg-[#1D2432] border border-[#D8B46C]/45 focus:border-[#D8B46C] focus:outline-none px-3.5 py-2.5 text-sm text-[#EDEAE3]"
              />
            )}
          </div>

          <button
            type="submit"
            disabled={createUsePassword && createPassword.trim().length === 0}
            className="w-full py-3 rounded-2xl bg-[#D8B46C] hover:bg-[#e1c07d] disabled:opacity-40 text-[#141923] font-semibold text-sm transition-colors cursor-pointer"
          >
            建立同步房
          </button>
        </form>
      </ModalDialog>

      {/* Enter Password Modal for Locked Rooms */}
      <ModalDialog
        open={Boolean(pendingLockedRoom)}
        onClose={() => {
          setPendingLockedRoom(null);
          setPasswordInput('');
          setPasswordError('');
          roomSync.dismissPasswordPrompt();
        }}
        title="此同步房需要密碼"
        subtitle={
          pendingLockedRoom
            ? `房間 ${pendingLockedRoom.roomCode}${
                pendingLockedRoom.hostName
                  ? `（${pendingLockedRoom.hostName}）`
                  : ''
              } 已設定密碼保護，請輸入房主提供的密碼。`
            : undefined
        }
      >
        <form onSubmit={handleSubmitRoomPassword} className="space-y-4">
          <div className="space-y-1.5">
            <input
              type="password"
              value={passwordInput}
              maxLength={16}
              autoFocus
              onChange={(e) => {
                setPasswordInput(e.target.value);
                setPasswordError('');
              }}
              placeholder="輸入進房密碼"
              className="w-full rounded-xl bg-[#141923] border border-white/15 focus:border-[#D8B46C] focus:outline-none px-3.5 py-2.5 text-sm text-[#EDEAE3]"
            />
            {passwordError && (
              <p className="text-xs text-[#E6B09F]">{passwordError}</p>
            )}
          </div>
          <button
            type="submit"
            disabled={passwordInput.trim().length === 0}
            className="w-full py-3 rounded-2xl bg-[#D8B46C] hover:bg-[#e1c07d] disabled:opacity-40 text-[#141923] font-semibold text-sm transition-colors cursor-pointer"
          >
            驗證並進入房間
          </button>
        </form>
      </ModalDialog>

      {/* Photo Lightbox */}
      <ModalDialog
        open={Boolean(lightboxSrc)}
        onClose={() => setLightboxSrc(null)}
        title="照片檢視"
      >
        {lightboxSrc && (
          <img
            src={lightboxSrc}
            alt="放大檢視照片"
            className="w-full h-auto rounded-2xl max-h-[65dvh] object-contain mx-auto"
          />
        )}
      </ModalDialog>
    </div>
  );
}
