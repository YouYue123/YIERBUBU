// Claude 工作状态气泡：干活时画出正在做的事，需要你时摇问号，完成时「好啦！」，出错时「呜…」。
// 全部为纯 Canvas 2D 矢量，坐标系与主场景相同（600×500），不使用位图或离屏 canvas。

import { ink, outlineWidth, type Character } from './bearScene';
import { clamp, easeOutBack, mix, oval, smoothStep } from './drawUtils';
import type { WorkMood } from './claudeWork';

export type ClaudeState = 'idle' | 'busy' | 'attention' | 'waiting';
export type ClaudeActivity = 'thinking' | 'editing' | 'command' | 'testing' | 'reading' | 'web' | 'team';

export interface ClaudeStatus {
  state: ClaudeState;
  activity: ClaudeActivity;
  ask?: 'permission' | 'question' | 'plan' | null;
  activeCount: number;
  cwdName?: string | null;
  enabled: boolean;
}

export interface ClaudeDone {
  ok: boolean;
  cwdName?: string | null;
}

type BubbleMode = 'none' | 'busy' | 'attention' | 'done' | 'error';
type VisibleMode = Exclude<BubbleMode, 'none'>;

export const claudeDoneMs = 6_000;
const doneFadeMs = 600;
const enterMs = 240;
const popMs = 420;
const leaveMs = 220;
const jitterFrameMs = 180;
// Claude 几秒内会换好几种工具，动作至少演这么久再换，免得抽搐。
const activityHoldMs = 2_600;
const thinkingSettleMs = 1_500;

// 气泡锚点在头顶右上方，两颗小尾巴圆点指向头部。
const anchor = { x: 505, y: 82 };
const tailDots: readonly [number, number, number][] = [
  [446, 142, 8.5],
  [430, 160, 5],
];
// 今日统计牌也挂在右上角，挂着时气泡让到它下面。
const loweredShift = { x: 13, y: 86 };
const loweredTail: readonly [number, number, number][] = [
  [470, 132, 7.5],
  [456, 146, 4.5],
];
// 完成气泡更宽，右边还挂着铃铛，下移时往左收一点免得被窗口裁掉。
const wideInset = 11;
function insetOf(mode: VisibleMode, lowered: boolean): number {
  return lowered && (mode === 'done' || mode === 'error') ? wideInset : 0;
}
const bubbleSize: Record<VisibleMode, { rx: number; ry: number }> = {
  busy: { rx: 56, ry: 40 },
  attention: { rx: 50, ry: 40 },
  done: { rx: 76, ry: 46 },
  error: { rx: 70, ry: 44 },
};
const bubbleFill: Record<VisibleMode, string> = {
  busy: '#ffffff',
  attention: '#fff3d1',
  done: '#ffffff',
  error: '#fff0ee',
};
const askText = { permission: '等你确认', question: '想问问你', plan: '看看计划' };
const labelFont = 'ui-rounded, "SF Pro Rounded", "PingFang SC", system-ui, sans-serif';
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

interface BubbleContent {
  activity: ClaudeActivity;
  activityMs: number;
  activeCount: number;
  buddy: Character;
  label: readonly string[];
}

export class ClaudeOverlay {
  status: ClaudeStatus = { state: 'idle', activity: 'thinking', activeCount: 0, enabled: true };
  /** 正在表演的活动，比 Claude 实际的切换慢半拍。 */
  activity: ClaudeActivity = 'thinking';
  /** 右上角被统计牌占着时，气泡往下让。 */
  lowered = false;
  private activityAt = -Infinity;
  private activitySince = -Infinity;
  private done: { at: number; ok: boolean; cwdName?: string | null } | null = null;
  private shown: { mode: BubbleMode; at: number } = { mode: 'none', at: 0 };
  private leaving: { mode: VisibleMode; at: number; label: readonly string[] } | null = null;
  private label: readonly string[] = [];

  setStatus(status: ClaudeStatus, now: number): void {
    if (status.activity !== this.status.activity) this.activitySince = now;
    // 刚开工时直接演当前的活动，不用等上一轮的演完。
    if (this.status.state !== 'busy' && status.state === 'busy') {
      this.activityAt = -Infinity;
      // 已经又开工了，上一轮的「好啦」不用再挂着。
      if (this.status.state === 'idle' && this.done && now - this.done.at > 1_200) this.done = null;
    }
    this.status = status;
  }

