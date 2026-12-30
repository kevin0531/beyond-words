import { useState } from 'react';
import {
  ArrowRight,
  Flag,
  Lock,
  RefreshCw,
  RotateCw,
  Settings,
  Sparkles,
  UserCheck,
  Users,
  Wifi,
} from 'lucide-react';
import { getCardById, TIER_META } from '../data/deck';
import {
  getAvailableCardsForTier,
  getCurrentPlayer,
  getRoundGateStatus,
  shouldSuggestTierUp,
} from '../engine/gameReducer';
import { useGentleTimer } from '../hooks/useGentleTimer';
import { useHaptics } from '../hooks/useHaptics';
import { useWakeLock } from '../hooks/useWakeLock';
import { SessionMode, SyncStatus } from '../sync/transport';
import {
  CardTier,
  GameAction,
  GameState,
  TIER_ORDER,
} from '../types/game';
import { CustomCardModal } from './CustomCardModal';
import { DelegateSheet } from './DelegateSheet';
import { FlipCard } from './FlipCard';
import { RemoteReplyPanel } from './RemoteReplyPanel';
import { SettingsDrawer } from './SettingsDrawer';

interface TableScreenProps {
  state: GameState;
  mode: SessionMode;
  roomCode: string | null;
  syncStatus: SyncStatus;
  syncDetail: string;
  localPlayerId: string | null;
  canControlTurn: boolean;
  dispatch: (action: GameAction) => void;
  onConvertToLocal: () => void;
  onLeaveSession: () => void;
}

