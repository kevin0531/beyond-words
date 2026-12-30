import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Plus, RefreshCw, Unplug } from 'lucide-react';
import { TIER_META } from '../data/deck';
import { GameSettings, GameState } from '../types/game';
import { SessionMode, SyncStatus } from '../sync/transport';
import { ModalDialog } from './ModalDialog';

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  state: GameState;
  mode: SessionMode;
  roomCode: string | null;
  syncStatus: SyncStatus;
  syncDetail: string;
  onUpdateSettings: (settings: Partial<GameSettings>) => void;
  onOpenCustomCard: () => void;
  onResetCurrentTier: () => void;
  onConvertToLocal: () => void;
  onLeaveSession: () => void;
}

export function SettingsDrawer({
  open,
  onClose,
  state,
  mode,
  roomCode,
  syncStatus,
  syncDetail,
  onUpdateSettings,
  onOpenCustomCard,
  onResetCurrentTier,
  onConvertToLocal,
  onLeaveSession,
}: SettingsDrawerProps) {
  const [qrUrl, setQrUrl] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !roomCode) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${roomCode}`;
    void QRCode.toDataURL(url, {
      width: 180,
      margin: 2,
      color: { dark: '#141923', light: '#F6F2EB' },
    })
      .then(setQrUrl)
      .catch(() => setQrUrl(''));
  }, [open, roomCode]);

  const handleCopy = async () => {
    if (!roomCode) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${roomCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore
    }
  };

  const canModifyRoomSettings = mode === 'local' || mode === 'host';
  const currentMeta = TIER_META[state.currentTier];

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="牌桌設定與玩法指南"
      subtitle="隨時調整對話節奏、新增私房題目或邀請朋友加入同步房間。"
    >
      <div className="space-y-5">
        {/* Sync Room Invite Box */}
        {roomCode && (
          <div className="rounded-2xl bg-[#141923] border border-white/10 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-[#9DA6B8]">同步房間代碼</p>
                <p className="font-serif-card text-xl font-semibold tracking-[0.18em] text-[#D8B46C]">
                  {roomCode}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs bg-white/10 hover:bg-white/15 text-[#EDEAE3] cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#7FB3A8]" />
                    已複製
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    複製連結
                  </>
                )}
              </button>
            </div>
            {qrUrl && (
              <div className="flex justify-center">
                <img
                  src={qrUrl}
                  alt={`房間 ${roomCode} QR Code`}
                  className="w-32 h-32 rounded-xl"
                />
              </div>
            )}
            <p className="text-[11px] text-[#9DA6B8]">
              連線狀態：{syncDetail || syncStatus}
            </p>
            <button
              type="button"
              onClick={() => {
                onConvertToLocal();
                onClose();
              }}
              className="w-full py-2 rounded-xl text-xs bg-white/5 hover:bg-white/10 text-[#EDEAE3] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Unplug className="w-3.5 h-3.5" />
              訊號不穩？轉為單機同屏接續本局
            </button>
          </div>
        )}

        {/* Settings Toggles */}
        <div className="space-y-3">
          {canModifyRoomSettings && (
            <>
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <span className="text-sm text-[#EDEAE3] block">
                    遠端留言共讀模式
                  </span>
                  <span className="text-xs text-[#9DA6B8]">
                    每輪每人需回覆留言並點選「已看完」才解鎖下一輪
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={state.settings.remoteReplyMode}
                  onChange={(e) =>
                    onUpdateSettings({ remoteReplyMode: e.target.checked })
                  }
                  className="w-5 h-5 accent-[#D8B46C] cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <span className="text-sm text-[#EDEAE3] block">
                    聽障友善：避開聲音與音樂提問
                  </span>
                  <span className="text-xs text-[#9DA6B8]">
                    抽牌與換牌時自動跳過音樂、歌曲、聲音相關題目
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={state.settings.avoidAudioPrompts}
                  onChange={(e) =>
                    onUpdateSettings({ avoidAudioPrompts: e.target.checked })
                  }
                  className="w-5 h-5 accent-[#7FB3A8] cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <span className="text-sm text-[#EDEAE3] block">
                    溫柔計時光條（{state.settings.timerMinutes} 分鐘）
                  </span>
                  <span className="text-xs text-[#9DA6B8]">
                    時間到僅柔和提示，不打斷深度對話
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

              {mode === 'host' && (
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <span className="text-sm text-[#EDEAE3] block">
                      開放全員協助操作翻牌
                    </span>
                    <span className="text-xs text-[#9DA6B8]">
                      關閉時僅當前回合玩家與房主可翻牌與換下一位
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={state.settings.allowAnyoneControl}
                    onChange={(e) =>
                      onUpdateSettings({ allowAnyoneControl: e.target.checked })
                    }
                    className="w-5 h-5 accent-[#D8B46C] cursor-pointer"
                  />
                </label>
              )}
            </>
          )}

          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <span className="text-sm text-[#EDEAE3] block">
                翻牌輕微震動回饋
              </span>
              <span className="text-xs text-[#9DA6B8]">
                行動裝置支援時提供細緻觸覺回饋
              </span>
            </div>
            <input
              type="checkbox"
              checked={state.settings.hapticsEnabled}
              onChange={(e) =>
                onUpdateSettings({ hapticsEnabled: e.target.checked })
              }
              className="w-5 h-5 accent-[#D8B46C] cursor-pointer"
            />
          </label>
        </div>

        {/* Deck Actions */}
        <div className="grid grid-cols-2 gap-2 pt-3 border-t border-white/10">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenCustomCard();
            }}
            className="py-2.5 px-3 rounded-xl text-xs font-medium bg-white/10 hover:bg-white/15 text-[#EDEAE3] flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            新增私房題目
          </button>
          {canModifyRoomSettings && (
            <button
              type="button"
              onClick={() => {
                onResetCurrentTier();
                onClose();
              }}
              className="py-2.5 px-3 rounded-xl text-xs font-medium bg-white/10 hover:bg-white/15 text-[#EDEAE3] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              重洗「{currentMeta.shortLabel}」
            </button>
          )}
        </div>

        {/* Quick Rules Guide */}
        <div className="rounded-2xl bg-[#141923]/70 p-3.5 text-xs text-[#9DA6B8] space-y-1.5 leading-relaxed">
          <p className="text-[#EDEAE3] font-medium">玩法小提醒</p>
          <p>
            1. 建議從「破冰」或「★ 初見」開始，待氣氛升溫後再自由切換至「★★ 共鳴」、「★★★ 深潛」與「回望」。
          </p>
          <p>
            2. 若抽到當下不想聊的題目，可隨時按「換一張」或「請人代答」，保護彼此的心理舒適圈。
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            onLeaveSession();
            onClose();
          }}
          className="w-full py-2.5 rounded-xl text-xs text-[#C88A78] hover:bg-[#C88A78]/10 transition-colors cursor-pointer"
        >
          回到首頁（結束本次牌局）
        </button>
      </div>
    </ModalDialog>
  );
}
