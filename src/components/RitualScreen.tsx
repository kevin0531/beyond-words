import { Sparkles } from 'lucide-react';

interface RitualScreenProps {
  canAdvance: boolean;
  onComplete: () => void;
}

const GROUND_RULES = [
  {
    title: '不評判對錯',
    desc: '每個人的經歷與感受都有它成立的理由，我們只帶著好奇與善意傾聽。',
  },
  {
    title: '隨時保有選擇權',
    desc: '遇到還沒準備好說的題目，可以放心使用「換一張新卡」或「請人代答」。',
  },
  {
    title: '讓沉默也有空間',
    desc: '沒有標準答案，也不用急著搶話，慢慢想、慢慢說就好。',
  },
];

export function RitualScreen({ canAdvance, onComplete }: RitualScreenProps) {
  return (
    <main className="min-h-[100dvh] flex flex-col items-center justify-between px-5 py-8 max-w-[430px] mx-auto">
      <div className="w-full flex justify-end">
        {canAdvance && (
          <button
            type="button"
            onClick={onComplete}
            className="text-xs text-[#9DA6B8] hover:text-[#EDEAE3] px-3 py-1.5 rounded-full hover:bg-white/5 transition-colors cursor-pointer"
          >
            略過儀式
          </button>
        )}
      </div>

      <section className="flex-1 flex flex-col items-center justify-center text-center space-y-7 py-4">
        {/* Breathing Halo */}
        <div className="relative flex items-center justify-center w-28 h-28">
          <div className="absolute inset-0 rounded-full bg-[#D8B46C]/20 blur-xl animate-breathe" />
          <div className="relative w-20 h-20 rounded-full border border-[#D8B46C]/50 bg-[#1D2432]/80 flex items-center justify-center">
            <Sparkles className="w-7 h-7 text-[#D8B46C]" />
          </div>
        </div>

        <div className="space-y-2.5">
          <h1 className="font-serif-card text-2xl sm:text-3xl font-semibold text-[#EDEAE3] tracking-wide">
            先一起深呼吸一下
          </h1>
          <p className="text-sm text-[#9DA6B8] leading-relaxed max-w-[320px] mx-auto">
            接下來是一場沒有輸贏、只為了更靠近彼此的對話旅程。開始前，邀請大家一起默念三個小約定：
          </p>
        </div>

        <ol className="w-full space-y-2.5 text-left">
          {GROUND_RULES.map((rule, idx) => (
            <li
              key={rule.title}
              className="rounded-2xl bg-[#1D2432]/85 border border-white/10 p-4 flex gap-3.5"
            >
              <span className="shrink-0 w-6 h-6 rounded-full bg-[#D8B46C]/20 text-[#D8B46C] text-xs font-semibold flex items-center justify-center mt-0.5 tabular-nums">
                {idx + 1}
              </span>
              <div className="space-y-0.5">
                <h2 className="text-sm font-medium text-[#EDEAE3]">
                  {rule.title}
                </h2>
                <p className="text-xs text-[#9DA6B8] leading-relaxed">
                  {rule.desc}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <div className="w-full pt-4">
        {canAdvance ? (
          <button
            type="button"
            onClick={onComplete}
            className="w-full py-3.5 rounded-2xl bg-[#D8B46C] hover:bg-[#e1c07d] active:scale-[0.99] text-[#141923] font-semibold text-base transition-all cursor-pointer"
          >
            準備好了，翻開第一張牌
          </button>
        ) : (
          <p className="text-center text-xs text-[#9DA6B8] py-3">
            等待房主結束開場儀式…
          </p>
        )}
      </div>
    </main>
  );
}