  notifyDone(done: ClaudeDone, now: number): void {
    this.done = { at: now, ...done };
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

  mood(now: number): WorkMood {
    const mode = this.mode(now);
    return mode === 'none' ? 'rest' : mode === 'busy' ? this.activity : mode;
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
    const sx = x - (this.lowered ? loweredShift.x : 0) + insetOf(mode, this.lowered);
    const sy = y - (this.lowered ? loweredShift.y : 0);
    const inBubble = ((sx - anchor.x) / rx) ** 2 + ((sy - anchor.y) / ry) ** 2 <= 1;
    const tail = this.lowered ? loweredTail : tailDots;
    return inBubble || tail.some(([cx, cy, r]) => Math.hypot(sx - cx, sy - cy) <= r + 4);
  }

  /** 每帧绘制前调用，更新正在表演的活动和气泡的进退场。 */
  sync(now: number): void {
    const { activity } = this.status;
    if (activity !== this.activity && now - this.activityAt >= activityHoldMs
      && (activity !== 'thinking' || now - this.activitySince >= thinkingSettleMs || this.activityAt === -Infinity)) {
      this.activity = activity;
      this.activityAt = now;
    }
    const mode = this.mode(now);
    const previousLabel = this.label;
    this.label = this.labelFor(mode);
    if (mode === this.shown.mode) return;
    const previous = this.shown.mode;
    // 完成气泡自然到期时已经自己淡出，不用再叠一次退场。
    const expiredDone = (previous === 'done' || previous === 'error') && this.done !== null
      && now - this.done.at >= claudeDoneMs;
    this.leaving = previous === 'none' || expiredDone ? null : { mode: previous, at: now, label: previousLabel };
    this.shown = { mode, at: now };
    if (expiredDone) this.done = null;
  }

  /** 气泡下面的小牌子：等你时说要做什么；同时开着几个会话时带上项目名。 */
  private labelFor(mode: BubbleMode): readonly string[] {
    const { ask, activeCount, cwdName } = this.status;
    if (mode === 'attention') {
      const text = askText[ask ?? 'permission'];
      return activeCount > 1 && cwdName ? [cwdName, text] : [text];
    }
    if ((mode === 'done' || mode === 'error') && activeCount > 0 && this.done?.cwdName) return [this.done.cwdName];
    return [];
  }

  draw(ctx: CanvasRenderingContext2D, now: number, reducedMotion: boolean, character: Character): void {
    ctx.save();
    if (this.lowered) ctx.translate(loweredShift.x, loweredShift.y);
    const tail = this.lowered ? loweredTail : tailDots;
    const content = (label: readonly string[]): BubbleContent => ({
      activity: this.activity, activityMs: now - this.activityAt, activeCount: this.status.activeCount,
      buddy: character === '一二' ? '布布' : '一二', label,
    });
    if (this.leaving && !reducedMotion) {
      const t = (now - this.leaving.at) / leaveMs;
      if (t >= 1) this.leaving = null;
      else drawBubble(ctx, this.leaving.mode, now, 1 - smoothStep(t), 1 - 0.12 * t, content(this.leaving.label), true, tail);
    } else {
      this.leaving = null;
    }

    const { mode, at } = this.shown;
    if (mode !== 'none') {
      const elapsed = now - at;
      const finished = mode === 'done' || mode === 'error';
      let scale = 1;
      let alpha = 1;
      if (!reducedMotion) {
        // 「啵」地弹出：先压小再回弹过冲。
        scale = finished ? 0.45 + 0.55 * easeOutBack(elapsed / popMs, 2.6) : 0.7 + 0.3 * easeOutBack(elapsed / enterMs);
        alpha = smoothStep(elapsed / (finished ? 120 : enterMs));
        if (mode === 'busy' && this.activity === 'editing') drawCodeBits(ctx, now, this.lowered ? loweredShift.y : 0, alpha);
      }
      if (finished && this.done && !reducedMotion) alpha *= smoothStep((this.done.at + claudeDoneMs - now) / doneFadeMs);
      // 彩纸垫在气泡下面，不挡字。
      if (mode === 'done' && !reducedMotion) drawConfetti(ctx, elapsed);
      drawBubble(ctx, mode, reducedMotion ? 0 : now, alpha, scale, content(this.label), reducedMotion, tail, elapsed);
    }
    ctx.restore();
  }
}

function drawBubble(
  ctx: CanvasRenderingContext2D,
  mode: VisibleMode,
  now: number,
  alpha: number,
  scale: number,
  content: BubbleContent,
  still: boolean,
  tail: readonly [number, number, number][],
  elapsed = Infinity,
): void {
  if (alpha <= 0.01) return;
  const { rx, ry } = bubbleSize[mode];
  ctx.save();
  ctx.translate(-insetOf(mode, tail === loweredTail), 0);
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
  for (const [x, y, r] of tail) {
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
      drawActivity(ctx, still ? 0 : now, content);
      if (content.activeCount > 1) drawBadge(ctx, anchor.x + rx * 0.78, anchor.y - ry * 0.78, content.activeCount);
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
  if (content.label.length > 0) drawLabel(ctx, content.label, anchor.y + ry + 5);
  ctx.restore();
}

/** 项目名太长时截断，末尾加省略号。 */
function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const chars = [...text];
  while (chars.length > 1 && ctx.measureText(`${chars.join('')}…`).width > maxWidth) chars.pop();
  return `${chars.join('')}…`;
}

function drawLabel(ctx: CanvasRenderingContext2D, lines: readonly string[], y: number): void {
  const maxWidth = 122;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 16px ${labelFont}`;
  const texts = lines.map(line => fitText(ctx, line, maxWidth));
  const width = Math.max(...texts.map(text => ctx.measureText(text).width)) + 22;
  const height = 8 + texts.length * 20;
  const x = Math.min(anchor.x + 8, 594 - width / 2);
  ctx.beginPath();
  ctx.roundRect(x - width / 2, y - 14, width, height, 13);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.stroke();
  texts.forEach((text, index) => {
    ctx.fillStyle = texts.length > 1 && index === 0 ? '#b0566a' : ink;
    ctx.fillText(text, x, y + 1 + index * 20);
  });
  ctx.restore();
}

function drawActivity(ctx: CanvasRenderingContext2D, now: number, { activity, activityMs, buddy }: BubbleContent): void {
  ctx.save();
  ctx.translate(anchor.x, anchor.y);
  // 换活动时图标「啵」地换出来。
  const pop = now === 0 ? 1 : 0.6 + 0.4 * easeOutBack(activityMs / 260);
  ctx.scale(pop, pop);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3;
  switch (activity) {
    case 'thinking': drawThinking(ctx, now); break;
    case 'editing': drawPencil(ctx, now); break;
    case 'command': drawTerminal(ctx, now); break;
    case 'testing': drawFlask(ctx, now); break;
    case 'reading': drawBook(ctx, now); break;
    case 'web': drawGlobe(ctx, now); break;
    case 'team': drawBuddy(ctx, now, buddy); break;
  }
  ctx.restore();
}

/** 想着想着，偶尔「叮」地亮起一只小灯泡。 */
function drawThinking(ctx: CanvasRenderingContext2D, now: number): void {
  const cycle = now % 7_000;
  const bulb = now === 0 ? 0 : smoothStep((cycle - 5_200) / 220) * (1 - smoothStep((cycle - 6_800) / 200));
  if (bulb < 1) {
    ctx.save();
    ctx.globalAlpha *= 1 - bulb;
    ctx.fillStyle = ink;
    for (let i = 0; i < 3; i++) {
      // 三颗点依次弹跳，每颗只在自己那一小段时间里跳起。
      const phase = ((now / 1_100 - i * 0.16) % 1 + 1) % 1;
      const hop = now === 0 ? 0 : Math.sin(Math.PI * clamp(phase / 0.36)) * 9;
      oval(ctx, -22 + i * 22, 4 - hop, 6.2, 6.2);
    }
    ctx.restore();
  }
  if (bulb <= 0) return;
  ctx.save();
  ctx.globalAlpha *= bulb;
  ctx.scale(0.6 + 0.4 * bulb, 0.6 + 0.4 * bulb);
  ctx.strokeStyle = '#f0a93a';
  ctx.lineWidth = 3;
  const reach = 2 * Math.sin(now / 130);
  for (let i = 0; i < 5; i++) {
    const angle = Math.PI * (1.08 + i * 0.21);
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * 23, -4 + Math.sin(angle) * 23);
    ctx.lineTo(Math.cos(angle) * (29 + reach), -4 + Math.sin(angle) * (29 + reach));
    ctx.stroke();
  }
  ctx.strokeStyle = ink;
  ctx.fillStyle = '#ffe07a';
  ctx.beginPath();
  ctx.moveTo(-6.5, 13);
  ctx.quadraticCurveTo(-7, 8, -11, 4);
  ctx.arc(0, -4, 14, Math.PI * 0.79, Math.PI * 0.21);
  ctx.quadraticCurveTo(7, 8, 6.5, 13);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#d9c2b4';
  ctx.beginPath();
  ctx.roundRect(-6.5, 13, 13, 9, 3);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** 小铅笔一行一行地写。 */
function drawPencil(ctx: CanvasRenderingContext2D, now: number): void {
  const widths = [50, 38, 46];
  const t = now === 0 ? 2.6 : (now / 900) % 3.5;
  ctx.strokeStyle = '#d9a5a0';
  ctx.lineWidth = 4;
  let tip = { x: -26 + widths[2], y: 16 };
  widths.forEach((width, row) => {
    const done = clamp(t - row);
    if (done <= 0) return;
    const y = -16 + row * 16;
    ctx.beginPath();
    ctx.moveTo(-26, y);
    ctx.lineTo(-26 + width * done, y);
    ctx.stroke();
    tip = { x: -26 + width * done, y };
  });
  ctx.translate(tip.x + 1, tip.y);
  ctx.rotate(-0.62 + (now === 0 ? 0 : Math.sin(now / 45) * 0.05));
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.6;
  const part = (fill: string, x: number, width: number) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.rect(x, -5, width, 10);
    ctx.fill();
    ctx.stroke();
  };
  part('#ffc95e', 9, 20);
  part('#ff9fb0', 29, 7);
  ctx.fillStyle = '#fff1dc';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(9, -5);
  ctx.lineTo(9, 5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

/** 小终端：打出命令，光标闪。 */
function drawTerminal(ctx: CanvasRenderingContext2D, now: number): void {
  ctx.fillStyle = '#5a3a32';
  ctx.beginPath();
  ctx.roundRect(-32, -23, 64, 46, 9);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffb3bd';
  oval(ctx, -24, -15.5, 2.6, 2.6);
  ctx.fillStyle = '#ffd98a';
  oval(ctx, -16, -15.5, 2.6, 2.6);
  ctx.fillStyle = '#a9ddb0';
  oval(ctx, -8, -15.5, 2.6, 2.6);
  ctx.strokeStyle = '#a9ddb0';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(-23, -5);
  ctx.lineTo(-16, 1);
  ctx.lineTo(-23, 7);
  ctx.stroke();
  const typed = now === 0 ? 20 : 24 * clamp(((now % 3_600) - 200) / 1_000);
  ctx.strokeStyle = '#fff3ea';
  if (typed > 1) {
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(-8, 3);
    ctx.lineTo(-8 + typed, 3);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (now === 0 || now % 900 < 520) {
    ctx.fillStyle = '#fff3ea';
    ctx.fillRect(-5 + typed, -3, 6, 11);
  }
  // 跑起来以后，底下一条小进度来回跑。
  if (now % 3_600 > 1_400) {
    const x = Math.sin(now / 260) * 17;
    ctx.strokeStyle = '#ffb3bd';
    ctx.beginPath();
    ctx.moveTo(x - 6, 15);
    ctx.lineTo(x + 6, 15);
    ctx.stroke();
  }
}

/** 咕嘟咕嘟的小试管。 */
function drawFlask(ctx: CanvasRenderingContext2D, now: number): void {
  const flask = new Path2D('M -6 -24 L -6 -8 L -20 16 Q -23 24 -14 24 L 14 24 Q 23 24 20 16 L 6 -8 L 6 -24');
  ctx.rotate(now === 0 ? 0 : Math.sin(now / 420) * 0.09);
  ctx.fillStyle = '#f4fbfd';
  ctx.fill(flask);
  ctx.save();
  ctx.clip(flask);
  const slosh = now === 0 ? 0 : Math.sin(now / 420) * 2.4;
  ctx.fillStyle = '#a5dcb2';
  ctx.beginPath();
  ctx.moveTo(-26, 5 + slosh);
  ctx.quadraticCurveTo(0, 5 - slosh * 2, 26, 5 - slosh);
  ctx.lineTo(26, 28);
  ctx.lineTo(-26, 28);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 4; i++) {
    const t = now === 0 ? i / 4 : (now / 1_300 + i * 0.27) % 1;
    ctx.globalAlpha = 0.9 * (1 - t);
    oval(ctx, -9 + i * 6, mix(22, 2, t), 2.4, 2.4);
  }
  ctx.restore();
  ctx.stroke(flask);
  ctx.beginPath();
  ctx.moveTo(-10, -24);
  ctx.lineTo(10, -24);
  ctx.stroke();
  if (now === 0) return;
  // 冒出瓶口的小泡泡。
  const t = (now / 1_700) % 1;
  ctx.save();
  ctx.globalAlpha *= Math.sin(Math.PI * t);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#6fb884';
  ctx.beginPath();
  ctx.arc(3 + Math.sin(t * 7) * 3, -26 - t * 9, 2 + t * 2.4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** 摊开的书，书页一张张翻过去。 */
function drawBook(ctx: CanvasRenderingContext2D, now: number): void {
  const page = (side: number) => {
    const path = new Path2D();
    path.moveTo(0, -14);
    path.quadraticCurveTo(side * 16, -23, side * 33, -15);
    path.lineTo(side * 33, 14);
    path.quadraticCurveTo(side * 16, 7, 0, 16);
    path.closePath();
    return path;
  };
  ctx.fillStyle = '#ff9fb0';
  ctx.beginPath();
  ctx.roundRect(-36, -13, 72, 33, 5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fffaf2';
  for (const side of [-1, 1]) {
    ctx.fill(page(side));
    ctx.stroke(page(side));
  }
  ctx.save();
  ctx.strokeStyle = '#d8bfb4';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    for (const y of [-8, -1]) {
      ctx.moveTo(side * 8, y - 3);
      ctx.quadraticCurveTo(side * 17, y - 7.5, side * 26, y - 4);
    }
  }
  ctx.stroke();
  ctx.restore();
  const flip = now === 0 ? 0 : smoothStep(((now % 1_900) - 1_250) / 600);
  if (flip <= 0 || flip >= 1) return;
  const side = Math.cos(Math.PI * flip);
  const lift = Math.sin(Math.PI * flip) * 13;
  ctx.beginPath();
  ctx.moveTo(0, -14);
  ctx.quadraticCurveTo(side * 16, -23 - lift, side * 33, -15 - lift);
  ctx.lineTo(side * 33, 14 - lift);
  ctx.quadraticCurveTo(side * 16, 7 - lift, 0, 16);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.stroke();
}

/** 转动的小地球，一架纸飞机绕着飞。 */
function drawGlobe(ctx: CanvasRenderingContext2D, now: number): void {
  const angle = now / 2_600 * Math.PI * 2;
  const plane = { x: Math.sin(angle) * 33, y: -Math.sin(angle) * 7 - Math.cos(angle) * 6 };
  const behind = now !== 0 && Math.cos(angle) > 0;
  const drawPlane = () => {
    ctx.save();
    ctx.translate(now === 0 ? 31 : plane.x, now === 0 ? -9 : plane.y);
    const heading = Math.cos(angle) >= 0 ? 1 : -1;
    ctx.scale(heading * (0.35 + 0.65 * Math.abs(Math.cos(angle))) * (behind ? 0.8 : 1), behind ? 0.8 : 1);
    ctx.fillStyle = '#ffffff';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.lineTo(-9, -7);
    ctx.lineTo(-4.5, 0);
    ctx.lineTo(-9, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };
  if (behind) drawPlane();
  ctx.fillStyle = '#a9dcf2';
  oval(ctx, 0, 0, 22, 22);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = '#a5dcb2';
  for (const [offset, y, rx, ry] of [[0, -7, 11, 7], [30, 6, 10, 9], [58, -3, 9, 6], [88, -7, 11, 7]] as const) {
    oval(ctx, ((offset - now / 45) % 88 + 88) % 88 - 30, y, rx, ry, 0.2);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  oval(ctx, -9, -11, 6, 3.4, -0.6);
  ctx.restore();
  ctx.beginPath();
  ctx.arc(0, 0, 22, 0, Math.PI * 2);
  ctx.stroke();
  if (!behind) drawPlane();
}

/** 叫了帮手：另一位在气泡里一起敲键盘。 */
function drawBuddy(ctx: CanvasRenderingContext2D, now: number, buddy: Character): void {
  const bubu = buddy === '布布';
  const fur = bubu ? '#e4ad92' : '#fffefd';
  const nod = now === 0 ? 0 : Math.sin(now / 760 * Math.PI * 2) * 1.6;
  ctx.scale(1.08, 1.08);
  ctx.save();
  ctx.translate(0, nod - 3);
  for (const side of [-1, 1]) {
    ctx.fillStyle = ink;
    oval(ctx, side * 17, -17, 7.5, 7.5);
    if (bubu) {
      ctx.fillStyle = fur;
      oval(ctx, side * 17, -17, 4.8, 4.8);
    }
  }
  ctx.fillStyle = fur;
  ctx.beginPath();
  ctx.ellipse(0, -2, 25.5, 20.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = bubu ? '#feca8c' : '#ffc2bb';
  oval(ctx, -16, 6, 5, 4.4);
  oval(ctx, 16, 6, 5, 4.4);
  ctx.fillStyle = ink;
  oval(ctx, -8.5, 0, 2.8, 3);
  oval(ctx, 8.5, 0, 2.8, 3);
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-4, 4.6);
  ctx.quadraticCurveTo(-2, 8, 0, 4.9);
  ctx.quadraticCurveTo(2, 8, 4, 4.6);
  ctx.stroke();
  ctx.restore();
  // 小键盘和两只轮流敲的爪子。
  ctx.fillStyle = '#ffd9df';
  ctx.beginPath();
  ctx.roundRect(-23, 17, 46, 10, 4);
  ctx.fill();
  ctx.stroke();
  for (const side of [-1, 1]) {
    const tap = now === 0 ? 0 : Math.max(0, Math.sin(now / 95 + (side > 0 ? Math.PI : 0))) * 4.5;
    ctx.fillStyle = bubu ? fur : ink;
    ctx.beginPath();
    ctx.ellipse(side * 11, 16.5 - tap, 6.4, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

const codeBits = ['{ }', ';', '</>', '( )', '=>', '#', '[ ]'];

/** 写代码时，小符号从键盘右侧飘进气泡里。 */
function drawCodeBits(ctx: CanvasRenderingContext2D, now: number, lowered: number, alpha: number): void {
  const periodMs = 3_000;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (let lane = 0; lane < 3; lane++) {
    const time = now / periodMs + lane / 3;
    const t = time % 1;
    const index = Math.floor(time) * 3 + lane;
    const x = 522 + Math.sin(t * 5 + index * 2.1) * 13 + (index % 3 - 1) * 13;
    const y = mix(330 - lowered, 142, t);
    ctx.save();
    ctx.globalAlpha *= alpha * smoothStep(t / 0.15) * (1 - smoothStep((t - 0.78) / 0.22));
    ctx.translate(x, y);
    ctx.rotate(Math.sin(t * 6 + index) * 0.22);
    ctx.font = `800 ${mix(21, 15, t)}px ui-monospace, Menlo, monospace`;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6;
    ctx.strokeText(codeBits[index % codeBits.length], 0, 0);
    ctx.fillStyle = ['#e07f94', '#5fa8a8', '#d99a3f'][index % 3];
    ctx.fillText(codeBits[index % codeBits.length], 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

/** 完成时从气泡后面撒出一把彩纸。 */
function drawConfetti(ctx: CanvasRenderingContext2D, elapsed: number): void {
  const t = (elapsed - 80) / 1_000;
  if (t <= 0 || t >= 1.7) return;
  const palette = ['#ff8fb1', '#ffd66b', '#8fd3ff', '#a5dcb2'];
  ctx.save();
  for (let i = 0; i < 18; i++) {
    // 用序号算出散开的方向，每次都一样，不用存粒子。
    const spread = (i * 0.618) % 1;
    const angle = Math.PI * (1.02 + spread * 0.96);
    const speed = 95 + (i * 37 % 60);
    const fade = 1 - smoothStep((t - 1.1) / 0.6);
    ctx.save();
    ctx.globalAlpha *= fade;
    ctx.translate(
      anchor.x + Math.cos(angle) * (62 + speed * 0.5 * (1 - Math.exp(-2.4 * t))),
      anchor.y + Math.sin(angle) * (34 + speed * 0.6 * (1 - Math.exp(-2.4 * t))) + 105 * t * t,
    );
    ctx.rotate(i + t * (4 + i % 4));
    ctx.fillStyle = palette[i % palette.length];
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.rect(-4.5, -3 * Math.abs(Math.cos(t * 7 + i)), 9, 6 * Math.abs(Math.cos(t * 7 + i)) + 1);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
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
