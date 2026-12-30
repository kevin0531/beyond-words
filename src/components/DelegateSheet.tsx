import { Player } from '../types/game';
import { ModalDialog } from './ModalDialog';

interface DelegateSheetProps {
  open: boolean;
  onClose: () => void;
  players: Player[];
  currentAnsweringPlayerId: string | undefined;
  onSelectPlayer: (playerId: string) => void;
}

export function DelegateSheet({
  open,
  onClose,
  players,
  currentAnsweringPlayerId,
  onSelectPlayer,
}: DelegateSheetProps) {
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="請另一位旅人代答"
      subtitle="還沒準備好回答這題沒關係，邀請現場一位朋友代替你分享（下一輪順位不會被打亂）。"
    >
      <div className="space-y-2">
        {players.map((player) => {
          const isCurrent = player.id === currentAnsweringPlayerId;
          return (
            <button
              key={player.id}
              type="button"
              onClick={() => {
                onSelectPlayer(player.id);
                onClose();
              }}
              className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl border text-left transition-colors cursor-pointer ${
                isCurrent
                  ? 'border-[#D8B46C] bg-[#D8B46C]/15 text-[#EDEAE3]'
                  : 'border-white/10 bg-[#141923]/80 hover:bg-white/10 text-[#EDEAE3]'
              }`}
            >
              <span className="flex items-center gap-2.5 text-sm font-medium">
                <span
                  className="w-3 h-3 rounded-full"
                  style={{ backgroundColor: player.color }}
                />
                {player.name}
              </span>
              <span className="text-xs text-[#9DA6B8]">
                {isCurrent ? '目前回答者' : '請他代答'}
              </span>
            </button>
          );
        })}
      </div>
    </ModalDialog>
  );
}
