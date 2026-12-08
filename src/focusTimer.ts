// 番茄钟：专注时从右上方垂下一块挂牌，显示「专注中」和逐秒倒计时；休息时挂牌变绿。
// 到点时挂牌左右摇晃。纯 Canvas 2D 矢量，坐标系与主场景相同（600×500）。

import { ink } from './bearScene';

export type FocusPhase = 'focus' | 'break';

export const focusMs = 25 * 60_000;
export const breakMs = 5 * 60_000;
export const focusRingMs = 2_400;

export interface FocusView {
  phase: FocusPhase;
  remainingMs: number;
  totalMs: number;
  /** 到点叮铃后经过的时间；不在叮铃时为 null。 */
  ringElapsedMs: number | null;
}

const board = { x: 450, y: 30, width: 128, height: 78, radius: 16 };
const hook = { x: board.x + board.width / 2, y: -6 };
const palettes = {
  focus: { accent: '#f26b5b', soft: '#ffd9d2', text: '#c8412f', paper: '#fff8f2' },
  break: { accent: '#62b56a', soft: '#d6f0d4', text: '#3d8a46', paper: '#f6fff4' },
};
const font = 'ui-rounded, "SF Pro Rounded", "PingFang SC", system-ui, sans-serif';

/** 挂牌的点击范围（场景坐标）。 */
export function onFocusSign(x: number, y: number): boolean {
  return x >= board.x - 4 && x <= board.x + board.width + 4 && y >= board.y - 4 && y <= board.y + board.height + 4;
}

const closeButton = { x: board.x + board.width - 15, y: board.y + 13, radius: 8 };

/** 挂牌右上角的结束按钮（场景坐标，略放大点击范围）。 */
export function onFocusSignClose(x: number, y: number): boolean {
  return Math.hypot(x - closeButton.x, y - closeButton.y) <= closeButton.radius + 6;
}

function formatClock(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function drawTomato(ctx: CanvasRenderingContext2D, x: number, y: number, fill: string): void {
  ctx.fillStyle = fill;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(x, y + 1, 8.5, 7.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#62b56a';
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const angle = -Math.PI / 2 + (i / 5) * Math.PI * 2;
    const side = angle + Math.PI / 5;
    const tipX = x + Math.cos(angle) * 5;
    const tipY = y - 5 + Math.sin(angle) * 2.4;
    if (i === 0) ctx.moveTo(tipX, tipY);
    else ctx.lineTo(tipX, tipY);
    ctx.lineTo(x + Math.cos(side) * 2, y - 5 + Math.sin(side));
  }
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

export function drawFocusTimer(ctx: CanvasRenderingContext2D, view: FocusView, reducedMotion: boolean): void {
  const ringing = view.ringElapsedMs !== null && !reducedMotion;
  const fade = ringing ? 1 - view.ringElapsedMs! / focusRingMs : 0;
  const swing = ringing ? Math.sin(view.ringElapsedMs! / 90) * 0.16 * fade : 0;
  const palette = palettes[view.phase];
  const done = view.remainingMs <= 0;
  const title = done ? '完成啦' : view.phase === 'focus' ? '专注中' : '休息一下';

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.translate(hook.x, hook.y);
  ctx.rotate(swing);
  ctx.translate(-hook.x, -hook.y);

  // 挂绳
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(hook.x, hook.y);
  ctx.lineTo(board.x + 26, board.y + 4);
  ctx.moveTo(hook.x, hook.y);
  ctx.lineTo(board.x + board.width - 26, board.y + 4);
  ctx.stroke();

  // 牌子：投影、纸面、顶部色条
  const { x, y, width, height, radius } = board;
  ctx.fillStyle = 'rgba(72,36,28,0.12)';
  ctx.beginPath();
  ctx.roundRect(x + 3, y + 4, width, height, radius);
  ctx.fill();
  ctx.fillStyle = palette.paper;
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = palette.soft;
  ctx.fillRect(x, y, width, 26);
  ctx.restore();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3;
  ctx.stroke();
  // 挂绳钉
  ctx.fillStyle = ink;
  for (const nailX of [board.x + 26, board.x + board.width - 26]) {
    ctx.beginPath();
    ctx.arc(nailX, board.y + 5, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // 标题
  ctx.textBaseline = 'middle';
  ctx.font = `800 14px ${font}`;
  const titleWidth = ctx.measureText(title).width;
  const titleLeft = x + width / 2 - (titleWidth + 22) / 2 - 8;
  drawTomato(ctx, titleLeft + 8, y + 15, view.phase === 'focus' ? palette.accent : '#8fd18f');
  ctx.fillStyle = palette.text;
  ctx.textAlign = 'left';
  ctx.fillText(title, titleLeft + 22, y + 15);

  // 结束按钮
  if (!done) {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(closeButton.x, closeButton.y, closeButton.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(closeButton.x - 3, closeButton.y - 3);
    ctx.lineTo(closeButton.x + 3, closeButton.y + 3);
    ctx.moveTo(closeButton.x + 3, closeButton.y - 3);
    ctx.lineTo(closeButton.x - 3, closeButton.y + 3);
    ctx.stroke();
  }

  // 倒计时
  ctx.textAlign = 'center';
  ctx.font = `800 26px ${font}`;
  ctx.fillStyle = ink;
  ctx.fillText(formatClock(view.remainingMs), x + width / 2, y + 44);

  // 进度条：剩余时间
  const barX = x + 16;
  const barW = width - 32;
  const barY = y + 62;
  ctx.fillStyle = 'rgba(72,36,28,0.12)';
  ctx.beginPath();
  ctx.roundRect(barX, barY, barW, 7, 3.5);
  ctx.fill();
  const fraction = Math.max(0, Math.min(1, view.remainingMs / view.totalMs));
  if (fraction > 0) {
    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.roundRect(barX, barY, Math.max(7, barW * fraction), 7, 3.5);
    ctx.fill();
  }
  ctx.restore();
}
