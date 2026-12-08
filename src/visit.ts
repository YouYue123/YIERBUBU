import {
  drawBearScene, drawSceneChair, drawWorkstation, ink, type Character, type PawMotion, type Workstation,
} from './bearScene';
import { bell, clamp, clipAboveKeyboard, easeInCubic, easeOutBack, smoothStep } from './drawUtils';
import { deskIdlePoseAt } from './idleActions';
import { keyForCode, keyPoint } from './keyboard';
import { drawMakeupFrame } from './makeup';
import { makeupDurationMs } from './makeupMotion';
import { nosePickDurationMs } from './nosePick';

// 串门：桌宠先缩到键盘后面，另一位从键盘后冒出来表演一个小把戏，再缩回去换桌宠回来。
// 画面上始终只有一个角色。

export type VisitTrick = 'signature' | 'juggle';

export interface Visit {
  host: Character;
  guest: Character;
  trick: VisitTrick;
  startedAt: number;
  // 敲键打断时把把戏截短到这一刻，直接进入离场。
  cutAt?: number;
}

const duckMs = 620;
const popMs = 760;
const hiddenDy = 330;
const juggleMs = 6_000;
const noRub = { x: 0, y: 0, amount: 0 };

export function otherCharacter(character: Character): Character {
  return character === '一二' ? '布布' : '一二';
}

function trickDuration(visit: Visit): number {
  if (visit.trick === 'juggle') return juggleMs + 700;
  return (visit.guest === '一二' ? makeupDurationMs : nosePickDurationMs) + 400;
}

function trickLength(visit: Visit): number {
  return visit.cutAt === undefined ? trickDuration(visit) : Math.min(trickDuration(visit), visit.cutAt);
}

const trickStart = duckMs + popMs;

export function visitDuration(visit: Visit): number {
  return trickStart + trickLength(visit) + duckMs + popMs;
}

// 把把戏截到当前进度；已经在离场阶段就不变。
export function cutVisit(visit: Visit, elapsedMs: number): void {
  const trickElapsed = elapsedMs - trickStart;
  if (trickElapsed < trickLength(visit)) visit.cutAt = Math.max(0, trickElapsed);
}

export function visitLabel(visit: Visit): string {
  return `${visit.guest}来串门了`;
}

function drawDucking(ctx: CanvasRenderingContext2D, character: Character, workstation: Workstation, hidden: number): void {
  drawSceneChair(ctx, character);
  if (hidden < 1) {
    ctx.save();
    clipAboveKeyboard(ctx, -0.5);
    ctx.translate(0, hiddenDy * hidden);
    drawBearScene(ctx, null, null, workstation, character, 'left', noRub, null, undefined, 1, null, true);
    ctx.restore();
  }
  drawWorkstation(ctx, workstation, character);
}

export function drawVisit(ctx: CanvasRenderingContext2D, visit: Visit, elapsedMs: number, workstation: Workstation): void {
  const trickMs = trickLength(visit);
  const leaveStart = trickStart + trickMs;
  const t = elapsedMs;

  if (t < duckMs) {
    drawDucking(ctx, visit.host, workstation, easeInCubic(t / duckMs));
  } else if (t < trickStart) {
    drawDucking(ctx, visit.guest, workstation, 1 - easeOutBack(clamp((t - duckMs) / popMs), 1.4));
  } else if (t < leaveStart) {
    drawTrick(ctx, visit, t - trickStart, workstation);
  } else if (t < leaveStart + duckMs) {
    drawDucking(ctx, visit.guest, workstation, easeInCubic((t - leaveStart) / duckMs));
  } else {
    drawDucking(ctx, visit.host, workstation, 1 - easeOutBack(clamp((t - leaveStart - duckMs) / popMs), 1.4));
  }

  const hello = bell(t, duckMs + popMs * 0.5, trickStart + 250, trickStart + 1_900);
  if (hello > 0) drawBubble(ctx, `${visit.guest}来串门啦～`, hello);
  const bye = bell(t, leaveStart - 500, leaveStart, leaveStart + duckMs * 0.8);
  if (bye > 0) drawBubble(ctx, '拜拜～', bye);
}

