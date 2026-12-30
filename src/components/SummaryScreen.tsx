import { useEffect, useMemo, useState } from 'react';
import { Check, Download, Home, Share2, Sparkles } from 'lucide-react';
import { getCardById, TIER_META } from '../data/deck';
import { Card, GameState } from '../types/game';
import { renderKeepsakeDataUrl } from '../utils/keepsakeCanvas';

interface SummaryScreenProps {
  state: GameState;
  onReturnHome: () => void;
}

export function SummaryScreen({ state, onReturnHome }: SummaryScreenProps) {
  const candidateCards: Card[] = useMemo(() => {
    const ids = Array.from(
      new Set([...state.savedCardIds, ...state.drawnCardIds])
    );
    return ids
      .map((id) => getCardById(id, state.customCards))
      .filter((c): c is Card => Boolean(c));
  }, [state.savedCardIds, state.drawnCardIds, state.customCards]);

  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    if (state.savedCardIds.length > 0) {
      return state.savedCardIds.slice(0, 3);
    }
    return candidateCards.slice(0, 2).map((c) => c.id);
  });

  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [exportStatus, setExportStatus] = useState<string>('');

  const selectedCards = useMemo(
    () =>
      selectedIds
        .map((id) => getCardById(id, state.customCards))
        .filter((c): c is Card => Boolean(c)),
    [selectedIds, state.customCards]
  );

  useEffect(() => {
    let cancelled = false;
    void renderKeepsakeDataUrl({
      players: state.players,
      selectedCards,
      highestTierReached: state.highestTierReached,
      totalCardsDiscussed: Math.max(
        state.totalCardsDiscussed,
        state.drawnCardIds.length
      ),
    }).then((url) => {
      if (!cancelled) setPreviewUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [
    state.players,
    selectedCards,
    state.highestTierReached,
    state.totalCardsDiscussed,
    state.drawnCardIds.length,
  ]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= 3) {
        return [...prev.slice(1), id];
      }
      return [...prev, id];
    });
  };

  const handleDownload = () => {
    if (!previewUrl) return;
    const link = document.createElement('a');
    const dateStr = new Date().toISOString().slice(0, 10);
    link.download = `beyond-words-${dateStr}.png`;
    link.href = previewUrl;
    link.click();
    setExportStatus('已下載今晚的對話紀念卡 PNG');
    window.setTimeout(() => setExportStatus(''), 2500);
  };

  const handleShare = async () => {
    if (!previewUrl) return;
    try {
      const response = await fetch(previewUrl);
      const blob = await response.blob();
      const file = new File([blob], 'beyond-words-keepsake.png', {
        type: 'image/png',
      });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: '言之外 — 今晚的深度對話印記',
          text: '謝謝今晚真誠的傾聽與分享。',
          files: [file],
        });
        return;
      }
    } catch {
      // Fallback to direct download if share cancelled or unsupported
    }
    handleDownload();
  };

  const highestMeta = TIER_META[state.highestTierReached];

  return (
    <main className="min-h-[100dvh] px-4 py-8 max-w-[460px] mx-auto space-y-6">
      <header className="text-center space-y-2">
        <div className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-[#1D2432] border border-[#E0C097]/40 mx-auto">
          <Sparkles className="w-5 h-5 text-[#E0C097]" />
        </div>
        <h1 className="font-serif-card text-2xl sm:text-3xl font-semibold text-[#EDEAE3]">
          謝謝今晚的真誠聆聽
        </h1>
        <p className="text-xs text-[#9DA6B8]">
          共聊了 {Math.max(state.totalCardsDiscussed, state.drawnCardIds.length)}{' '}
          張牌卡，最高抵達「{highestMeta.label}」
        </p>
      </header>

      {/* Pick up to 3 cards for the keepsake image */}
      {candidateCards.length > 0 && (
        <section className="rounded-3xl bg-[#1D2432]/90 border border-white/10 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium text-[#EDEAE3]">
              挑選印在紀念卡上的題目（最多 3 張）
            </h2>
            <span className="text-xs text-[#9DA6B8] tabular-nums">
              已選 {selectedIds.length}/3
            </span>
          </div>
          <div className="space-y-2 max-h-52 overflow-y-auto pr-0.5">
            {candidateCards.map((card) => {
              const selected = selectedIds.includes(card.id);
              const meta = TIER_META[card.tier];
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => toggleSelect(card.id)}
                  className={`w-full text-left rounded-2xl p-3 border transition-colors flex items-start gap-2.5 cursor-pointer ${
                    selected
                      ? 'bg-[#D8B46C]/15 border-[#D8B46C]/60'
                      : 'bg-[#141923]/70 border-white/10 hover:bg-white/5'
                  }`}
                >
                  <span
                    className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                      selected
                        ? 'bg-[#D8B46C] border-[#D8B46C] text-[#141923]'
                        : 'border-white/25'
                    }`}
                  >
                    {selected && <Check className="w-3 h-3" />}
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <span
                      className="text-[10px] font-medium"
                      style={{ color: meta.accentHex }}
                    >
                      {meta.label}
                    </span>
                    <p className="text-xs text-[#EDEAE3] leading-relaxed line-clamp-2">
                      {card.prompt}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Keepsake Preview */}
      {previewUrl && (
        <section className="space-y-3">
          <div className="rounded-3xl overflow-hidden border border-white/12 bg-[#141923] max-w-[280px] mx-auto shadow-2xl">
            <img
              src={previewUrl}
              alt="今晚對話紀念卡預覽"
              className="w-full h-auto block"
            />
          </div>

          <p className="text-center text-[11px] text-[#9DA6B8]">
            紀念卡僅保留日期、旅人暱稱與精選題目，絕不外洩私人回覆內容。
          </p>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleDownload}
              className="py-3 rounded-2xl bg-[#1D2432] border border-white/12 hover:bg-white/10 text-sm font-medium text-[#EDEAE3] flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              下載紀念圖
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="py-3 rounded-2xl bg-[#D8B46C] hover:bg-[#e1c07d] text-sm font-semibold text-[#141923] flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              分享給朋友
            </button>
          </div>

          {exportStatus && (
            <p className="text-center text-xs text-[#7FB3A8]">{exportStatus}</p>
          )}
        </section>
      )}

      <div className="pt-2">
        <button
          type="button"
          onClick={onReturnHome}
          className="w-full py-3 rounded-2xl bg-white/[0.06] hover:bg-white/10 text-sm text-[#EDEAE3] flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <Home className="w-4 h-4" />
          回到首頁開啟新的一局
        </button>
      </div>
    </main>
  );
}
