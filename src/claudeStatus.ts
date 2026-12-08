// Claude 工作状态气泡：忙碌（三点思考）、需要你（摇摆问号）、完成（对勾 +「好啦！」+ 小铃铛）、出错（「呜…」）。
// 全部为纯 Canvas 2D 矢量，坐标系与主场景相同（600×500），不使用位图或离屏 canvas。

import { ink, outlineWidth } from './bearScene';
import { clamp, easeOutBack, smoothStep } from './drawUtils';

export type ClaudeState = 'idle' | 'busy' | 'attention';

export interface ClaudeStatus {
  state: ClaudeState;
  busyCount: number;
  cwdName?: string | null;
  enabled: boolean;
}

export interface ClaudeDone {
  ok: boolean;
  cwdName?: string | null;
}

type BubbleMode = 'none' | 'busy' | 'attention' | 'done' | 'error';

export const claudeDoneMs = 6_000;
const doneFadeMs = 600;
const enterMs = 240;
const popMs = 420;
const leaveMs = 220;
const jitterFrameMs = 180;

// 气泡锚点在头顶右上方，两颗小尾巴圆点指向头部。
const anchor = { x: 505, y: 82 };
const tailDots: readonly [number, number, number][] = [
  [446, 142, 8.5],
  [430, 160, 5],
];
const bubbleSize: Record<Exclude<BubbleMode, 'none'>, { rx: number; ry: number }> = {
  busy: { rx: 56, ry: 38 },
  attention: { rx: 50, ry: 40 },
  done: { rx: 76, ry: 46 },
  error: { rx: 70, ry: 44 },
};
const bubbleFill: Record<Exclude<BubbleMode, 'none'>, string> = {
  busy: '#ffffff',
  attention: '#fff3d1',
  done: '#ffffff',
  error: '#fff0ee',
};
const badgeFill = '#ff8f7e';
const checkGreen = '#4f9e5d';
const crossRed = '#d9604f';
const bellFill = '#ffd66b';

// 手写字（67×28 字框）：圆润童趣的歪扭笔触，外圈白边 + 双帧轻微抖动，与「摸鱼中…」同一画风。
const haoLaStrokes = new Path2D([
  // 好：女
  'M 6.2 2.2 Q 4.6 8.4 2.6 13.2 Q 7.4 17.4 11.8 23.8',
  'M 10 7.6 Q 8.8 17 2.4 24.6',
  'M 1.2 12.4 Q 7 11.2 12.8 11.6',
  // 好：子
  'M 15.4 4.2 Q 20.6 3.4 24.8 3.8 Q 22.6 7 19.9 9.4',
  'M 19.9 9.4 Q 20.5 17 19.8 24.8 Q 19.2 27 16.4 25.2',
  'M 14.2 14.6 Q 20 13.2 26.4 13.8',
  // 啦：口
  'M 30.6 9.8 Q 30.4 14.2 31 18.6',
  'M 30.6 9.8 Q 34 9 37 9.6 Q 37.2 14 36.6 18 Q 33.6 18.6 31 18.4',
  // 啦：扌
  'M 38.2 9.6 Q 41.8 8.8 45.2 8.4',
  'M 41.8 3.4 Q 42.4 15 41.6 24.4 Q 41 26.4 38.6 24.6',
  'M 38.2 18.8 Q 41.8 16.8 45.4 15',
  // 啦：立
  'M 51.6 2.4 Q 52.4 4 52.8 5.6',
  'M 47 7.8 Q 52.4 7 57.8 7.4',
  'M 49.2 10.6 Q 50.2 14 50.6 17.4',
  'M 55.8 10.2 Q 54.8 14.4 53.2 18',
  'M 46.4 21.6 Q 52.4 20.6 58.4 21',
  // ！
  'M 63.4 3 Q 63.2 11 62.8 17.4',
].join(' '));
const haoLaDots: readonly [number, number][] = [[62.8, 23.6]];