function drawTrick(ctx: CanvasRenderingContext2D, visit: Visit, elapsedMs: number, workstation: Workstation): void {
  if (visit.trick === 'signature') {
    const kind = visit.guest === '一二' ? 'makeup' : 'nosePick';
    const idle = deskIdlePoseAt(kind, elapsedMs, false, visit.guest);
    if (idle?.kind === 'makeup') {
      drawMakeupFrame(ctx, workstation, idle.pose);
      return;
    }
    drawBearScene(ctx, null, null, workstation, visit.guest, 'left', noRub, null, undefined, 1,
      idle?.kind === 'nosePick' ? idle : null);
    return;
  }
  drawJuggling(ctx, visit.guest, elapsedMs, workstation);
}

// 零食杂耍：两只前爪搭在键盘上，三样零食在两爪之间交替抛接。
const catchKeys = { left: keyForCode('KeyS')!, right: keyForCode('KeyL')! };
const catchLift = 58;
const throwHeight = 160;
const snackScale = 1.9;
const throwMs = 1_000;
const snackKinds = ['mochi', 'cookie', 'strawberry'] as const;
type Snack = typeof snackKinds[number];

interface SnackFlight {
  snack: Snack;
  x: number;
  y: number;
  spin: number;
  alpha: number;
  scale: number;
}

interface JuggleFrame {
  flights: SnackFlight[];
  sparkles: { x: number; y: number; pop: number }[];
  // 每只爪接到零食时往下一压。
  dip: { left: number; right: number };
}

function catchPoint(side: 'left' | 'right'): { x: number; y: number } {
  const point = keyPoint(catchKeys[side], 0);
  return { x: point.x, y: point.y - catchLift };
}

function juggleFrame(elapsedMs: number): JuggleFrame {
  const frame: JuggleFrame = { flights: [], sparkles: [], dip: { left: 0, right: 0 } };
  const left = catchPoint('left');
  const right = catchPoint('right');
  snackKinds.forEach((snack, index) => {
    const local = elapsedMs - (index / snackKinds.length) * throwMs;
    if (local < 0) return;
    const throwIndex = Math.floor(local / throwMs);
    const u = (local - throwIndex * throwMs) / throwMs;
    const lastThrow = Math.floor((juggleMs - (index / snackKinds.length) * throwMs) / throwMs);
    if (throwIndex > lastThrow) return;
    const rightward = (throwIndex + index) % 2 === 0;
    const from = rightward ? left : right;
    const to = rightward ? right : left;
    const x = from.x + (to.x - from.x) * u;
    const y = from.y + (to.y - from.y) * u - throwHeight * 4 * u * (1 - u);
    let alpha = 1;
    let scale = 1;
    if (throwIndex === 0) {
      // 第一抛从爪心里啵地冒出来。
      const appear = smoothStep(u / 0.18);
      scale = 0.4 + 0.6 * appear;
      alpha = appear;
    }
    if (throwIndex === lastThrow) {
      const pop = smoothStep((u - 0.8) / 0.2);
      alpha *= 1 - pop;
      scale *= 1 + 0.6 * pop;
      if (pop > 0) frame.sparkles.push({ x, y, pop });
    }
    // 落进爪心那一下（以及抛出前那一下）都压一压。
    const landing = bell(u, 0.82, 1, 1.12);
    const launch = throwIndex > 0 ? bell(u, -0.12, 0, 0.14) : 0;
    const landingSide = rightward ? 'right' : 'left';
    const launchSide = rightward ? 'left' : 'right';
    frame.dip[landingSide] = Math.max(frame.dip[landingSide], landing);
    frame.dip[launchSide] = Math.max(frame.dip[launchSide], launch);
    frame.flights.push({ snack, x, y, spin: (throwIndex + u) * (rightward ? 1 : -1) * Math.PI, alpha, scale });
  });
  return frame;
}

