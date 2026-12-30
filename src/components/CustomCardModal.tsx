import React, { useState } from 'react';
import { TIER_META } from '../data/deck';
import { CardTier, TIER_ORDER } from '../types/game';
import { ModalDialog } from './ModalDialog';

interface CustomCardModalProps {
  open: boolean;
  onClose: () => void;
  defaultTier: CardTier;
  onAddCard: (card: {
    tier: CardTier;
    prompt: string;
    followUps: [string, string];
    audioRelated?: boolean;
  }) => void;
}

export function CustomCardModal({
  open,
  onClose,
  defaultTier,
  onAddCard,
}: CustomCardModalProps) {
  const [tier, setTier] = useState<CardTier>(defaultTier);
  const [prompt, setPrompt] = useState('');
  const [followUp1, setFollowUp1] = useState('');
  const [followUp2, setFollowUp2] = useState('');
  const [audioRelated, setAudioRelated] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    onAddCard({
      tier,
      prompt: prompt.trim(),
      followUps: [
        followUp1.trim() || '這個想法是從什麼時候開始的呢？',
        followUp2.trim() || '說出來之後，現在心裡有什麼感覺？',
      ],
      audioRelated,
    });
    setPrompt('');
    setFollowUp1('');
    setFollowUp2('');
    setAudioRelated(false);
    onClose();
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="新增私房提問卡"
      subtitle="寫下一道你想問在場朋友的題目，會立刻加入所選星等的牌堆中。"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[#9DA6B8]">
            放入哪一個星等牌堆
          </label>
          <div className="flex flex-wrap gap-1.5">
            {TIER_ORDER.map((t) => {
              const meta = TIER_META[t];
              const active = tier === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTier(t)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                    active
                      ? 'text-[#141923] border-transparent'
                      : 'border-white/15 text-[#9DA6B8] hover:text-[#EDEAE3]'
                  }`}
                  style={
                    active ? { backgroundColor: meta.accentHex } : undefined
                  }
                >
                  {meta.shortLabel}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[#9DA6B8]">
            卡牌主提問（必填）
          </label>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            maxLength={140}
            required
            placeholder="例如：如果今晚可以跟未來的自己通話 1 分鐘，你最想問什麼？"
            className="w-full rounded-xl bg-[#141923] border border-white/15 focus:border-[#D8B46C] focus:outline-none px-3.5 py-2.5 text-sm text-[#EDEAE3] resize-none"
          />
        </div>

        <div className="space-y-2">
          <label className="text-xs font-medium text-[#9DA6B8]">
            延伸追問（選填，留空會自動補上溫和追問）
          </label>
          <input
            type="text"
            value={followUp1}
            maxLength={80}
            onChange={(e) => setFollowUp1(e.target.value)}
            placeholder="追問 1（選填）"
            className="w-full rounded-xl bg-[#141923] border border-white/12 focus:border-[#D8B46C] focus:outline-none px-3 py-2 text-xs text-[#EDEAE3]"
          />
          <input
            type="text"
            value={followUp2}
            maxLength={80}
            onChange={(e) => setFollowUp2(e.target.value)}
            placeholder="追問 2（選填）"
            className="w-full rounded-xl bg-[#141923] border border-white/12 focus:border-[#D8B46C] focus:outline-none px-3 py-2 text-xs text-[#EDEAE3]"
          />
        </div>

        <label className="flex items-center justify-between gap-2 text-xs text-[#9DA6B8] cursor-pointer">
          <span>這題涉及聲音或音樂（開啟聽障友善時將自動略過）</span>
          <input
            type="checkbox"
            checked={audioRelated}
            onChange={(e) => setAudioRelated(e.target.checked)}
            className="w-4 h-4 accent-[#7FB3A8] shrink-0 cursor-pointer"
          />
        </label>

        <button
          type="submit"
          disabled={!prompt.trim()}
          className="w-full py-3 rounded-2xl bg-[#D8B46C] hover:bg-[#e1c07d] disabled:opacity-40 text-[#141923] font-semibold text-sm transition-colors cursor-pointer"
        >
          加入牌堆
        </button>
      </form>
    </ModalDialog>
  );
}