// 「呜…」（46×28 字框）
const wuStrokes = new Path2D([
  // 口
  'M 1.4 9.6 Q 1.2 14 1.8 18.4',
  'M 1.4 9.6 Q 4.8 8.8 7.8 9.4 Q 8 13.8 7.4 17.8 Q 4.4 18.4 1.8 18.2',
  // 鸟
  'M 16.4 1.4 Q 15.4 3.2 13.8 4.6',
  'M 12.6 5.4 Q 18.4 4.6 23.4 5.2 Q 23 9.4 22.4 12.6',
  'M 12.6 5.4 Q 12.8 11 13.2 16.4',
  'M 17.4 8.2 Q 18.6 9 19.4 10.4',
  'M 13.2 16.4 Q 19.6 15.6 25.6 15.8 Q 25.4 22 23.8 25.6 Q 22.4 27.2 19.6 25.2',
  'M 10.8 20.6 Q 16 19.6 20.8 19.4',
].join(' '));
const wuDots: readonly [number, number][] = [[31, 22.8], [37.4, 23.2], [43.6, 22.6]];

const checkPath = new Path2D('M 2 12 Q 6.4 15.4 9 20.6 Q 14.6 8.6 22 1.8');
const crossPath = new Path2D('M 2 2.6 Q 9 9.4 16.4 16.6 M 16.2 2.2 Q 9.4 9.8 2.4 16.8');
const questionPath = new Path2D('M -9 -10 Q -9 -21 1 -21 Q 11 -21 11 -11 Q 11 -4.6 4.2 -1.4 Q 0.6 0.6 0.8 6.4');

export class ClaudeOverlay {
  status: ClaudeStatus = { state: 'idle', busyCount: 0, enabled: true };
  private done: { at: number; ok: boolean } | null = null;
  private shown: { mode: BubbleMode; at: number } = { mode: 'none', at: 0 };
  private leaving: { mode: Exclude<BubbleMode, 'none'>; at: number; count: number } | null = null;

  setStatus(status: ClaudeStatus): void {
    this.status = status;
  }

  notifyDone(ok: boolean, now: number): void {
    this.done = { at: now, ok };
  }

  /** 点一下桌宠可提前收起完成气泡，返回是否收起了。 */
  dismissDone(now: number): boolean {
    if (!this.done || now - this.done.at >= claudeDoneMs) return false;
    this.done = null;
    this.sync(now);
    // 主动点掉时不再播放退场淡出。
    if (this.leaving && (this.leaving.mode === 'done' || this.leaving.mode === 'error')) this.leaving = null;
    return true;
  }

  mode(now: number): BubbleMode {
    // 等你批准比「刚完成」更要紧，优先显示。
    if (this.status.state === 'attention') return 'attention';
    if (this.done && now - this.done.at < claudeDoneMs) return this.done.ok ? 'done' : 'error';
    if (this.status.state === 'busy') return 'busy';
    return 'none';
  }

  /** 气泡还在显示或在做进出场动画时，需要继续逐帧绘制。 */
  animating(now: number): boolean {
    return this.mode(now) !== 'none' || (this.leaving !== null && now - this.leaving.at < leaveMs);
  }

  /** 完成气泡在什么时候到期（减少动态效果时用定时器重绘）。 */
  doneEndsIn(now: number): number | null {
    return this.done ? Math.max(0, this.done.at + claudeDoneMs - now) : null;
  }

  /** 点在气泡（含尾巴）上。 */
  hitTest(x: number, y: number, now: number): boolean {
    const mode = this.mode(now);
    if (mode === 'none') return false;
    const { rx, ry } = bubbleSize[mode];
    const inBubble = ((x - anchor.x) / rx) ** 2 + ((y - anchor.y) / ry) ** 2 <= 1;
    return inBubble || tailDots.some(([cx, cy, r]) => Math.hypot(x - cx, y - cy) <= r + 4);
  }

  private sync(now: number): void {
    const mode = this.mode(now);
    if (mode === this.shown.mode) return;
    const previous = this.shown.mode;
    // 完成气泡自然到期时已经自己淡出，不用再叠一次退场。
    const expiredDone = (previous === 'done' || previous === 'error') && this.done !== null
      && now - this.done.at >= claudeDoneMs;
    this.leaving = previous === 'none' || expiredDone ? null : { mode: previous, at: now, count: this.status.busyCount };
    this.shown = { mode, at: now };
    if (expiredDone) this.done = null;
  }

