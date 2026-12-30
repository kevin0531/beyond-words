import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckCheck,
  ImagePlus,
  Loader2,
  MessageSquareHeart,
  Send,
  X,
} from 'lucide-react';
import { RoundGateStatus } from '../engine/gameReducer';
import { ActiveCardState, Player } from '../types/game';
import { compressImageFile } from '../utils/imageCompress';
import { ModalDialog } from './ModalDialog';

interface RemoteReplyPanelProps {
  activeCard: ActiveCardState;
  gate: RoundGateStatus;
  players: Player[];
  localPlayerId: string | null;
  isLocalMode: boolean;
  onSubmitReply: (playerId: string, text: string, photos: string[]) => void;
  onMarkRead: (playerId: string) => void;
}

export function RemoteReplyPanel({
  activeCard,
  gate,
  players,
  localPlayerId,
  isLocalMode,
  onSubmitReply,
  onMarkRead,
}: RemoteReplyPanelProps) {
  const [selectedLocalActorId, setSelectedLocalActorId] = useState<string>(
    () => localPlayerId ?? players[0]?.id ?? ''
  );

  const actorId = isLocalMode
    ? selectedLocalActorId || players[0]?.id || ''
    : localPlayerId ?? players[0]?.id ?? '';

  const myExistingReply = activeCard.replies.find(
    (r) => r.playerId === actorId
  );

  const [draft, setDraft] = useState<string>(myExistingReply?.text ?? '');
  const [draftPhotos, setDraftPhotos] = useState<string[]>(
    myExistingReply?.photos ?? []
  );
  const [isEditing, setIsEditing] = useState<boolean>(!myExistingReply);
  const [compressing, setCompressing] = useState<boolean>(false);
  const [photoError, setPhotoError] = useState<string>('');
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);

  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const existing = activeCard.replies.find((r) => r.playerId === actorId);
    setDraft(existing?.text ?? '');
    setDraftPhotos(existing?.photos ?? []);
    setIsEditing(!existing);
    setPhotoError('');
  }, [activeCard.cardId, actorId]);

  const hasMarkedRead = activeCard.readByPlayerIds.includes(actorId);
  const totalRequired = gate.requiredPlayers.length;
  const repliedCount = gate.requiredPlayers.filter((p) =>
    gate.repliedPlayerIds.includes(p.id)
  ).length;
  const readCount = gate.requiredPlayers.filter((p) =>
    gate.readByPlayerIds.includes(p.id)
  ).length;

  const handleFilesSelected = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) return;

    const remainingSlots = Math.max(0, 3 - draftPhotos.length);
    if (remainingSlots === 0) {
      setPhotoError('每則留言最多附 3 張照片');
      return;
    }

    setCompressing(true);
    setPhotoError('');
    try {
      const compressed: string[] = [];
      for (const file of files.slice(0, remainingSlots)) {
        const dataUrl = await compressImageFile(file, {
          maxDimension: 720,
          quality: 0.68,
          maxDataUrlChars: 135_000,
        });
        compressed.push(dataUrl);
      }
      setDraftPhotos((prev) => [...prev, ...compressed].slice(0, 3));
    } catch {
      setPhotoError('部分照片無法讀取，請改選其他圖片格式');
    } finally {
      setCompressing(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if ((!trimmed && draftPhotos.length === 0) || !actorId) return;
    onSubmitReply(actorId, trimmed, draftPhotos);
    setIsEditing(false);
  };

  return (
    <section
      aria-label="遠端留言共讀區"
      className="w-full max-w-[380px] mx-auto mt-3 rounded-2xl bg-[#1D2432]/95 border border-white/10 p-4 space-y-3.5"
    >
      {/* Header & Gate Progress */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquareHeart className="w-4 h-4 text-[#D8B46C]" />
          <h3 className="text-sm font-medium text-[#EDEAE3]">
            本輪遠端留言共讀
          </h3>
        </div>
        <span
          className={`text-[11px] px-2.5 py-0.5 rounded-full font-medium tabular-nums ${
            gate.canAdvanceTurn
              ? 'bg-[#7FB3A8]/20 text-[#7FB3A8]'
              : gate.allReplied
                ? 'bg-[#D8B46C]/20 text-[#D8B46C]'
                : 'bg-white/10 text-[#9DA6B8]'
          }`}
        >
          {gate.canAdvanceTurn
            ? '全員已看完，可換下一輪'
            : gate.allReplied
              ? `已看完 ${readCount}/${totalRequired}`
              : `已回覆 ${repliedCount}/${totalRequired}`}
        </span>
      </div>

      {/* Player Status Pills */}
      <div className="flex flex-wrap gap-1.5">
        {gate.requiredPlayers.map((player) => {
          const replied = gate.repliedPlayerIds.includes(player.id);
          const read = gate.readByPlayerIds.includes(player.id);
          const isActor = player.id === actorId;

          return (
            <button
              key={player.id}
              type="button"
              disabled={!isLocalMode}
              onClick={() => {
                if (isLocalMode) setSelectedLocalActorId(player.id);
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs border transition-colors ${
                isActor
                  ? 'border-[#D8B46C]/60 bg-[#D8B46C]/12 text-[#EDEAE3]'
                  : 'border-white/10 bg-white/[0.03] text-[#9DA6B8]'
              } ${isLocalMode ? 'cursor-pointer hover:bg-white/10' : 'cursor-default'}`}
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: player.color }}
              />
              <span>{player.name}</span>
              {read ? (
                <CheckCheck
                  className="w-3.5 h-3.5 text-[#7FB3A8]"
                  aria-label="已看完"
                />
              ) : replied ? (
                <Check
                  className="w-3.5 h-3.5 text-[#D8B46C]"
                  aria-label="已回覆"
                />
              ) : (
                <span className="text-[10px] text-[#9DA6B8]/70">未回覆</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Replies List */}
      <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
        {activeCard.replies.length === 0 ? (
          <p className="text-xs text-[#9DA6B8] text-center py-3 bg-white/[0.02] rounded-xl border border-dashed border-white/10">
            還沒有人留言，寫下想法或附上一張照片吧！
          </p>
        ) : (
          activeCard.replies.map((reply) => (
            <div
              key={reply.id}
              className="rounded-xl bg-[#141923]/80 border border-white/[0.07] px-3.5 py-2.5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: reply.playerColor }}
                  />
                  <span className="text-xs font-medium text-[#EDEAE3]">
                    {reply.playerName}
                  </span>
                  {reply.updatedAt && (
                    <span className="text-[10px] text-[#9DA6B8]/70">
                      已編輯
                    </span>
                  )}
                </div>
                {reply.playerId === actorId && !isEditing && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraft(reply.text);
                      setDraftPhotos(reply.photos ?? []);
                      setIsEditing(true);
                    }}
                    className="text-[11px] text-[#9DA6B8] hover:text-[#EDEAE3] cursor-pointer"
                  >
                    修改
                  </button>
                )}
              </div>

              {reply.text && (
                <p className="text-sm text-[#EDEAE3]/92 leading-relaxed whitespace-pre-wrap break-words">
                  {reply.text}
                </p>
              )}

              {reply.photos && reply.photos.length > 0 && (
                <div
                  className={`grid gap-1.5 ${
                    reply.photos.length === 1
                      ? 'grid-cols-1'
                      : reply.photos.length === 2
                        ? 'grid-cols-2'
                        : 'grid-cols-3'
                  }`}
                >
                  {reply.photos.map((src, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setLightboxSrc(src)}
                      className="rounded-lg overflow-hidden border border-white/10 aspect-[4/3] bg-black/30 cursor-pointer"
                    >
                      <img
                        src={src}
                        alt={`${reply.playerName} 分享的照片 ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Reply Input Form (Text + Camera / Gallery Photos) */}
      {isEditing && actorId && (
        <form onSubmit={handleSubmit} className="space-y-2.5">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={2}
            maxLength={400}
            placeholder={
              isLocalMode
                ? `以「${players.find((p) => p.id === actorId)?.name ?? ''}」身分寫下回覆…`
                : '寫下你對這道題目的想法，也可以拍照或附圖…'
            }
            className="w-full rounded-xl bg-[#141923] border border-white/15 focus:border-[#D8B46C] focus:outline-none px-3 py-2 text-sm text-[#EDEAE3] placeholder:text-[#9DA6B8]/60 resize-none"
          />

          {/* Photo Draft Previews */}
          {draftPhotos.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              {draftPhotos.map((src, idx) => (
                <div
                  key={idx}
                  className="relative w-16 h-16 rounded-xl overflow-hidden border border-white/15"
                >
                  <img
                    src={src}
                    alt={`待上傳照片 ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    aria-label="移除這張照片"
                    onClick={() =>
                      setDraftPhotos((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/75 text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {photoError && (
            <p className="text-[11px] text-[#C88A78]">{photoError}</p>
          )}

          {/* Hidden File Inputs */}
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

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={compressing || draftPhotos.length >= 3}
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs bg-white/[0.06] hover:bg-white/12 disabled:opacity-40 text-[#EDEAE3] transition-colors cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 text-[#D8B46C]" />
                拍照
              </button>
              <button
                type="button"
                disabled={compressing || draftPhotos.length >= 3}
                onClick={() => galleryInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs bg-white/[0.06] hover:bg-white/12 disabled:opacity-40 text-[#EDEAE3] transition-colors cursor-pointer"
              >
                {compressing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D8B46C]" />
                ) : (
                  <ImagePlus className="w-3.5 h-3.5 text-[#7FB3A8]" />
                )}
                傳圖
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {myExistingReply && (
                <button
                  type="button"
                  onClick={() => {
                    setDraft(myExistingReply.text);
                    setDraftPhotos(myExistingReply.photos ?? []);
                    setIsEditing(false);
                  }}
                  className="px-2.5 py-1.5 rounded-lg text-xs text-[#9DA6B8] hover:text-[#EDEAE3] cursor-pointer"
                >
                  取消
                </button>
              )}
              <button
                type="submit"
                disabled={
                  compressing ||
                  (draft.trim().length === 0 && draftPhotos.length === 0)
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[#D8B46C] text-[#141923] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <Send className="w-3.5 h-3.5" />
                {myExistingReply ? '更新回覆' : '送出回覆'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Read-All Confirmation Gate */}
      <div className="pt-2 border-t border-white/10">
        {!gate.allReplied ? (
          <p className="text-xs text-[#9DA6B8] leading-relaxed">
            等待{' '}
            <span className="text-[#EDEAE3] font-medium">
              {gate.missingReplyPlayers.map((p) => p.name).join('、')}
            </span>{' '}
            留言回覆後，即可一起確認看完並進入下一輪。
          </p>
        ) : gate.canAdvanceTurn ? (
          <div className="flex items-center gap-2 text-xs text-[#7FB3A8] font-medium">
            <CheckCheck className="w-4 h-4 shrink-0" />
            <span>每個人都已回覆並看完大家的留言，可以進入下一輪了！</span>
          </div>
        ) : hasMarkedRead ? (
          <p className="text-xs text-[#7FB3A8] leading-relaxed">
            你已確認看完！正在等待{' '}
            <span className="text-[#EDEAE3] font-medium">
              {gate.missingReadPlayers.map((p) => p.name).join('、')}
            </span>{' '}
            點選「我已看完」。
          </p>
        ) : (
          <button
            type="button"
            onClick={() => {
              if (actorId) onMarkRead(actorId);
            }}
            className="w-full py-2.5 px-4 rounded-xl text-sm font-medium bg-[#7FB3A8] hover:bg-[#8ec1b6] active:scale-[0.99] text-[#141923] flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            <CheckCheck className="w-4 h-4" />
            我已看完大家的回覆
          </button>
        )}
      </div>

      {/* Lightbox for Viewing Reply Photos */}
      <ModalDialog
        open={Boolean(lightboxSrc)}
        onClose={() => setLightboxSrc(null)}
        title="照片預覽"
      >
        {lightboxSrc && (
          <img
            src={lightboxSrc}
            alt="放大照片預覽"
            className="w-full h-auto rounded-2xl max-h-[65dvh] object-contain mx-auto"
          />
        )}
      </ModalDialog>
    </section>
  );
}
