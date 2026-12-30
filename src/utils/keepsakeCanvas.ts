import { TIER_META } from '../data/deck';
import { Card, CardTier, Player } from '../types/game';

export interface KeepsakeInput {
  players: Player[];
  selectedCards: Card[];
  highestTierReached: CardTier;
  totalCardsDiscussed: number;
  date?: Date;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const chars = Array.from(text);
  const lines: string[] = [];
  let current = '';

  for (const ch of chars) {
    const test = current + ch;
    if (ctx.measureText(test).width > maxWidth && current.length > 0) {
      lines.push(current);
      current = ch;
      if (lines.length >= maxLines) {
        const last = lines[lines.length - 1];
        lines[lines.length - 1] = `${last.slice(0, Math.max(1, last.length - 1))}…`;
        return lines;
      }
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawRoundedRect(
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

export async function renderKeepsakeDataUrl(
  input: KeepsakeInput
): Promise<string> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const width = 1080;
  const height = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('無法建立紀念卡畫布');

  const highestMeta = TIER_META[input.highestTierReached];

  // Background midnight velvet gradient
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, '#141923');
  bg.addColorStop(0.55, '#192130');
  bg.addColorStop(1, '#111620');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle ambient halo matching highest tier reached
  const halo = ctx.createRadialGradient(
    width * 0.5,
    360,
    40,
    width * 0.5,
    360,
    620
  );
  halo.addColorStop(0, `${highestMeta.accentHex}33`);
  halo.addColorStop(1, 'rgba(20, 25, 35, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, width, height);

  // Outer fine frame
  ctx.strokeStyle = 'rgba(237, 234, 227, 0.14)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 56, 56, width - 112, height - 112, 36);
  ctx.stroke();

  // Header brand
  const dateObj = input.date ?? new Date();
  const dateText = `${dateObj.getFullYear()}.${String(
    dateObj.getMonth() + 1
  ).padStart(2, '0')}.${String(dateObj.getDate()).padStart(2, '0')}`;

  ctx.textAlign = 'center';
  ctx.fillStyle = highestMeta.accentHex;
  ctx.font = '500 30px "Noto Sans TC", sans-serif';
  ctx.fillText(dateText, width / 2, 168);

  ctx.fillStyle = '#EDEAE3';
  ctx.font = '600 68px "Noto Serif TC", serif';
  ctx.fillText('言之外', width / 2, 260);

  ctx.fillStyle = 'rgba(237, 234, 227, 0.65)';
  ctx.font = '400 28px "Noto Sans TC", sans-serif';
  ctx.fillText('今晚的深度對話印記', width / 2, 316);

  // Divider star
  ctx.strokeStyle = 'rgba(237, 234, 227, 0.2)';
  ctx.beginPath();
  ctx.moveTo(280, 370);
  ctx.lineTo(485, 370);
  ctx.moveTo(595, 370);
  ctx.lineTo(800, 370);
  ctx.stroke();

  ctx.fillStyle = highestMeta.accentHex;
  ctx.font = '500 28px "Noto Sans TC", sans-serif';
  ctx.fillText('✦', width / 2, 379);

  // Players list
  const namesLine = input.players.map((p) => p.name).join('、');
  ctx.fillStyle = 'rgba(237, 234, 227, 0.88)';
  ctx.font = '500 32px "Noto Sans TC", sans-serif';
  const wrappedNames = wrapLines(ctx, `同桌旅人：${namesLine}`, 840, 2);
  let cursorY = 445;
  for (const line of wrappedNames) {
    ctx.fillText(line, width / 2, cursorY);
    cursorY += 48;
  }

  // Session metrics strip
  const statsY = cursorY + 24;
  drawRoundedRect(ctx, 130, statsY, width - 260, 120, 24);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(237, 234, 227, 0.12)';
  ctx.stroke();

  ctx.fillStyle = 'rgba(237, 234, 227, 0.6)';
  ctx.font = '400 24px "Noto Sans TC", sans-serif';
  ctx.fillText('共聊了', width * 0.34, statsY + 46);
  ctx.fillText('最高抵達深度', width * 0.66, statsY + 46);

  ctx.fillStyle = '#EDEAE3';
  ctx.font = '600 36px "Noto Serif TC", serif';
  ctx.fillText(
    `${input.totalCardsDiscussed} 張牌卡`,
    width * 0.34,
    statsY + 94
  );
  ctx.fillStyle = highestMeta.accentHex;
  ctx.fillText(highestMeta.label, width * 0.66, statsY + 94);

  // Selected quote cards (up to 3)
  const cardsToDraw = input.selectedCards.slice(0, 3);
  let cardY = statsY + 178;

  if (cardsToDraw.length === 0) {
    drawRoundedRect(ctx, 116, cardY, width - 232, 340, 28);
    ctx.fillStyle = '#F6F2EB';
    ctx.fill();

    ctx.fillStyle = '#1E232E';
    ctx.font = '600 40px "Noto Serif TC", serif';
    ctx.fillText('謝謝今晚的真誠聆聽', width / 2, cardY + 150);
    ctx.fillStyle = '#535B6B';
    ctx.font = '400 28px "Noto Sans TC", sans-serif';
    ctx.fillText(
      '每一句願意說出口的故事，都是彼此靠近的微光。',
      width / 2,
      cardY + 215
    );
  } else {
    const cardHeight = cardsToDraw.length === 1 ? 420 : cardsToDraw.length === 2 ? 340 : 280;
    const gap = 36;

    for (const card of cardsToDraw) {
      const meta = TIER_META[card.tier];
      drawRoundedRect(ctx, 116, cardY, width - 232, cardHeight, 28);
      ctx.fillStyle = '#F6F2EB';
      ctx.fill();

      // Accent top bar inside card
      ctx.fillStyle = meta.accentHex;
      drawRoundedRect(ctx, 148, cardY + 34, 160, 42, 21);
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#141923';
      ctx.font = '600 22px "Noto Sans TC", sans-serif';
      ctx.fillText(meta.label, 228, cardY + 63);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#737B8A';
      ctx.font = '500 22px "Noto Sans TC", sans-serif';
      ctx.fillText(
        `No. ${String(card.number).padStart(2, '0')}`,
        width - 148,
        cardY + 63
      );

      // Card prompt
      ctx.textAlign = 'left';
      ctx.fillStyle = '#1E232E';
      const fontSize = cardsToDraw.length === 3 ? 33 : 38;
      ctx.font = `600 ${fontSize}px "Noto Serif TC", serif`;
      const lines = wrapLines(ctx, card.prompt, width - 296, 4);
      const lineHeight = fontSize * 1.55;
      const startTextY =
        cardY + 104 + Math.max(0, (cardHeight - 130 - lines.length * lineHeight) / 2) + fontSize;

      lines.forEach((line, idx) => {
        ctx.fillText(line, 148, startTextY + idx * lineHeight);
      });

      cardY += cardHeight + gap;
    }
  }

  // Footer note
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(237, 234, 227, 0.45)';
  ctx.font = '400 24px "Noto Sans TC", sans-serif';
  ctx.fillText(
    '不評判對錯，只帶著善意聆聽每一個故事',
    width / 2,
    height - 148
  );
  ctx.fillStyle = 'rgba(237, 234, 227, 0.72)';
  ctx.font = '500 24px "Noto Sans TC", sans-serif';
  ctx.fillText('言之外 Beyond Words', width / 2, height - 104);

  return canvas.toDataURL('image/png');
}
