import { EarOff } from 'lucide-react';
import { GameSettings } from '../types/game';
import { ModalDialog } from './ModalDialog';

interface HomeSettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: GameSettings;
  onUpdateSettings: (settings: Partial<GameSettings>) => void;
}

export function HomeSettingsModal({
  open,
  onClose,
  settings,
  onUpdateSettings,
}: HomeSettingsModalProps) {
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="偏好設定"
      subtitle="調整無障礙題庫過濾與互動體驗，設定會自動記憶於此裝置。"
    >
      <div className="space-y-4">
        <label className="flex items-start justify-between gap-3 rounded-2xl bg-[#141923]/85 border border-[#7FB3A8]/35 p-3.5 cursor-pointer">
          <div className="flex items-start gap-2.5">
            <EarOff className="w-4 h-4 text-[#7FB3A8] shrink-0 mt-0.5" />
            <div>
              <span className="text-sm font-medium text-[#EDEAE3] block">
                聽障友善：避開聲音與音樂提問
              </span>
              <span className="text-xs text-[#9DA6B8] leading-relaxed block mt-0.5">
                預設開啟。自動過濾心理卡牌與每日生活主題中涉及歌曲、旋律、背景音與聽覺的題目。
              </span>
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.avoidAudioPrompts}
            onChange={(e) =>
              onUpdateSettings({ avoidAudioPrompts: e.target.checked })
            }
            className="w-5 h-5 accent-[#7FB3A8] shrink-0 mt-0.5 cursor-pointer"
          />
        </label>

        <label className="flex items-center justify-between gap-3 cursor-pointer">
          <div>
            <span className="text-sm text-[#EDEAE3] block">
              開場安全空間儀式
            </span>
            <span className="text-xs text-[#9DA6B8]">
              開始心理卡牌前顯示 10 秒靜心呼吸引導
            </span>
          </div>
          <input
            type="checkbox"
            checked={settings.ritualEnabled}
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
            checked={settings.timerEnabled}
            onChange={(e) =>
              onUpdateSettings({ timerEnabled: e.target.checked })
            }
            className="w-5 h-5 accent-[#D8B46C] cursor-pointer"
          />
        </label>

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
            checked={settings.hapticsEnabled}
            onChange={(e) =>
              onUpdateSettings({ hapticsEnabled: e.target.checked })
            }
            className="w-5 h-5 accent-[#D8B46C] cursor-pointer"
          />
        </label>

        <p className="pt-3 border-t border-white/10 text-center text-[11px] text-[#9DA6B8]/45 tracking-wide">
          Vibe coded by 小凱 (2026)
        </p>
      </div>
    </ModalDialog>
  );
}
