import { DailyTopicRecord } from '../types/game';
import { loadImageElement } from './imageCompress';
import { sanitizeImportedDailyTopic } from './sanitize';

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const chars = Array.from(para);
    let current = '';
    for (const ch of chars) {
      const next = current + ch;
      if (ctx.measureText(next).width > maxWidth && current.length > 0) {
        lines.push(current);
        current = ch;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Renders a single Daily Topic with all participants' thoughts and uploaded
 * photos into a high-resolution magazine-style PNG data URL.
 */
export async function renderDailyTopicPoster(
  topic: DailyTopicRecord
): Promise<string> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const width = 1080;
  const paddingX = 76;
  const contentWidth = width - paddingX * 2;

  // Measure layout height dynamically using a scratch canvas
  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d')!;

  mctx.font = '600 42px "Noto Serif TC", serif';
  const promptLines = wrapTextLines(mctx, topic.prompt, contentWidth - 80);

  const loadedPhotos = new Map<string, HTMLImageElement>();
  for (const entry of topic.entries) {
    for (const src of entry.photos) {
      if (!loadedPhotos.has(src)) {
        try {
          loadedPhotos.set(src, await loadImageElement(src));
        } catch {
          // Ignore broken photo
        }
      }
    }
  }

  mctx.font = '400 30px "Noto Sans TC", sans-serif';
  const entryHeights: number[] = topic.entries.map((entry) => {
    const textLines = entry.text
      ? wrapTextLines(mctx, entry.text, contentWidth - 80)
      : [];
    const textBlock = textLines.length > 0 ? textLines.length * 46 + 16 : 0;
    const photoBlock = entry.photos.length > 0 ? 310 : 0;
    return 96 + textBlock + photoBlock + 24;
  });

  const headerHeight = 250 + promptLines.length * 64 + 60;
  const entriesTotalHeight =
    entryHeights.length > 0
      ? entryHeights.reduce((acc, h) => acc + h + 28, 0)
      : 220;
  const footerHeight = 140;
  const totalHeight = Math.min(
    8200,
    headerHeight + entriesTotalHeight + footerHeight
  );

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('無法建立匯出畫布');

  // Background
  const bg = ctx.createLinearGradient(0, 0, 0, totalHeight);
  bg.addColorStop(0, '#141923');
  bg.addColorStop(1, '#192232');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, totalHeight);

  // Header brand + date
  const modeLabel =
    topic.kind === 'photo' ? '每日隨手拍' : '每日生活主題';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#D8B46C';
  ctx.font = '500 26px "Noto Sans TC", sans-serif';
  ctx.fillText(`言之外 · ${modeLabel}  |  ${topic.dateKey}`, paddingX, 96);

  // Prompt paper card
  const promptBoxH = 120 + promptLines.length * 64;
  roundedRect(ctx, paddingX, 132, contentWidth, promptBoxH, 28);
  ctx.fillStyle = '#F6F2EB';
  ctx.fill();

  ctx.fillStyle = '#7FB3A8';
  roundedRect(ctx, paddingX + 40, 168, 152, 40, 20);
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#141923';
  ctx.font = '600 22px "Noto Sans TC", sans-serif';
  ctx.fillText(topic.category, paddingX + 116, 196);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#1E232E';
  ctx.font = '600 42px "Noto Serif TC", serif';
  let y = 264;
  for (const line of promptLines) {
    ctx.fillText(line, paddingX + 40, y);
    y += 64;
  }

  // Entries
  let cursorY = 132 + promptBoxH + 40;
  if (topic.entries.length === 0) {
    roundedRect(ctx, paddingX, cursorY, contentWidth, 160, 24);
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#9DA6B8';
    ctx.font = '400 28px "Noto Sans TC", sans-serif';
    ctx.fillText('這個主題目前還沒有留言紀錄', width / 2, cursorY + 92);
  } else {
    topic.entries.forEach((entry, idx) => {
      const boxH = entryHeights[idx];
      roundedRect(ctx, paddingX, cursorY, contentWidth, boxH, 24);
      ctx.fillStyle = '#1D2432';
      ctx.fill();
      ctx.strokeStyle = 'rgba(237, 234, 227, 0.1)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Author dot & name
      ctx.beginPath();
      ctx.arc(paddingX + 48, cursorY + 52, 10, 0, Math.PI * 2);
      ctx.fillStyle = entry.authorColor;
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#EDEAE3';
      ctx.font = '600 28px "Noto Sans TC", sans-serif';
      ctx.fillText(entry.authorName, paddingX + 74, cursorY + 62);

      const timeStr = new Date(entry.createdAt).toLocaleTimeString('zh-TW', {
        hour: '2-digit',
        minute: '2-digit',
      });
      ctx.textAlign = 'right';
      ctx.fillStyle = '#9DA6B8';
      ctx.font = '400 22px "Noto Sans TC", sans-serif';
      ctx.fillText(timeStr, width - paddingX - 40, cursorY + 60);

      let innerY = cursorY + 114;

      // Text
      if (entry.text) {
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(237, 234, 227, 0.92)';
        ctx.font = '400 30px "Noto Sans TC", sans-serif';
        const lines = wrapTextLines(ctx, entry.text, contentWidth - 80);
        for (const line of lines) {
          ctx.fillText(line, paddingX + 40, innerY);
          innerY += 46;
        }
        innerY += 12;
      }

      // Photos row (up to 3)
      if (entry.photos.length > 0) {
        const count = Math.min(3, entry.photos.length);
        const gap = 16;
        const innerW = contentWidth - 80;
        const photoW = (innerW - gap * (count - 1)) / count;
        const photoH = 280;

        entry.photos.slice(0, 3).forEach((src, pIdx) => {
          const img = loadedPhotos.get(src);
          const px = paddingX + 40 + pIdx * (photoW + gap);
          ctx.save();
          roundedRect(ctx, px, innerY, photoW, photoH, 16);
          ctx.clip();

          if (img) {
            // Cover crop
            const scale = Math.max(photoW / img.width, photoH / img.height);
            const drawW = img.width * scale;
            const drawH = img.height * scale;
            const dx = px + (photoW - drawW) / 2;
            const dy = innerY + (photoH - drawH) / 2;
            ctx.drawImage(img, dx, dy, drawW, drawH);
          } else {
            ctx.fillStyle = '#141923';
            ctx.fillRect(px, innerY, photoW, photoH);
          }
          ctx.restore();
        });
      }

      cursorY += boxH + 28;
    });
  }

  // Footer
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(237, 234, 227, 0.5)';
  ctx.font = '400 22px "Noto Sans TC", sans-serif';
  ctx.fillText(
    '言之外 Beyond Words · 每日生活微光紀錄',
    width / 2,
    totalHeight - 54
  );

  return canvas.toDataURL('image/png');
}

export function exportDailyTopicJson(topic: DailyTopicRecord): void {
  const prefix = topic.kind === 'photo' ? 'photo' : 'daily';
  const blob = new Blob([JSON.stringify(topic, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `beyond-words-${prefix}-${topic.dateKey}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

export function parseImportedDailyTopic(raw: string): DailyTopicRecord | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return sanitizeImportedDailyTopic(parsed);
  } catch {
    return null;
  }
}
