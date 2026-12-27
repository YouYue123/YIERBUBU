// Claude 干活时桌宠的表演：表情（眼神、眼镜、点头）和敲键节奏，按 Claude 正在做的事变化。
// 表情由 bearScene 的 drawHead 绘制，坐标是小熊坐标系（头部约 240×200）。

import type { ClaudeActivity } from './claudeStatus';
import { clamp, mix, oval, smoothStep } from './drawUtils';

export type WorkMood = ClaudeActivity | 'attention' | 'done' | 'error' | 'rest';
type Eyes = 'open' | 'happy' | 'sad';

export interface WorkFace {
  dx: number;
  dy: number;
  /** 弧度 */
  rot: number;
  gazeX: number;
  gazeY: number;
  eyeScale: number;
  /** 眼睛睁开的程度，眨眼时短暂归零。 */
  open: number;
  eyes: Eyes;
  glasses: number;
}

const restFace: WorkFace = {
  dx: 0, dy: 0, rot: 0, gazeX: 0, gazeY: 0, eyeScale: 1, open: 1, eyes: 'open', glasses: 0,
};
const doneCheerMs = 2_600;
const blinkEveryMs = 4_300;
const blinkMs = 170;

const wave = (now: number, periodMs: number) => Math.sin(now / periodMs * Math.PI * 2);
/** 0→1→0 的小跳，periodMs 里只在前 hopMs 跳起。 */
const hop = (elapsed: number, periodMs: number, hopMs: number) =>
  Math.sin(Math.PI * clamp((elapsed % periodMs) / hopMs));

function faceFor(mood: WorkMood, now: number, elapsed: number, still: boolean): WorkFace {
  // 减少动态效果时只换表情，不摇头也不跳。
  const sway = (periodMs: number) => still ? 0 : wave(now, periodMs);
  switch (mood) {
    // 望着气泡出神，脑袋慢慢晃。
    case 'thinking':
      return { ...restFace, dx: sway(5_200) * 1.4, dy: -1.2, rot: 0.035 + sway(5_200) * 0.03, gazeX: 5 + sway(5_200) * 1.5, gazeY: -6 };
    case 'editing':
      return { ...restFace, gazeY: 1.6, dy: sway(900) * 0.5 };
    // 敲完回车凑近看结果。
    case 'command':
      return { ...restFace, rot: 0.02, gazeX: 3.5, gazeY: -2.5, dy: 1 };
    // 屏住呼吸盯着试管，紧张得微微发抖。
    case 'testing':
      return { ...restFace, dx: sway(120) * 0.45, rot: 0.025, gazeX: 5.5, gazeY: -5, eyeScale: 1.16 };
    // 戴上眼镜，一行一行地扫读。
    case 'reading': {
      const line = still ? 0.5 : (now % 1_700) / 1_700;
      const scan = line < 0.84 ? line / 0.84 : 1 - smoothStep((line - 0.84) / 0.16);
      return { ...restFace, dx: mix(-0.8, 0.8, scan), rot: 0.01, gazeX: mix(-4.5, 4.5, scan), gazeY: 2.6, glasses: 1 };
    }
    // 眼珠跟着小地球打转。
    case 'web':
      return { ...restFace, rot: 0.03, gazeX: 4.5 + sway(2_600) * 2.4, gazeY: -3.5 + (still ? 0 : Math.cos(now / 2_600 * Math.PI * 2) * 2.4) };
    // 和气泡里的小伙伴一起点头。
    case 'team':
      return { ...restFace, dy: sway(760) * 1.6, rot: 0.02 + sway(1_520) * 0.02, gazeX: 4, gazeY: -3 };
    // 蹦两下叫你看过来。
    case 'attention':
      return { ...restFace, dy: still ? 0 : -5.5 * hop(elapsed, 1_900, 260) - 4 * hop(Math.max(0, elapsed - 300), 1_900, 240), rot: sway(1_900) * 0.03, gazeY: 1, eyeScale: 1.12 };
    case 'done': {
      if (elapsed >= doneCheerMs) return restFace;
      const calm = 1 - smoothStep((elapsed - 1_700) / 900);
      return { ...restFace, dy: still ? 0 : -6 * hop(elapsed, 420, 420) * calm, rot: sway(840) * 0.06 * calm, eyes: 'happy' };
    }
    case 'error':
      return elapsed >= 4_000 ? restFace : { ...restFace, dy: 4.5, rot: -0.045, gazeY: 3, eyes: 'sad' };
    case 'rest':
      return restFace;
  }
}

/** 把表情目标平滑成连续的动作，换活动、被用户打断时都不会跳变。 */
export class WorkActor {
  private face: WorkFace = { ...restFace };
  private mood: WorkMood = 'rest';
  private moodAt = 0;
  private lastAt = 0;

  /** quiet：用户自己在敲键盘，表情让位，只保留眼镜。 */
  update(mood: WorkMood, now: number, still: boolean, quiet: boolean): WorkFace | null {
    if (mood !== this.mood) {
      this.mood = mood;
      this.moodAt = now;
    }
    const goal = faceFor(mood, now, now - this.moodAt, still);
    const target = quiet ? { ...restFace, glasses: goal.glasses } : goal;
    const seconds = clamp((now - this.lastAt) / 1_000, 0, 0.1);
    this.lastAt = now;
    const blend = still ? 1 : 1 - Math.exp(-11 * seconds);
    const slow = still ? 1 : 1 - Math.exp(-6 * seconds);
    const face = this.face;
    for (const key of ['dx', 'dy', 'gazeX', 'gazeY', 'eyeScale'] as const) face[key] += (target[key] - face[key]) * blend;
    face.rot += (target.rot - face.rot) * slow;
    face.glasses += (target.glasses - face.glasses) * slow;
    face.eyes = target.eyes;
    const blink = now % blinkEveryMs;
    face.open = still || mood === 'rest' || blink >= blinkMs ? 1 : 1 - Math.sin(Math.PI * blink / blinkMs);
    return this.settled() ? null : face;
  }

