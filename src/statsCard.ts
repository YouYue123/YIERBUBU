// 今日统计挂牌：挂在桌宠右上方，显示今天敲了多少下键盘，随按键实时更新。
// 纯 Canvas 2D 矢量，坐标系与主场景相同（600×500）。

import { ink } from './bearScene';

const board = { x: 450, y: 30, width: 128, height: 78, radius: 16 };
const hook = { x: board.x + board.width / 2, y: -6 };
const font = 'ui-rounded, "SF Pro Rounded", "PingFang SC", system-ui, sans-serif';

export function onStatsCard(x: number, y: number): boolean {
  return x >= board.x - 4 && x <= board.x + board.width + 4 && y >= board.y - 4 && y <= board.y + board.height + 4;
}

function drawKeycap(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x - 9, y - 8, 18, 16, 4.5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#f4c9d4';
  ctx.beginPath();
  ctx.roundRect(x - 5.5, y - 5, 11, 7, 2.5);
  ctx.fill();
}

/** 字号随位数收小，六位数也放得下。 */
function fitFont(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): void {
  for (let size = 26; size >= 16; size -= 2) {
    ctx.font = `800 ${size}px ${font}`;
    if (ctx.measureText(text).width <= maxWidth) return;
  }
}

export function drawStatsCard(ctx: CanvasRenderingContext2D, keys: number): void {
  const { x, y, width, height, radius } = board;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 挂绳
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(hook.x, hook.y);
  ctx.lineTo(x + 26, y + 4);
  ctx.moveTo(hook.x, hook.y);
  ctx.lineTo(x + width - 26, y + 4);
  ctx.stroke();

  // 牌子：投影、纸面、顶部色条
  ctx.fillStyle = 'rgba(72,36,28,0.12)';
  ctx.beginPath();
  ctx.roundRect(x + 3, y + 4, width, height, radius);
  ctx.fill();
  ctx.fillStyle = '#fff8f6';
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = '#fbdde4';
  ctx.fillRect(x, y, width, 26);
  ctx.restore();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = ink;
  for (const nailX of [x + 26, x + width - 26]) {
    ctx.beginPath();
    ctx.arc(nailX, y + 5, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // 标题
  const title = '今天敲了';
  ctx.textBaseline = 'middle';
  ctx.font = `800 14px ${font}`;
  const titleLeft = x + width / 2 - (ctx.measureText(title).width + 24) / 2;
  drawKeycap(ctx, titleLeft + 9, y + 15);
  ctx.fillStyle = '#b0566a';
  ctx.textAlign = 'left';
  ctx.fillText(title, titleLeft + 24, y + 15);

  // 次数 + 「下」
  const count = keys.toLocaleString('en-US');
  ctx.font = `700 13px ${font}`;
  const unitWidth = ctx.measureText('下').width;
  fitFont(ctx, count, width - 30 - unitWidth);
  const countWidth = ctx.measureText(count).width;
  const left = x + width / 2 - (countWidth + 4 + unitWidth) / 2;
  ctx.fillStyle = ink;
  ctx.fillText(count, left, y + 52);
  ctx.font = `700 13px ${font}`;
  ctx.fillStyle = '#8a5a4b';
  ctx.fillText('下', left + countWidth + 4, y + 56);
  ctx.restore();
}
