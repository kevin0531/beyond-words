import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  CalendarHeart,
  Camera,
  Check,
  Copy,
  MessageSquareHeart,
  Plus,
  QrCode,
  RotateCcw,
  Settings,
  Sparkles,
  Trash2,
  Users,
  Wifi,
} from 'lucide-react';
import { DailyTopicKind, GameSettings, GameState } from '../types/game';
import {
  normalizeRoomCode,
  SessionMode,
  SyncStatus,
} from '../sync/transport';
import { DailyLifeScreen } from './DailyLifeScreen';
import { HomeSettingsModal } from './HomeSettingsModal';

interface LobbyScreenProps {
  state: GameState;
  mode: SessionMode;
  roomCode: string | null;
  syncStatus: SyncStatus;
  syncDetail: string;
  savedSession: GameState | null;
  initialJoinCode: string;
  initialDailyRoomCode: string;
  initialDailyKind: DailyTopicKind;
  onStartLocal: (names: string[], settings: Partial<GameSettings>) => void;
  onResumeLocal: () => void;
  onDiscardSaved: () => void;
  onCreateRoom: (hostName: string, settings: Partial<GameSettings>) => void;
  onJoinRoom: (code: string, guestName: string) => void;
  onStartRoom: (settings: Partial<GameSettings>) => void;
  onLeaveRoom: () => void;
  onUpdateSettings: (settings: Partial<GameSettings>) => void;
}

const DEFAULT_PRESETS: { label: string; names: string[] }[] = [
  { label: '2 人對談', names: ['旅人 A', '旅人 B'] },
  { label: '3 人小聚', names: ['旅人 A', '旅人 B', '旅人 C'] },
  { label: '4 人派對', names: ['旅人 A', '旅人 B', '旅人 C', '旅人 D'] },
];

