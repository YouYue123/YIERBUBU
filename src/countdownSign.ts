// 倒计时挂牌：挂在桌宠右上方，写着还剩多久、为了什么事；到点后变大，摇一会儿，等人来点。
// 纯 Canvas 2D 矢量，坐标系与主场景相同（600×500）。

import { ink } from './bearScene';
import { isDue, timeLeft } from './countdown';
import type { Countdown } from './desktopApi';
import { easeOutBack } from './drawUtils';

const board = { x: 446, width: 142, height: 86, radius: 16 };
/** 今日统计牌也挂着时，接在它下面。 */
const topOf = (belowStats: boolean) => belowStats ? 122 : 30;
const dueScale = 1.28;
export const signSwingMs = 9_000;
const font = 'ui-rounded, "SF Pro Rounded", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';

export function onCountdownSign(x: number, y: number, belowStats: boolean, due: boolean): boolean {
  const scale = due ? dueScale : 1;
  const right = board.x + board.width + 4;
  const top = topOf(belowStats) - 4;
  return x >= right - board.width * scale - 8 && x <= right && y >= top && y <= top + board.height * scale + 8;
}

/** 事由太长时先缩小字号，还放不下就省略。 */
function fitLabel(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  for (let size = 18; size >= 14; size -= 1) {
    ctx.font = `800 ${size}px ${font}`;
    if (ctx.measureText(text).width <= maxWidth) return text;
  }
  const letters = [...text];
  while (letters.length > 1 && ctx.measureText(`${letters.join('')}…`).width > maxWidth) letters.pop();
  return `${letters.join('')}…`;
}

/** swinging：到点后过了多少毫秒；不摇时传 Infinity。 */
export function drawCountdownSign(
  ctx: CanvasRenderingContext2D, countdown: Countdown, now: number, belowStats: boolean, swinging: number,
): void {
  const due = isDue(countdown, now);
  const { x, width, height, radius } = board;
  const y = topOf(belowStats);
  const middle = x + width / 2;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (due) {
    // 以右上角为准放大，别伸出画面。
    const scale = 1 + (dueScale - 1) * (swinging < 400 ? easeOutBack(swinging / 400) : 1);
    ctx.translate(x + width, y);
    ctx.scale(scale, scale);
    ctx.translate(-x - width, -y);
    if (swinging < signSwingMs) {
      const fade = 1 - swinging / signSwingMs;
      ctx.translate(middle, y - 26);
      ctx.rotate(Math.sin(swinging / 85) * 0.075 * fade);
      ctx.translate(-middle, 26 - y);
    }
  }

  ctx.strokeStyle = ink;
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (belowStats) {
    for (const rope of [x + 30, x + width - 30]) {
      ctx.moveTo(rope, y - 14);
      ctx.lineTo(rope, y + 4);
    }
  } else {
    ctx.moveTo(x + 28, y + 4);
    ctx.lineTo(middle, y - 36);
    ctx.lineTo(x + width - 28, y + 4);
  }
  ctx.stroke();

  ctx.fillStyle = 'rgba(72,36,28,0.12)';
  ctx.beginPath();
  ctx.roundRect(x + 3, y + 4, width, height, radius);
  ctx.fill();
  ctx.fillStyle = due ? '#fff3d1' : '#f8fcf9';
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = due ? '#ffc56e' : '#cfe9dc';
  ctx.fillRect(x, y, width, 31);
  ctx.restore();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = due ? '#7a3d10' : '#2f6350';
  ctx.fillText(fitLabel(ctx, countdown.label, width - 22), middle, y + 17.5);

  const parts = timeLeft(countdown, now);
  const unitFont = `700 15px ${font}`;
  const widthAt = (size: number) => parts.reduce((total, [value, unit]) => {
    ctx.font = `800 ${size}px ${font}`;
    const number = ctx.measureText(value).width;
    ctx.font = unitFont;
    return total + number + (unit ? ctx.measureText(unit).width + 7 : 0);
  }, 0);
  let size = 34;
  while (size > 18 && widthAt(size) > width - 20) size -= 2;
  let left = middle - widthAt(size) / 2;
  ctx.textAlign = 'left';
  for (const [value, unit] of parts) {
    ctx.fillStyle = ink;
    ctx.font = `800 ${size}px ${font}`;
    ctx.fillText(value, left, y + 60);
    left += ctx.measureText(value).width;
    if (!unit) continue;
    ctx.fillStyle = '#6d4a3e';
    ctx.font = unitFont;
    ctx.fillText(unit, left + 3, y + 65);
    left += ctx.measureText(unit).width + 7;
  }
  ctx.restore();
}