export function TableScreen({
  state,
  mode,
  roomCode,
  syncStatus,
  syncDetail,
  localPlayerId,
  canControlTurn,
  dispatch,
  onConvertToLocal,
  onLeaveSession,
}: TableScreenProps) {
  const [rotated180, setRotated180] = useState(false);
  const [delegateOpen, setDelegateOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [customCardOpen, setCustomCardOpen] = useState(false);

  useWakeLock(true);
  const { tap } = useHaptics(state.settings.hapticsEnabled);

  const currentPlayer = getCurrentPlayer(state);
  const activeCard = state.activeCard;
  const currentCard = activeCard
    ? getCardById(activeCard.cardId, state.customCards)
    : undefined;
  const answeringPlayer = activeCard
    ? state.players.find((p) => p.id === activeCard.answeringPlayerId)
    : currentPlayer;

  const isFlipped = Boolean(activeCard?.isFlipped && currentCard);
  const isSaved = Boolean(
    activeCard && state.savedCardIds.includes(activeCard.cardId)
  );
  const remainingInCurrentTier = getAvailableCardsForTier(
    state,
    state.currentTier
  ).length;

  const timer = useGentleTimer(
    activeCard?.startedAt ?? null,
    state.settings.timerEnabled && isFlipped,
    state.settings.timerMinutes
  );

  const gate = getRoundGateStatus(state);
  const suggestedNextTier = !isFlipped ? shouldSuggestTierUp(state) : null;

  const handleFlip = () => {
    if (!canControlTurn) return;
    tap(15);
    dispatch({ type: 'FLIP_CARD' });
  };

  const handleSwap = () => {
    if (!canControlTurn || !isFlipped) return;
    tap([10, 25, 10]);
    dispatch({ type: 'SWAP_CARD' });
  };

  const handleNextTurn = () => {
    if (!canControlTurn || !gate.canAdvanceTurn) return;
    tap(12);
    dispatch({ type: 'NEXT_TURN' });
  };

  const handleAddResonance = () => {
    tap(8);
    dispatch({ type: 'ADD_RESONANCE' });
  };

  const nextButtonLabel = (() => {
    if (!gate.isGated || gate.canAdvanceTurn) {
      return '換下一位';
    }
    if (!gate.allReplied) {
      const done = gate.requiredPlayers.length - gate.missingReplyPlayers.length;
      return `等待回覆 (${done}/${gate.requiredPlayers.length})`;
    }
    const readDone = gate.requiredPlayers.length - gate.missingReadPlayers.length;
    return `等待看完 (${readDone}/${gate.requiredPlayers.length})`;
  })();

  return (
    <div
      className={`min-h-[100dvh] flex flex-col justify-between px-4 py-3 sm:py-4 max-w-[460px] mx-auto transition-transform duration-500 ${
        rotated180 ? 'rotate-180' : ''
      }`}
    >
      {/* Top Bar: Players + Controls */}
      <header className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-serif-card text-base font-semibold text-[#EDEAE3] shrink-0">
              言之外
            </span>
            {roomCode && (
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] bg-[#1D2432] border border-white/12 text-[#D8B46C] cursor-pointer"
              >
                <Wifi className="w-3 h-3" />
                <span>{roomCode}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {mode === 'local' && (
              <button
                type="button"
                onClick={() => setRotated180((v) => !v)}
                aria-label="將牌桌旋轉 180 度面向對面"
                title="面對面 180° 旋轉視角"
                className={`w-9 h-9 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${
                  rotated180
                    ? 'bg-[#D8B46C] text-[#141923] border-transparent'
                    : 'bg-[#1D2432] text-[#9DA6B8] hover:text-[#EDEAE3] border-white/10'
                }`}
              >
                <RotateCw className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="牌桌設定與規則"
              className="w-9 h-9 rounded-full bg-[#1D2432] border border-white/10 flex items-center justify-center text-[#9DA6B8] hover:text-[#EDEAE3] transition-colors cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>
            {(mode === 'local' || mode === 'host') && (
              <button
                type="button"
                onClick={() => dispatch({ type: 'FINISH_SESSION' })}
                className="h-9 px-3 rounded-full bg-[#1D2432] border border-white/10 text-xs font-medium text-[#EDEAE3] hover:bg-white/10 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Flag className="w-3.5 h-3.5 text-[#E0C097]" />
                結束
              </button>
            )}
          </div>
        </div>

        {/* Compact Player Turn Rail */}
        <div
          aria-label="玩家輪次順序"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5"
        >
          {state.players.map((player, idx) => {
            const isTurn = idx === state.currentTurnIndex;
            const isMe = localPlayerId === player.id;
            return (
              <div
                key={player.id}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs border transition-all ${
                  isTurn
                    ? 'bg-[#F6F2EB] text-[#141923] border-transparent font-semibold shadow-sm'
                    : 'bg-[#1D2432]/80 text-[#9DA6B8] border-white/10'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: player.color }}
                />
                <span>{player.name}</span>
                {isMe && (
                  <span
                    className={`text-[10px] ${
                      isTurn ? 'text-[#586071]' : 'text-[#D8B46C]'
                    }`}
                  >
                    你
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Five-Tier Selector Bar */}
        <nav
          aria-label="選擇卡牌深度星等"
          className="grid grid-cols-5 gap-1.5 pt-0.5"
        >
          {TIER_ORDER.map((tier: CardTier) => {
            const meta = TIER_META[tier];
            const isSelected = state.currentTier === tier;
            const remaining = getAvailableCardsForTier(state, tier).length;

            return (
              <button
                key={tier}
                type="button"
                disabled={!canControlTurn}
                onClick={() => dispatch({ type: 'SELECT_TIER', tier })}
                className={`flex flex-col items-center justify-center py-1.5 px-1 rounded-xl border text-center transition-all cursor-pointer disabled:cursor-default ${
                  isSelected
                    ? 'bg-[#1D2432] text-[#EDEAE3]'
                    : 'bg-[#1D2432]/40 border-white/[0.06] text-[#9DA6B8] hover:text-[#EDEAE3]'
                }`}
                style={
                  isSelected
                    ? {
                        borderColor: `${meta.accentHex}99`,
                        boxShadow: `0 0 0 1px ${meta.accentHex}44 inset`,
                      }
                    : undefined
                }
              >
                <span className="text-[11px] font-medium leading-tight whitespace-nowrap">
                  {meta.shortLabel}
                </span>
                <span className="text-[10px] text-[#9DA6B8] tabular-nums mt-0.5">
                  餘 {remaining}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Gentle Tier-Up Suggestion Banner */}
        {suggestedNextTier && canControlTurn && (
          <div className="rounded-2xl bg-[#1D2432] border border-[#D8B46C]/35 px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-[#D8B46C] shrink-0" />
              <p className="text-xs text-[#EDEAE3] leading-snug">
                大家已輪完一輪，要升溫前往「
                {TIER_META[suggestedNextTier].label}」嗎？
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  dispatch({
                    type: 'ACCEPT_TIER_UP',
                    nextTier: suggestedNextTier,
                  })
                }
                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#D8B46C] text-[#141923] cursor-pointer"
              >
                前往
              </button>
              <button
                type="button"
                onClick={() =>
                  dispatch({
                    type: 'DISMISS_TIER_PROMPT',
                    tier: state.currentTier,
                  })
                }
                className="px-2 py-1 rounded-lg text-[11px] text-[#9DA6B8] hover:text-[#EDEAE3] cursor-pointer"
              >
                先不用
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Center Card Stage (+ Remote Reply Panel when enabled) */}
      <main className="flex-1 flex flex-col justify-center py-3">
        <FlipCard
          tier={state.currentTier}
          card={currentCard}
          activeCard={activeCard}
          currentPlayer={currentPlayer}
          answeringPlayer={answeringPlayer}
          isSaved={isSaved}
          canFlip={canControlTurn}
          remainingCount={remainingInCurrentTier}
          timer={timer}
          timerEnabled={state.settings.timerEnabled}
          onFlip={handleFlip}
          onToggleFollowUps={() => dispatch({ type: 'TOGGLE_FOLLOW_UPS' })}
          onToggleSave={() => dispatch({ type: 'TOGGLE_SAVE_CARD' })}
          onAddResonance={handleAddResonance}
          onResetDeck={() =>
            dispatch({ type: 'RESET_TIER_DECK', tier: state.currentTier })
          }
        />

        {state.settings.remoteReplyMode && activeCard?.isFlipped && (
          <RemoteReplyPanel
            activeCard={activeCard}
            gate={gate}
            players={state.players}
            localPlayerId={localPlayerId}
            isLocalMode={mode === 'local'}
            onSubmitReply={(playerId, text, photos) =>
              dispatch({ type: 'SUBMIT_REPLY', playerId, text, photos })
            }
            onMarkRead={(playerId) =>
              dispatch({ type: 'MARK_ROUND_READ', playerId })
            }
          />
        )}
      </main>

      {/* Bottom Action Bar */}
      <footer className="pt-2 space-y-2">
        {isFlipped ? (
          <>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={!canControlTurn}
                onClick={handleSwap}
                className="py-2.5 px-2 rounded-2xl bg-[#1D2432] border border-white/10 hover:bg-white/10 disabled:opacity-40 text-xs font-medium text-[#EDEAE3] flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#9DA6B8]" />
                換一張
              </button>
              <button
                type="button"
                disabled={!canControlTurn}
                onClick={() => setDelegateOpen(true)}
                className="py-2.5 px-2 rounded-2xl bg-[#1D2432] border border-white/10 hover:bg-white/10 disabled:opacity-40 text-xs font-medium text-[#EDEAE3] flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <UserCheck className="w-3.5 h-3.5 text-[#9DA6B8]" />
                請人代答
              </button>
              <button
                type="button"
                disabled={!canControlTurn}
                onClick={() => dispatch({ type: 'TOGGLE_GROUP_ANSWER' })}
                className={`py-2.5 px-2 rounded-2xl border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  activeCard?.isGroupAnswer
                    ? 'bg-[#D8B46C]/20 border-[#D8B46C]/60 text-[#D8B46C]'
                    : 'bg-[#1D2432] border-white/10 hover:bg-white/10 text-[#EDEAE3]'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                全員共答
              </button>
            </div>

            <button
              type="button"
              disabled={!canControlTurn || !gate.canAdvanceTurn}
              onClick={handleNextTurn}
              className={`w-full py-3.5 rounded-2xl font-semibold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer disabled:cursor-not-allowed ${
                canControlTurn && gate.canAdvanceTurn
                  ? 'bg-[#D8B46C] hover:bg-[#e1c07d] active:scale-[0.99] text-[#141923]'
                  : 'bg-[#1D2432] border border-white/10 text-[#9DA6B8]'
              }`}
            >
              {!gate.canAdvanceTurn ? (
                <Lock className="w-4 h-4" />
              ) : (
                <ArrowRight className="w-4 h-4" />
              )}
              <span>{nextButtonLabel}</span>
            </button>

            {/* Host safety escape hatch if a remote player disconnects mid-round */}
            {gate.isGated && !gate.canAdvanceTurn && mode === 'host' && (
              <div className="text-center">
                <button
                  type="button"
                  onClick={() => dispatch({ type: 'FORCE_NEXT_TURN' })}
                  className="text-[11px] text-[#9DA6B8]/75 hover:text-[#EDEAE3] underline underline-offset-4 cursor-pointer"
                >
                  有成員暫時離線？房主可略過等待進下一輪
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="text-center py-2 text-xs text-[#9DA6B8]">
            {state.settings.remoteReplyMode
              ? '遠端留言共讀已啟用：翻牌後每人留言並確認看完即可進入下一輪'
              : '點選上方星等可自由切換深度，翻牌後聊完即可交棒下一位'}
          </div>
        )}
      </footer>

      {/* Native Accessible Modals */}
      <DelegateSheet
        open={delegateOpen}
        onClose={() => setDelegateOpen(false)}
        players={state.players}
        currentAnsweringPlayerId={activeCard?.answeringPlayerId}
        onSelectPlayer={(targetPlayerId) =>
          dispatch({ type: 'DELEGATE_CARD', targetPlayerId })
        }
      />

      <CustomCardModal
        open={customCardOpen}
        onClose={() => setCustomCardOpen(false)}
        defaultTier={state.currentTier}
        onAddCard={(card) => dispatch({ type: 'ADD_CUSTOM_CARD', card })}
      />

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        state={state}
        mode={mode}
        roomCode={roomCode}
        syncStatus={syncStatus}
        syncDetail={syncDetail}
        onUpdateSettings={(settings) =>
          dispatch({ type: 'UPDATE_SETTINGS', settings })
        }
        onOpenCustomCard={() => setCustomCardOpen(true)}
        onResetCurrentTier={() =>
          dispatch({ type: 'RESET_TIER_DECK', tier: state.currentTier })
        }
        onConvertToLocal={onConvertToLocal}
        onLeaveSession={onLeaveSession}
      />
    </div>
  );
}