function drawJuggling(ctx: CanvasRenderingContext2D, guest: Character, elapsedMs: number, workstation: Workstation): void {
  const frame = juggleFrame(elapsedMs);
  // 前爪先伸到键盘上准备接，结束后放回去。
  const ready = smoothStep(elapsedMs / 280) * (1 - smoothStep((elapsedMs - juggleMs - 80) / 380));
  const paw = (side: 'left' | 'right'): PawMotion => ({
    aim: keyPoint(catchKeys[side], frame.dip[side] * 0.8),
    swing: ready,
    pressDepth: frame.dip[side] * 0.8,
  });
  drawBearScene(ctx, paw('left'), paw('right'), workstation, guest, 'left', noRub, null);
  for (const flight of frame.flights) drawSnack(ctx, flight);
  for (const sparkle of frame.sparkles) drawPopSparkle(ctx, sparkle.x, sparkle.y, sparkle.pop);
}

function drawSnack(ctx: CanvasRenderingContext2D, { snack, x, y, spin, alpha, scale }: SnackFlight): void {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  ctx.rotate(spin);
  ctx.scale(scale * snackScale, scale * snackScale);
  ctx.lineWidth = 1.9;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = ink;
  if (snack === 'mochi') {
    ctx.fillStyle = '#ffd3de';
    ctx.beginPath();
    ctx.ellipse(0, 0, 16, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(-5, -5, 4.5, 3, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(-5, 2, 1.6, 0, Math.PI * 2);
    ctx.arc(5, 2, 1.6, 0, Math.PI * 2);
    ctx.fill();
  } else if (snack === 'cookie') {
    ctx.fillStyle = '#e9b46d';
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#6b3a24';
    for (const [cx, cy] of [[-6, -4], [5, -6], [2, 5], [-4, 7], [8, 2]]) {
      ctx.beginPath();
      ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    const berry = new Path2D('M 0 15 C -14 8 -16 -6 -8 -9 C -4 -10.5 4 -10.5 8 -9 C 16 -6 14 8 0 15 Z');
    ctx.fillStyle = '#f0596b';
    ctx.fill(berry);
    ctx.stroke(berry);
    ctx.fillStyle = '#ffe9a8';
    for (const [cx, cy] of [[-5, -2], [4, -3], [0, 4], [-3, 9], [5, 5]]) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, 1.1, 1.6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    const leaves = new Path2D('M -9 -9 L -3 -15 L 0 -10 L 3 -15 L 9 -9 Z');
    ctx.fillStyle = '#6cbf6a';
    ctx.fill(leaves);
    ctx.stroke(leaves);
  }
  ctx.restore();
}

function drawPopSparkle(ctx: CanvasRenderingContext2D, x: number, y: number, pop: number): void {
  ctx.save();
  ctx.globalAlpha *= 1 - pop;
  ctx.strokeStyle = '#f2a33a';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  const inner = 22 + 22 * pop;
  const outer = inner + 14;
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(angle) * inner, y + Math.sin(angle) * inner);
    ctx.lineTo(x + Math.cos(angle) * outer, y + Math.sin(angle) * outer);
    ctx.stroke();
  }
  ctx.restore();
}

function drawBubble(ctx: CanvasRenderingContext2D, text: string, visibility: number): void {
  ctx.save();
  ctx.globalAlpha *= clamp(visibility * 1.6);
  ctx.font = '700 26px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
  const width = ctx.measureText(text).width + 36;
  const height = 50;
  const x = 22;
  const y = 22;
  const pop = 0.85 + 0.15 * smoothStep(visibility * 2);
  ctx.translate(x + width / 2, y + height / 2);
  ctx.scale(pop, pop);
  ctx.translate(-(x + width / 2), -(y + height / 2));
  const bubble = new Path2D();
  bubble.roundRect(x, y, width, height, 22);
  // 小尾巴指向右下方的角色。
  bubble.moveTo(x + width - 56, y + height - 1);
  bubble.lineTo(x + width - 30, y + height + 20);
  bubble.lineTo(x + width - 34, y + height - 1);
  ctx.fillStyle = '#fffaf3';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3.2;
  ctx.lineJoin = 'round';
  ctx.fill(bubble);
  ctx.stroke(bubble);
  // 把尾巴和气泡接口处的描边盖掉。
  ctx.fillRect(x + width - 54, y + height - 3, 20, 4.5);
  ctx.fillStyle = ink;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 18, y + height / 2 + 1);
  ctx.restore();
}
