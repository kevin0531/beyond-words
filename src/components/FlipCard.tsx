import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Users,
  UserCheck,
  Clock,
} from 'lucide-react';
import { TIER_META } from '../data/deck';
import { GentleTimerState } from '../hooks/useGentleTimer';
import { ActiveCardState, Card, CardTier, Player } from '../types/game';
import { CardBackArt } from './CardBackArt';

interface FlipCardProps {
  tier: CardTier;
  card: Card | undefined;
  activeCard: ActiveCardState | null;
  currentPlayer: Player | undefined;
  answeringPlayer: Player | undefined;
  isSaved: boolean;
  canFlip: boolean;
  remainingCount: number;
  timer: GentleTimerState;
  timerEnabled: boolean;
  onFlip: () => void;
  onToggleFollowUps: () => void;
  onToggleSave: () => void;
  onAddResonance: () => void;
  onResetDeck: () => void;
}

export function FlipCard({
  tier,
  card,
  activeCard,
  currentPlayer,
  answeringPlayer,
  isSaved,
  canFlip,
  remainingCount,
  timer,
  timerEnabled,
  onFlip,
  onToggleFollowUps,
  onToggleSave,
  onAddResonance,
  onResetDeck,
}: FlipCardProps) {
  const isFlipped = Boolean(activeCard?.isFlipped && card);
  const displayTier = isFlipped && card ? card.tier : tier;
  const meta = TIER_META[displayTier];
  const isDelegated =
    Boolean(activeCard) &&
    activeCard!.answeringPlayerId !== activeCard!.drawnByPlayerId &&
    !activeCard!.isGroupAnswer;

  const isDepleted = !isFlipped && remainingCount === 0;

  return (
    <div className="card-scene w-full max-w-[360px] mx-auto aspect-[3/4.15] min-h-[370px] max-h-[485px]">
      <div className={`card-inner ${isFlipped ? 'is-flipped' : ''}`}>
        {/* Card Back (Unflipped) */}
        <div
          aria-hidden={isFlipped}
          className={`card-face card-face-back flex flex-col items-center justify-between px-7 py-8 select-none overflow-hidden ${
            isFlipped ? 'pointer-events-none' : 'pointer-events-auto'
          }`}
          style={{
            borderColor: `${meta.accentHex}38`,
          }}
        >
          <div className="absolute inset-0">
            <CardBackArt tier={tier} />
          </div>

          <div className="relative text-center mt-1">
            <span
              className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-semibold tracking-wide bg-[#141923]/85"
              style={{
                color: meta.accentHex,
                border: `1px solid ${meta.accentHex}55`,
              }}
            >
              {meta.label}
            </span>
          </div>

          <div className="relative text-center px-2 mt-14">
            {isDepleted ? (
              <div className="space-y-3">
                <p className="font-serif-card text-lg font-semibold text-[#F8F5EE]">
                  這一疊牌已全部聊完
                </p>
                <p className="text-[13px] text-[#D7DCE6] leading-relaxed">
                  可以切換到下一個星等繼續深入，或重新洗牌再抽一次。
                </p>
                {canFlip && (
                  <button
                    type="button"
                    onClick={onResetDeck}
                    className="mt-1 px-4 py-2 rounded-full text-xs font-semibold bg-white/15 hover:bg-white/20 text-[#F8F5EE] transition-colors cursor-pointer"
                  >
                    重新洗這一疊牌
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={canFlip && !isFlipped ? onFlip : undefined}
                disabled={!canFlip || isFlipped}
                tabIndex={isFlipped ? -1 : 0}
                className="group flex flex-col items-center gap-3 focus:outline-none disabled:cursor-default cursor-pointer"
              >
                <span className="font-serif-card text-[26px] font-semibold text-[#F8F5EE] tracking-wide drop-shadow-[0_2px_8px_rgba(0,0,0,0.65)]">
                  {currentPlayer ? `輪到 ${currentPlayer.name}` : '準備抽牌'}
                </span>
                <span className="text-[13px] text-[#D7DCE6] max-w-[230px] leading-relaxed drop-shadow-[0_1px_4px_rgba(0,0,0,0.55)]">
                  {canFlip
                    ? `輕點牌面，翻開一張「${meta.label}」`
                    : `等待 ${currentPlayer?.name ?? '目前玩家'} 翻開這一輪的卡牌`}
                </span>
                {canFlip && (
                  <span
                    className="mt-2 inline-flex items-center gap-1.5 px-6 py-2.5 rounded-full text-sm font-semibold shadow-lg transition-transform group-active:scale-95"
                    style={{
                      backgroundColor: meta.accentHex,
                      color: '#141923',
                    }}
                  >
                    輕點翻牌
                  </span>
                )}
              </button>
            )}
          </div>

          <div className="relative text-xs font-medium text-[#C4CCD9] mb-1">
            {meta.subtitle}
          </div>
        </div>

        {/* Card Front (Flipped Cotton Paper) */}
        <div
          aria-hidden={!isFlipped}
          className={`card-face card-face-front flex flex-col justify-between p-5 sm:p-6 overflow-hidden ${
            isFlipped ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          {/* Top metadata row */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold shrink-0"
                style={{
                  backgroundColor: `${meta.accentHex}38`,
                  color: '#1E232E',
                }}
              >
                {meta.label}
              </span>
              {card && (
                <span className="text-[11px] font-medium text-[#586071] tabular-nums">
                  {card.isCustom
                    ? '自訂卡'
                    : `No. ${String(card.number).padStart(2, '0')}`}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {timerEnabled && activeCard?.isFlipped && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] tabular-nums transition-colors ${
                    timer.isOvertime
                      ? 'bg-[#C88A78]/25 text-[#7A3A29] font-medium'
                      : 'bg-black/5 text-[#586071]'
                  }`}
                  title={
                    timer.isOvertime
                      ? '已達建議時間，想繼續深聊或換下一位都可以'
                      : '溫柔計時中'
                  }
                >
                  <Clock className="w-3 h-3" />
                  {timer.formattedElapsed}
                </span>
              )}
              <button
                type="button"
                onClick={onToggleSave}
                aria-label={isSaved ? '取消收藏此卡' : '收藏為今晚最有感'}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  isSaved
                    ? 'bg-[#1E232E] text-[#F6F2EB]'
                    : 'bg-black/5 text-[#586071] hover:bg-black/10'
                }`}
              >
                <Bookmark
                  className="w-4 h-4"
                  fill={isSaved ? 'currentColor' : 'none'}
                />
              </button>
            </div>
          </div>

          {/* Answering status pill (Delegated or Group Answer) */}
          <div className="mt-2 min-h-[24px] flex items-center gap-2 flex-wrap">
            {activeCard?.isGroupAnswer ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-[#1E232E] text-[#F6F2EB]">
                <Users className="w-3.5 h-3.5" />
                全員接龍共答
              </span>
            ) : isDelegated && answeringPlayer ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-[#C88A78]/25 text-[#5A2D20]">
                <UserCheck className="w-3.5 h-3.5" />
                請 {answeringPlayer.name} 代答
              </span>
            ) : answeringPlayer ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-[#586071]">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: answeringPlayer.color }}
                />
                {answeringPlayer.name} 抽出的提問
              </span>
            ) : null}
          </div>

          {/* Main question copy */}
          <div className="flex-1 flex flex-col justify-center py-3 overflow-y-auto no-scrollbar">
            <p className="font-serif-card text-[21px] sm:text-[23px] font-semibold leading-[1.68] text-[#1E232E] tracking-[0.01em]">
              {card?.prompt}
            </p>

            {timerEnabled && timer.isOvertime && (
              <p className="mt-3 text-[11px] text-[#7A3A29]/90 bg-[#C88A78]/15 rounded-xl px-3 py-1.5">
                這一題已經聊得很有溫度了，想繼續深聊或換下一位都很自在。
              </p>
            )}

            {/* Expandable Follow-up Prompts */}
            {card && (
              <div className="mt-4">
                <button
                  type="button"
                  onClick={onToggleFollowUps}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#586071] hover:text-[#1E232E] transition-colors cursor-pointer"
                >
                  {activeCard?.showFollowUps ? (
                    <>
                      收合追問錦囊
                      <ChevronUp className="w-3.5 h-3.5" />
                    </>
                  ) : (
                    <>
                      想聊更深？點看 2 個溫和追問
                      <ChevronDown className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>

                {activeCard?.showFollowUps && (
                  <ul className="mt-2.5 space-y-1.5 text-xs text-[#3C4454] bg-black/[0.04] rounded-xl p-3 border border-black/[0.06]">
                    {card.followUps.map((q, idx) => (
                      <li key={idx} className="leading-relaxed flex gap-2">
                        <span className="text-[#586071] shrink-0">
                          {idx + 1}.
                        </span>
                        <span>{q}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* Bottom ambient bar inside card */}
          <div className="pt-3 border-t border-black/10 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onAddResonance}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-black/[0.05] hover:bg-black/[0.09] active:scale-95 text-[#1E232E] transition-all cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#9A7228]" />
              <span>送出共鳴</span>
              {activeCard && activeCard.resonanceCount > 0 && (
                <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-[#1E232E] text-[#F6F2EB] text-[10px] tabular-nums">
                  {activeCard.resonanceCount}
                </span>
              )}
            </button>

            <span className="text-[11px] text-[#586071]">
              不評判，只真誠聆聽
            </span>
          </div>

          {/* Subtle timer edge indicator along bottom of card */}
          {timerEnabled && activeCard?.isFlipped && (
            <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/5">
              <div
                className="h-full transition-all duration-1000"
                style={{
                  width: `${Math.round(timer.progress * 100)}%`,
                  backgroundColor: timer.isOvertime
                    ? '#C88A78'
                    : meta.accentHex,
                }}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