  draw(ctx: CanvasRenderingContext2D, now: number, reducedMotion: boolean): void {
    this.sync(now);
    if (this.leaving && !reducedMotion) {
      const t = (now - this.leaving.at) / leaveMs;
      if (t >= 1) this.leaving = null;
      else drawBubble(ctx, this.leaving.mode, now, 1 - smoothStep(t), 1 - 0.12 * t, this.leaving.count, true);
    } else {
      this.leaving = null;
    }

    const { mode, at } = this.shown;
    if (mode === 'none') return;
    const elapsed = now - at;
    let scale = 1;
    let alpha = 1;
    if (!reducedMotion) {
      if (mode === 'done' || mode === 'error') {
        // 「啵」地弹出：先压小再回弹过冲。
        scale = 0.45 + 0.55 * easeOutBack(elapsed / popMs, 2.6);
        alpha = smoothStep(elapsed / 120);
      } else {
        scale = 0.7 + 0.3 * easeOutBack(elapsed / enterMs);
        alpha = smoothStep(elapsed / enterMs);
      }
    }
    if ((mode === 'done' || mode === 'error') && this.done) {
      const remaining = this.done.at + claudeDoneMs - now;
      alpha *= reducedMotion ? 1 : smoothStep(remaining / doneFadeMs);
    }
    drawBubble(ctx, mode, reducedMotion ? 0 : now, alpha, scale, this.status.busyCount, reducedMotion, elapsed);
  }
}

