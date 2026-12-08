// 番茄钟：桌面右侧的番茄计时器。专注时红色扇形倒计时，休息时变成绿色；到点时叮铃摇晃。
// 纯 Canvas 2D 矢量，坐标系与主场景相同（600×500）。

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

const center = { x: 564, y: 370 };
const tomatoRed = '#f26b5b';
const tomatoShade = '#d9503f';
const leafGreen = '#62b56a';
const breakGreen = '#8fd18f';
const wedgeRed = '#ff9a8c';

/** 番茄的点击范围（场景坐标）。 */
export function onTomato(x: number, y: number): boolean {
  return Math.hypot(x - center.x, y - center.y) <= 30;
}

export function drawFocusTimer(ctx: CanvasRenderingContext2D, view: FocusView, reducedMotion: boolean): void {
  const ringing = view.ringElapsedMs !== null && !reducedMotion;
  const wobble = ringing ? Math.sin(view.ringElapsedMs! / 55) * 0.22 * (1 - view.ringElapsedMs! / focusRingMs) : 0;
  const hop = ringing ? Math.abs(Math.sin(view.ringElapsedMs! / 110)) * 5 * (1 - view.ringElapsedMs! / focusRingMs) : 0;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.translate(center.x, center.y - hop);
  ctx.rotate(wobble);

  // 影子
  ctx.fillStyle = 'rgba(72,36,28,0.14)';
  ctx.beginPath();
  ctx.ellipse(0, 26 + hop, 24, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  // 番茄身体
  ctx.fillStyle = view.phase === 'focus' ? tomatoRed : breakGreen;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.ellipse(0, 4, 26, 22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = view.phase === 'focus' ? tomatoShade : '#6fb46f';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-14, -8);
  ctx.quadraticCurveTo(-20, 4, -14, 16);
  ctx.stroke();

  // 表盘：剩余时间扇形
  const fraction = Math.max(0, Math.min(1, view.remainingMs / view.totalMs));
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(4, 5, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (fraction > 0) {
    ctx.fillStyle = view.phase === 'focus' ? wedgeRed : '#bfe7bf';
    ctx.beginPath();
    ctx.moveTo(4, 5);
    ctx.arc(4, 5, 11, -Math.PI / 2, -Math.PI / 2 + fraction * Math.PI * 2);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(4, 5, 1.8, 0, Math.PI * 2);
  ctx.fill();

  // 叶子与梗
  ctx.fillStyle = leafGreen;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const angle = -Math.PI / 2 + (i / 5) * Math.PI * 2;
    const tip = { x: Math.cos(angle) * 11, y: -16 + Math.sin(angle) * 5 };
    const side = angle + Math.PI / 5;
    if (i === 0) ctx.moveTo(tip.x, tip.y);
    else ctx.lineTo(tip.x, tip.y);
    ctx.lineTo(Math.cos(side) * 4, -16 + Math.sin(side) * 2);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -18);
  ctx.quadraticCurveTo(1, -24, 5, -26);
  ctx.stroke();
  ctx.restore();

  // 剩余分钟（白边深棕字，暗色桌面也看得清）
  const minutes = Math.ceil(view.remainingMs / 60_000);
  const label = view.phase === 'break' ? `休息 ${minutes}′` : `${minutes}′`;
  ctx.save();
  ctx.font = '800 15px ui-rounded, "SF Pro Rounded", "PingFang SC", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#ffffff';
  ctx.strokeText(label, center.x, center.y + 42);
  ctx.fillStyle = ink;
  ctx.fillText(label, center.x, center.y + 42);
  ctx.restore();
}