export function LobbyScreen({
  state,
  mode,
  roomCode,
  syncStatus,
  syncDetail,
  savedSession,
  initialJoinCode,
  initialDailyRoomCode,
  initialDailyKind,
  onStartLocal,
  onResumeLocal,
  onDiscardSaved,
  onCreateRoom,
  onJoinRoom,
  onStartRoom,
  onLeaveRoom,
  onUpdateSettings,
}: LobbyScreenProps) {
  // Default homepage is Daily Photo mode unless joining via room or dailyRoom invite link
  const [activeTab, setActiveTab] = useState<'photo' | 'daily' | 'local' | 'room'>(
    () => {
      if (initialJoinCode || mode !== 'local') return 'room';
      if (initialDailyRoomCode) {
        return initialDailyKind === 'life' ? 'daily' : 'photo';
      }
      return 'photo';
    }
  );
  const [roomSubTab, setRoomSubTab] = useState<'create' | 'join'>(() =>
    initialJoinCode ? 'join' : 'create'
  );
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);

  // Local mode setup
  const [localNames, setLocalNames] = useState<string[]>(['旅人 A', '旅人 B']);

  // Sync room setup
  const [hostName, setHostName] = useState<string>('');
  const [remoteReplyMode, setRemoteReplyMode] = useState<boolean>(true);
  const [joinCode, setJoinCode] = useState<string>(initialJoinCode);
  const [guestName, setGuestName] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    if (mode !== 'host' || !roomCode) {
      setQrDataUrl('');
      return;
    }
    const url = `${window.location.origin}${window.location.pathname}?room=${roomCode}`;
    void QRCode.toDataURL(url, {
      width: 240,
      margin: 2,
      color: {
        dark: '#141923',
        light: '#F6F2EB',
      },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [mode, roomCode]);

  const handleNameChange = (idx: number, value: string) => {
    setLocalNames((prev) => prev.map((n, i) => (i === idx ? value : n)));
  };

  const handleAddPlayer = () => {
    if (localNames.length >= 8) return;
    setLocalNames((prev) => [
      ...prev,
      `旅人 ${String.fromCharCode(65 + prev.length)}`,
    ]);
  };

  const handleRemovePlayer = (idx: number) => {
    if (localNames.length <= 2) return;
    setLocalNames((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleStartLocalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = localNames
      .map((n, i) => n.trim() || `旅人 ${i + 1}`)
      .slice(0, 8);
    onStartLocal(cleaned, {
      ritualEnabled: state.settings.ritualEnabled,
      timerEnabled: state.settings.timerEnabled,
      remoteReplyMode: false,
      avoidAudioPrompts: state.settings.avoidAudioPrompts,
    });
  };

  const handleCopyInvite = async () => {
    if (!roomCode) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${roomCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore
    }
  };

  const inActiveRoomLobby =
    (mode === 'host' || mode === 'guest') && Boolean(roomCode);

  return (
    <main className="min-h-[100dvh] flex flex-col items-center px-4 py-5 sm:py-7">
      <div className="w-full max-w-[460px] space-y-5">
        {/* Compact Brand Header + Settings Button */}
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="inline-flex items-center justify-center w-10 h-10 rounded-2xl bg-[#1D2432] border border-[#D8B46C]/35 shadow-md shrink-0">
              <Sparkles className="w-4 h-4 text-[#D8B46C]" />
            </div>
            <div className="min-w-0">
              <h1 className="font-serif-card text-xl font-semibold tracking-wider text-[#EDEAE3] leading-tight">
                言之外
              </h1>
              <p className="text-[11px] text-[#9DA6B8] truncate">
                每日生活微光與深度對話卡牌
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="開啟偏好設定"
            className="shrink-0 w-10 h-10 rounded-full bg-[#1D2432] border border-white/10 flex items-center justify-center text-[#9DA6B8] hover:text-[#EDEAE3] hover:bg-white/10 transition-colors cursor-pointer"
          >
            <Settings className="w-4 h-4" />
          </button>
        </header>

        {/* Resume Saved Local Session Banner */}
        {savedSession &&
          !inActiveRoomLobby &&
          activeTab !== 'daily' &&
          activeTab !== 'photo' && (
          <div className="rounded-2xl bg-[#1D2432] border border-[#D8B46C]/30 p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#D8B46C]">
                發現上次未結束的單機牌局
              </p>
              <p className="text-xs text-[#9DA6B8] truncate mt-0.5">
                {savedSession.players.map((p) => p.name).join('、')}（已聊{' '}
                {savedSession.totalCardsDiscussed} 張）
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onResumeLocal}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium bg-[#D8B46C] text-[#141923] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                續玩
              </button>
              <button
                type="button"
                onClick={onDiscardSaved}
                aria-label="清除上次牌局"
                className="p-1.5 rounded-xl text-[#9DA6B8] hover:text-[#EDEAE3] hover:bg-white/10 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Mode Switcher Tabs (Daily Photo default + Daily Life + Card Game modes) */}
        {!inActiveRoomLobby && (
          <div
            role="tablist"
            aria-label="選擇遊玩模式"
            className="grid grid-cols-4 p-1 rounded-2xl bg-[#1D2432] border border-white/10 gap-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'photo'}
              onClick={() => setActiveTab('photo')}
              className={`py-2 px-1 rounded-xl text-[11px] font-medium flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                activeTab === 'photo'
                  ? 'bg-[#F6F2EB] text-[#141923]'
                  : 'text-[#9DA6B8] hover:text-[#EDEAE3]'
              }`}
            >
              <Camera className="w-4 h-4 shrink-0" />
              <span>每日拍照</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'daily'}
              onClick={() => setActiveTab('daily')}
              className={`py-2 px-1 rounded-xl text-[11px] font-medium flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                activeTab === 'daily'
                  ? 'bg-[#F6F2EB] text-[#141923]'
                  : 'text-[#9DA6B8] hover:text-[#EDEAE3]'
              }`}
            >
              <CalendarHeart className="w-4 h-4 shrink-0" />
              <span>每日主題</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'local'}
              onClick={() => setActiveTab('local')}
              className={`py-2 px-1 rounded-xl text-[11px] font-medium flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                activeTab === 'local'
                  ? 'bg-[#F6F2EB] text-[#141923]'
                  : 'text-[#9DA6B8] hover:text-[#EDEAE3]'
              }`}
            >
              <Users className="w-4 h-4 shrink-0" />
              <span>單機同屏</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'room'}
              onClick={() => setActiveTab('room')}
              className={`py-2 px-1 rounded-xl text-[11px] font-medium flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                activeTab === 'room'
                  ? 'bg-[#F6F2EB] text-[#141923]'
                  : 'text-[#9DA6B8] hover:text-[#EDEAE3]'
              }`}
            >
              <Wifi className="w-4 h-4 shrink-0" />
              <span>多機同步</span>
            </button>
          </div>
        )}

        {/* TAB 1 (DEFAULT): DAILY LIFE JOURNAL */}
        {!inActiveRoomLobby && activeTab === 'daily' && (
          <DailyLifeScreen
            kind="life"
            avoidAudioPrompts={state.settings.avoidAudioPrompts}
            initialRoomCode={
              initialDailyKind === 'life' ? initialDailyRoomCode : ''
            }
          />
        )}

        {/* TAB 2: DAILY EASY PHOTO SNAP */}
        {!inActiveRoomLobby && activeTab === 'photo' && (
          <DailyLifeScreen
            kind="photo"
            avoidAudioPrompts={state.settings.avoidAudioPrompts}
            initialRoomCode={
              initialDailyKind === 'photo' ? initialDailyRoomCode : ''
            }
          />
        )}

        {/* TAB 2: LOCAL PASS-AND-PLAY */}
        {!inActiveRoomLobby && activeTab === 'local' && (
          <form
            onSubmit={handleStartLocalSubmit}
            className="rounded-3xl bg-[#1D2432]/90 border border-white/10 p-5 space-y-5"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-sm font-medium text-[#EDEAE3]">
                  參與玩家（2～8 人）
                </label>
                <div className="flex items-center gap-1.5">
                  {DEFAULT_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setLocalNames([...preset.names])}
                      className="px-2.5 py-1 rounded-full text-[11px] bg-white/[0.06] hover:bg-white/12 text-[#9DA6B8] hover:text-[#EDEAE3] transition-colors cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                {localNames.map((name, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <span className="w-6 text-center text-xs text-[#9DA6B8] tabular-nums">
                      {idx + 1}
                    </span>
                    <input
                      type="text"
                      value={name}
                      maxLength={14}
                      onChange={(e) => handleNameChange(idx, e.target.value)}
                      placeholder={`玩家 ${idx + 1} 暱稱`}
                      className="flex-1 rounded-xl bg-[#141923] border border-white/12 focus:border-[#D8B46C] focus:outline-none px-3.5 py-2.5 text-sm text-[#EDEAE3]"
                    />
                    {localNames.length > 2 && (
                      <button
                        type="button"
                        onClick={() => handleRemovePlayer(idx)}
                        aria-label={`移除玩家 ${idx + 1}`}
                        className="p-2 rounded-xl text-[#9DA6B8] hover:text-[#C88A78] hover:bg-white/5 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {localNames.length < 8 && (
                <button
                  type="button"
                  onClick={handleAddPlayer}
                  className="w-full py-2 rounded-xl border border-dashed border-white/15 hover:border-white/30 text-xs text-[#9DA6B8] hover:text-[#EDEAE3] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  新增一位玩家
                </button>
              )}
            </div>

            {/* Session Options */}
            <div className="space-y-2.5 pt-3 border-t border-white/10">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <span className="text-sm text-[#EDEAE3] block">
                    開場安全空間儀式
                  </span>
                  <span className="text-xs text-[#9DA6B8]">
                    用 10 秒靜心呼吸引導，建立不評判的對話氛圍
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={state.settings.ritualEnabled}
                  onChange={(e) =>
                    onUpdateSettings({ ritualEnabled: e.target.checked })
                  }
                  className="w-5 h-5 accent-[#D8B46C] cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <span className="text-sm text-[#EDEAE3] block">
                    5 分鐘溫柔計時光條
                  </span>
                  <span className="text-xs text-[#9DA6B8]">
                    不響鬧鈴，時間到僅柔和提示節奏
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={state.settings.timerEnabled}
                  onChange={(e) =>
                    onUpdateSettings({ timerEnabled: e.target.checked })
                  }
                  className="w-5 h-5 accent-[#D8B46C] cursor-pointer"
                />
              </label>
            </div>

            <button
              type="submit"
              className="w-full py-3.5 rounded-2xl bg-[#D8B46C] hover:bg-[#e1c07d] active:scale-[0.99] text-[#141923] font-semibold text-base transition-all cursor-pointer"
            >
              開始今晚的對話
            </button>
          </form>
        )}

        {/* TAB 3: MULTI-DEVICE SYNC ROOM (SETUP) */}
        {!inActiveRoomLobby && activeTab === 'room' && (
          <div className="rounded-3xl bg-[#1D2432]/90 border border-white/10 p-5 space-y-5">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRoomSubTab('create')}
                className={`py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                  roomSubTab === 'create'
                    ? 'border-[#D8B46C] bg-[#D8B46C]/15 text-[#EDEAE3]'
                    : 'border-white/10 text-[#9DA6B8] hover:text-[#EDEAE3]'
                }`}
              >
                建立同步房間
              </button>
              <button
                type="button"
                onClick={() => setRoomSubTab('join')}
                className={`py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                  roomSubTab === 'join'
                    ? 'border-[#D8B46C] bg-[#D8B46C]/15 text-[#EDEAE3]'
                    : 'border-white/10 text-[#9DA6B8] hover:text-[#EDEAE3]'
                }`}
              >
                輸入房號加入
              </button>
            </div>

            {roomSubTab === 'create' ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onCreateRoom(hostName.trim() || '房主', {
                    ritualEnabled: state.settings.ritualEnabled,
                    timerEnabled: state.settings.timerEnabled,
                    remoteReplyMode,
                    avoidAudioPrompts: state.settings.avoidAudioPrompts,
                  });
                }}
                className="space-y-4"
              >
                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-[#EDEAE3]">
                    你的暱稱（房主）
                  </label>
                  <input
                    type="text"
                    value={hostName}
                    maxLength={14}
                    onChange={(e) => setHostName(e.target.value)}
                    placeholder="輸入你的名字，例如：小語"
                    className="w-full rounded-xl bg-[#141923] border border-white/12 focus:border-[#D8B46C] focus:outline-none px-3.5 py-2.5 text-sm text-[#EDEAE3]"
                  />
                </div>

                <label className="flex items-start justify-between gap-3 rounded-2xl bg-[#141923]/90 border border-[#D8B46C]/35 p-3.5 cursor-pointer">
                  <div className="space-y-1">
                    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[#EDEAE3]">
                      <MessageSquareHeart className="w-4 h-4 text-[#D8B46C]" />
                      遠端留言共讀模式
                    </span>
                    <p className="text-xs text-[#9DA6B8] leading-relaxed">
                      適合異地各自拿手機同玩：每輪每人可在卡牌下方留言與傳圖，全員回覆並點選「我已看完」後才解鎖下一輪。
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={remoteReplyMode}
                    onChange={(e) => setRemoteReplyMode(e.target.checked)}
                    className="w-5 h-5 mt-0.5 accent-[#D8B46C] shrink-0 cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="text-xs text-[#9DA6B8]">
                    開啟開場安全空間儀式
                  </span>
                  <input
                    type="checkbox"
                    checked={state.settings.ritualEnabled}
                    onChange={(e) =>
                      onUpdateSettings({ ritualEnabled: e.target.checked })
                    }
                    className="w-4 h-4 accent-[#D8B46C] cursor-pointer"
                  />
                </label>

                <button
                  type="submit"
                  className="w-full py-3.5 rounded-2xl bg-[#D8B46C] hover:bg-[#e1c07d] text-[#141923] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <QrCode className="w-4 h-4" />
                  產生房號與 QR Code
                </button>
              </form>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onJoinRoom(joinCode, guestName.trim() || '旅人');
                }}
                className="space-y-4"
              >
                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-[#EDEAE3]">
                    6 碼房間代碼
                  </label>
                  <input
                    type="text"
                    value={joinCode}
                    maxLength={6}
                    onChange={(e) =>
                      setJoinCode(normalizeRoomCode(e.target.value))
                    }
                    placeholder="例如：K7M9P2"
                    className="w-full rounded-xl bg-[#141923] border border-white/12 focus:border-[#D8B46C] focus:outline-none px-3.5 py-2.5 text-base tracking-[0.25em] uppercase text-[#EDEAE3]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-[#EDEAE3]">
                    你的暱稱
                  </label>
                  <input
                    type="text"
                    value={guestName}
                    maxLength={14}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="輸入你的名字，例如：阿凱"
                    className="w-full rounded-xl bg-[#141923] border border-white/12 focus:border-[#D8B46C] focus:outline-none px-3.5 py-2.5 text-sm text-[#EDEAE3]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={normalizeRoomCode(joinCode).length < 4}
                  className="w-full py-3.5 rounded-2xl bg-[#D8B46C] hover:bg-[#e1c07d] disabled:opacity-40 text-[#141923] font-semibold text-sm transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  加入同步房間
                </button>
              </form>
            )}
          </div>
        )}

        {/* ACTIVE SYNC ROOM WAITING LOBBY */}
        {inActiveRoomLobby && roomCode && (
          <div className="rounded-3xl bg-[#1D2432]/95 border border-white/10 p-5 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-xs text-[#9DA6B8]">同步房間代碼</span>
                <p className="font-serif-card text-2xl font-semibold tracking-[0.18em] text-[#D8B46C] mt-0.5">
                  {roomCode}
                </p>
              </div>
              <div className="flex flex-col items-end gap-1">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium ${
                    syncStatus === 'connected'
                      ? 'bg-[#7FB3A8]/20 text-[#7FB3A8]'
                      : syncStatus === 'error' || syncStatus === 'disconnected'
                        ? 'bg-[#C88A78]/20 text-[#C88A78]'
                        : 'bg-white/10 text-[#9DA6B8]'
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-current" />
                  {syncStatus === 'connected'
                    ? '已連線'
                    : syncStatus === 'connecting'
                      ? '連線中'
                      : syncStatus === 'reconnecting'
                        ? '重連中'
                        : '連線異常'}
                </span>
                {state.settings.remoteReplyMode && (
                  <span className="text-[11px] text-[#D8B46C]">
                    遠端留言共讀模式
                  </span>
                )}
              </div>
            </div>

            {syncDetail && (
              <p className="text-xs text-[#9DA6B8] bg-[#141923]/70 rounded-xl px-3 py-2">
                {syncDetail}
              </p>
            )}

            {mode === 'host' && qrDataUrl && (
              <div className="flex flex-col items-center gap-3 bg-[#141923]/80 rounded-2xl p-4 border border-white/10">
                <img
                  src={qrDataUrl}
                  alt={`房間 ${roomCode} 邀請 QR Code`}
                  className="w-40 h-40 rounded-xl"
                />
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-white/10 hover:bg-white/15 text-[#EDEAE3] transition-colors cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#7FB3A8]" />
                      已複製邀請連結
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      複製房間邀請連結
                    </>
                  )}
                </button>
              </div>
            )}

            {/* Room Players List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-[#9DA6B8]">
                <span>已進入房間的玩家（{state.players.length}/8）</span>
                <span>最多 8 人</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {state.players.map((p) => (
                  <span
                    key={p.id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs bg-[#141923] border border-white/10 text-[#EDEAE3]"
                  >
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: p.color }}
                    />
                    {p.name}
                    {p.isHost && (
                      <span className="text-[10px] text-[#D8B46C]">房主</span>
                    )}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={onLeaveRoom}
                className="px-4 py-3 rounded-2xl text-sm text-[#9DA6B8] hover:text-[#EDEAE3] bg-white/5 hover:bg-white/10 transition-colors cursor-pointer"
              >
                離開
              </button>
              {mode === 'host' ? (
                <button
                  type="button"
                  onClick={() =>
                    onStartRoom({
                      ritualEnabled: state.settings.ritualEnabled,
                      timerEnabled: state.settings.timerEnabled,
                      remoteReplyMode,
                      avoidAudioPrompts: state.settings.avoidAudioPrompts,
                    })
                  }
                  className="flex-1 py-3 rounded-2xl bg-[#D8B46C] hover:bg-[#e1c07d] text-[#141923] font-semibold text-sm transition-colors cursor-pointer"
                >
                  開始今晚的對話（{state.players.length} 人）
                </button>
              ) : (
                <div className="flex-1 py-3 px-4 rounded-2xl bg-white/5 text-center text-xs text-[#9DA6B8]">
                  等待房主按下開始…
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Subtle low-key credit footer */}
      <footer className="mt-auto pt-8 pb-2 text-center">
        <p className="text-[11px] text-[#9DA6B8]/35 tracking-wide select-none">
          Vibe coded by 小凱 (2026)
        </p>
      </footer>

      {/* Home Preferences Modal (Deaf-friendly filter lives here, enabled by default) */}
      <HomeSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={state.settings}
        onUpdateSettings={onUpdateSettings}
      />
    </main>
  );
}
