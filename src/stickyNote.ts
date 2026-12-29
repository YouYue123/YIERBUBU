// 写了字的便利贴：串门时飞到脸上，之后贴在窗户上，看过一会儿自己掉，也可以点掉；全文都在小本本里。
// 纯 Canvas 2D 矢量，坐标系与主场景相同（600×500）。

import { ink } from './bearScene';

export const noteSize = 164;
/** 贴在窗户上的位置。 */
export const pinnedPose = { x: 98, y: 152, angle: -0.05 };

const padding = 13;
const maxLetters = 40;
const font = 'ui-rounded, "SF Pro Rounded", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';

/** 便利贴上写不下太多字：换行变空格，太长的只写开头。 */
export function noteFace(text: string): string {
  const letters = [...segmenter.segment(text.replace(/\s+/g, ' ').trim())];
  return letters.length <= maxLetters
    ? letters.map(({ segment }) => segment).join('')
    : `${letters.slice(0, maxLetters - 1).map(({ segment }) => segment).join('')}…`;
}

interface Layout {
  size: number;
  lines: readonly string[];
}

const layouts = new Map<string, Layout>();
const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' });

// 中文逐字、英文按词断行；单个词比一行还长时才拆开。
function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): { lines: string[]; broke: boolean } {
  const lines: string[] = [];
  let line = '';
  let broke = false;
  const push = (piece: string) => {
    if (line && ctx.measureText((line + piece).trimEnd()).width > maxWidth) {
      lines.push(line.trimEnd());
      line = piece.trimStart();
    } else {
      line += piece;
    }
  };
  for (const token of text.match(/[\x21-\x7e]+|\s+|[^\x21-\x7e\s]+/g) ?? []) {
    const word = /^[\x21-\x7e]/.test(token);
    if (word && ctx.measureText(token).width <= maxWidth) {
      push(token);
      continue;
    }
    broke ||= word;
    for (const { segment } of segmenter.segment(token)) push(segment);
  }
  if (line.trim()) lines.push(line.trimEnd());
  return { lines, broke };
}

function layoutOf(ctx: CanvasRenderingContext2D, text: string): Layout {
  const known = layouts.get(text);
  if (known) return known;
  const room = noteSize - padding * 2;
  let best: Layout = { size: 16, lines: [] };
  for (let size = 38; size >= 16; size -= 2) {
    ctx.font = `800 ${size}px ${font}`;
    const { lines, broke } = wrap(ctx, text, room);
    best = { size, lines };
    if (lines.length * size * 1.2 <= room - 6 && !(broke && size > 22)) break;
  }
  // 行数不变的前提下收窄，让每行差不多长，免得最后孤零零剩一个字。
  ctx.font = `800 ${best.size}px ${font}`;
  for (let width = room - 6; width > room * 0.45; width -= 6) {
    const { lines, broke } = wrap(ctx, text, width);
    if (lines.length > best.lines.length || broke) break;
    best = { size: best.size, lines };
  }
  if (layouts.size > 20) layouts.clear();
  layouts.set(text, best);
  return best;
}

export function drawTextNote(
  ctx: CanvasRenderingContext2D, text: string, pose: { x: number; y: number; angle: number; scale?: number },
): void {
  const { size, lines } = layoutOf(ctx, text);
  const half = noteSize / 2;
  ctx.save();
  ctx.translate(pose.x, pose.y);
  ctx.rotate(pose.angle);
  ctx.scale(pose.scale ?? 1, pose.scale ?? 1);
  ctx.lineJoin = 'round';
  ctx.fillStyle = 'rgba(72, 36, 28, 0.14)';
  ctx.fillRect(-half + 4, -half + 6, noteSize, noteSize);
  ctx.fillStyle = '#ffe680';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3;
  ctx.beginPath();
  // 右下角翘起一点。
  ctx.moveTo(-half, -half);
  ctx.lineTo(half, -half);
  ctx.lineTo(half, half - 20);
  ctx.lineTo(half - 20, half);
  ctx.lineTo(-half, half);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.fillRect(-half + 1.5, -half + 1.5, noteSize - 3, 15);
  ctx.stroke();
  ctx.fillStyle = '#f5cf4f';
  ctx.beginPath();
  ctx.moveTo(half, half - 20);
  ctx.lineTo(half - 20, half - 20);
  ctx.lineTo(half - 20, half);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.fillStyle = ink;
  ctx.font = `800 ${size}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lineHeight = size * 1.2;
  const top = 5 - (lines.length - 1) * lineHeight / 2;
  lines.forEach((line, index) => ctx.fillText(line, 0, top + index * lineHeight));
  ctx.restore();
}