function drawBubble(
  ctx: CanvasRenderingContext2D,
  mode: Exclude<BubbleMode, 'none'>,
  now: number,
  alpha: number,
  scale: number,
  busyCount: number,
  still: boolean,
  elapsed = Infinity,
): void {
  if (alpha <= 0.01) return;
  const { rx, ry } = bubbleSize[mode];
  ctx.save();
  ctx.globalAlpha *= clamp(alpha);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.translate(anchor.x, anchor.y);
  ctx.scale(scale, scale);
  ctx.translate(-anchor.x, -anchor.y);

  // 气泡本体 + 尾巴圆点
  ctx.fillStyle = bubbleFill[mode];
  ctx.strokeStyle = ink;
  ctx.lineWidth = outlineWidth;
  for (const [x, y, r] of tailDots) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.ellipse(anchor.x, anchor.y, rx, ry, -0.04, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  switch (mode) {
    case 'busy':
      drawThinkingDots(ctx, still ? 0 : now);
      if (busyCount > 1) drawBadge(ctx, anchor.x + rx * 0.78, anchor.y - ry * 0.78, busyCount);
      break;
    case 'attention':
      drawQuestion(ctx, still ? 0 : now);
      break;
    case 'done':
      drawDone(ctx, now, still, elapsed);
      break;
    case 'error':
      drawError(ctx, now, still);
      break;
  }
  ctx.restore();
}

function drawThinkingDots(ctx: CanvasRenderingContext2D, now: number): void {
  const cycleMs = 1_100;
  ctx.fillStyle = ink;
  for (let i = 0; i < 3; i++) {
    // 三颗点依次弹跳，每颗只在自己那一小段时间里跳起。
    const phase = ((now / cycleMs - i * 0.16) % 1 + 1) % 1;
    const hop = now === 0 ? 0 : Math.sin(Math.PI * clamp(phase / 0.36)) * 9;
    ctx.beginPath();
    ctx.arc(anchor.x - 22 + i * 22, anchor.y + 4 - hop, 6.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBadge(ctx: CanvasRenderingContext2D, x: number, y: number, count: number): void {
  ctx.fillStyle = badgeFill;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(x, y, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 18px ui-rounded, "SF Pro Rounded", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(count > 9 ? '9+' : String(count), x, y + 1);
}

function drawQuestion(ctx: CanvasRenderingContext2D, now: number): void {
  const swing = now === 0 ? 0 : Math.sin(now / 1_400 * Math.PI * 2) * 0.2;
  ctx.save();
  ctx.translate(anchor.x, anchor.y + 6);
  ctx.rotate(swing);
  ctx.scale(1.25, 1.25);
  inkStroke(ctx, questionPath, [[0.8, 14]], 5.4, 9.6);
  ctx.restore();
}

function drawDone(ctx: CanvasRenderingContext2D, now: number, still: boolean, elapsed: number): void {
  const variant = still ? 0 : Math.floor(now / jitterFrameMs) % 2;
  // 对勾在弹出后一笔画出。
  const checkProgress = still ? 1 : smoothStep((elapsed - 160) / 260);
  ctx.save();
  ctx.translate(anchor.x - 62, anchor.y - 14);
  jitter(ctx, variant);
  ctx.scale(1.2, 1.2);
  if (checkProgress > 0) {
    ctx.setLineDash([60 * checkProgress, 80]);
    inkStroke(ctx, checkPath, [], 5.6, 10, checkGreen);
    ctx.setLineDash([]);
  }
  ctx.translate(27, 0);
  inkStroke(ctx, haoLaStrokes, haoLaDots, 3.6, 8.4);
  ctx.restore();
  drawBell(ctx, still ? 0 : now, elapsed);
}

function drawError(ctx: CanvasRenderingContext2D, now: number, still: boolean): void {
  const variant = still ? 0 : Math.floor(now / jitterFrameMs) % 2;
  ctx.save();
  ctx.translate(anchor.x - 48, anchor.y - 14);
  jitter(ctx, variant);
  ctx.scale(1.2, 1.2);
  inkStroke(ctx, crossPath, [], 5, 9.4, crossRed);
  ctx.translate(26, 0);
  inkStroke(ctx, wuStrokes, wuDots, 3.6, 8.4);
  ctx.restore();
}

/** 小铃铛挂在气泡右上角，弹出后叮叮当当摇几下再慢慢停住。 */
function drawBell(ctx: CanvasRenderingContext2D, now: number, elapsed: number): void {
  const ring = now === 0 ? 0 : Math.sin(now / 95) * 0.42 * Math.exp(-Math.max(0, elapsed - 200) / 1_400);
  ctx.save();
  ctx.translate(anchor.x + 66, anchor.y - 46);
  ctx.rotate(0.22 + ring);
  ctx.lineWidth = 3;
  ctx.strokeStyle = ink;
  ctx.fillStyle = bellFill;
  // 顶环
  ctx.beginPath();
  ctx.arc(0, -2, 3.6, 0, Math.PI * 2);
  ctx.stroke();
  // 钟体
  ctx.beginPath();
  ctx.moveTo(-13, 22);
  ctx.quadraticCurveTo(-11, 18, -10.4, 12);
  ctx.bezierCurveTo(-10, 2, -6, 1.4, 0, 1.4);
  ctx.bezierCurveTo(6, 1.4, 10, 2, 10.4, 12);
  ctx.quadraticCurveTo(11, 18, 13, 22);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // 钟锤
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(Math.sin(ring * 2) * 2.4, 25, 3.4, 0, Math.PI * 2);
  ctx.fill();
  // 高光
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-5.6, 7);
  ctx.quadraticCurveTo(-6.4, 11, -6.6, 15);
  ctx.stroke();
  ctx.restore();
}

function jitter(ctx: CanvasRenderingContext2D, variant: number): void {
  if (variant === 1) {
    ctx.translate(0.7, -0.5);
    ctx.rotate(0.014);
  } else {
    ctx.translate(-0.3, 0.3);
    ctx.rotate(-0.008);
  }
}

/** 先描白边再描深棕笔触，让字在暗色桌面上也清楚。 */
function inkStroke(
  ctx: CanvasRenderingContext2D,
  path: Path2D,
  dots: readonly (readonly [number, number])[],
  width: number,
  edge: number,
  color = ink,
): void {
  for (const [stroke, lineWidth, dotRadius] of [['#ffffff', edge, edge * 0.62], [color, width, width * 0.72]] as const) {
    ctx.strokeStyle = stroke;
    ctx.fillStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke(path);
    for (const [x, y] of dots) {
      ctx.beginPath();
      ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