  /** 已经回到普通坐姿，不需要再逐帧绘制。 */
  settled(): boolean {
    const { dx, dy, rot, gazeX, gazeY, eyeScale, glasses, eyes } = this.face;
    const cheering = this.mood === 'done' || this.mood === 'error';
    return (this.mood === 'rest' || cheering) && eyes === 'open' && glasses < 0.01
      && Math.abs(dx) + Math.abs(dy) + Math.abs(gazeX) + Math.abs(gazeY) < 0.12
      && Math.abs(rot) < 0.002 && Math.abs(eyeScale - 1) < 0.01;
  }
}

export function drawWorkEye(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, face: WorkFace): void {
  if (face.eyes === 'open') {
    oval(ctx, x, y, rx * face.eyeScale, Math.max(0.9, ry * face.eyeScale * face.open));
    return;
  }
  // 开心是 ^ ^，沮丧是向下弯的闭眼。
  const bend = face.eyes === 'happy' ? -1 : 0.7;
  ctx.save();
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - 8, y - 3.5 * bend);
  ctx.quadraticCurveTo(x, y + 9 * bend, x + 8, y - 3.5 * bend);
  ctx.stroke();
  ctx.restore();
}

/** 圆框眼镜，从额头滑到鼻梁上。镜片垫在眼睛下面，免得把眼珠蒙灰；镜框画在上面。 */
export function drawGlasses(
  ctx: CanvasRenderingContext2D, layer: 'lens' | 'frame', face: WorkFace, leftX: number, rightX: number, y: number,
): void {
  if (face.glasses < 0.01) return;
  const amount = clamp(face.glasses);
  ctx.save();
  ctx.globalAlpha *= smoothStep(amount / 0.5);
  // 眼珠在镜片里转，镜框不跟着眼神走。
  ctx.translate(-face.gazeX * 0.75, -face.gazeY * 0.75 - 26 * (1 - amount));
  ctx.strokeStyle = '#7a4a3c';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  const radius = 18.5;
  if (layer === 'lens') {
    ctx.fillStyle = 'rgba(214,240,250,0.5)';
    oval(ctx, leftX, y, radius, radius);
    oval(ctx, rightX, y, radius, radius);
    ctx.restore();
    return;
  }
  for (const x of [leftX, rightX]) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(leftX + radius, y - 2);
  ctx.quadraticCurveTo((leftX + rightX) / 2, y - 9, rightX - radius, y - 2);
  ctx.moveTo(leftX - radius, y - 3);
  ctx.lineTo(leftX - radius - 7, y - 6);
  ctx.moveTo(rightX + radius, y - 3);
  ctx.lineTo(rightX + radius + 11, y - 6);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 2.6;
  for (const x of [leftX, rightX]) {
    ctx.beginPath();
    ctx.arc(x, y, radius - 5, Math.PI * 1.1, Math.PI * 1.36);
    ctx.stroke();
  }
  ctx.restore();
}

const typingCodes = [
  'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyE', 'KeyR', 'KeyT', 'KeyJ', 'KeyK', 'KeyL', 'KeyU', 'KeyI', 'KeyO', 'KeyN', 'KeyM', 'KeyH', 'Space',
];

export interface WorkTap {
  /** 这一拍要敲的键；没有就是停顿。 */
  code?: string;
  holdMs: number;
  waitMs: number;
  /** 随手点一下，头不转过去看键盘。 */
  glance: boolean;
}

/** 每种活动自己的敲键节奏。 */
export class WorkRhythm {
  private queue: WorkTap[] = [];
  private activity: ClaudeActivity | null = null;

  next(activity: ClaudeActivity): WorkTap {
    if (activity !== this.activity) {
      this.activity = activity;
      this.queue = [];
    }
    if (this.queue.length === 0) this.queue = this.phrase(activity);
    return this.queue.shift()!;
  }

  private phrase(activity: ClaudeActivity): WorkTap[] {
    const random = (min: number, max: number) => min + Math.random() * (max - min);
    const letter = (waitMs: number): WorkTap => ({
      code: typingCodes[Math.floor(Math.random() * typingCodes.length)], holdMs: random(60, 110), waitMs, glance: true,
    });
    const pause = (min: number, max: number): WorkTap => ({ holdMs: 0, waitMs: random(min, max), glance: false });
    switch (activity) {
      case 'editing':
      case 'team':
        return [...Array.from({ length: Math.round(random(8, 18)) }, () => letter(random(110, 260))), pause(700, 1_900)];
      // 一小串命令，重重地敲下回车，然后等结果。
      case 'command':
        return [
          ...Array.from({ length: Math.round(random(4, 7)) }, () => letter(random(90, 150))),
          pause(220, 320),
          { code: 'Enter', holdMs: 220, waitMs: 420, glance: true },
          pause(2_600, 4_200),
        ];
      // 手指在桌上「哒哒哒」。
      case 'thinking':
        return [
          pause(1_800, 3_400),
          ...Array.from({ length: 3 }, () => ({ code: 'KeyD', holdMs: 60, waitMs: 170, glance: false })),
        ];
      // 往下翻页。
      case 'reading':
      case 'web':
        return [pause(1_300, 2_400), { code: 'Space', holdMs: 90, waitMs: 260, glance: false }];
      // 双手不敢动。
      case 'testing':
        return [pause(900, 900)];
    }
  }
}
