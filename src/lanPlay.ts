// 双人互动的画面：窗户上的便利贴、对方揉头时飘来的爱心、两边同时揉头的「贴贴」，以及发送结果。
// 都叠在场景最上层，不影响桌宠正在做的事。

import { ink, type Character } from './bearScene';
import { clamp, easeInCubic, easeOutBack, oval, plateau, smoothStep } from './drawUtils';
import { drawTextNote, noteSize, pinnedPose } from './stickyNote';
import type { Prank } from './visit';

/** `id` 是小本本里的那一张；浏览器预览里没有。 */
export interface LanNote {
  id?: string;
  text: string;
}
export type LanAction = { kind: 'prank'; prank: Prank } | ({ kind: 'note' } & LanNote) | { kind: 'rub' };
export type LanIncoming = LanAction & { from: Character };
export type LanSent = LanAction & { outcome: 'shown' | 'quiet' | 'offline' | 'lost' };

const maxNotes = 6;
/** 看得到便利贴的人动过键鼠后，再留这么久就自己掉下来；人不在时一直留着。 */
const noteStayMs = 60_000;
const noteFallMs = 900;
const heartMs = 1_900;
const cuddleMs = 3_800;
const cuddleGapMs = 7_000;
const toastMs = 2_400;
/** 最近这么久内收到过对方揉头，就算两边同时在揉。 */
const together = 2_000;
const heartColors = ['#ff8fa3', '#f2688a', '#ffb3c1'];
const heartPath = new Path2D('M 0 9 C -5 4 -11 0 -11 -5 C -11 -11 -3.5 -12 0 -6 C 3.5 -12 11 -11 11 -5 C 11 0 5 4 0 9 Z');
const font = 'ui-rounded, "SF Pro Rounded", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';

interface PinnedNote extends LanNote {
  /** 露在最上面之后，第一次有人动键鼠的时刻。 */
  seenAt?: number;
}

interface Heart {
  at: number;
  x: number;
  y: number;
  sway: number;
  size: number;
  color: string;
}

export function sentText(sent: LanSent): string {
  if (sent.outcome === 'quiet') return 'TA 在勿扰中';
  if (sent.outcome === 'offline') return 'TA 不在线';
  if (sent.outcome === 'lost') return '没送到…';
  if (sent.kind === 'note') return '便利贴送到啦';
  if (sent.kind === 'rub') return '';
  return { bonk: '砸中啦！', note: '贴上啦！', lights: '灯关啦！' }[sent.prank];
}

/** 开了「减少动态效果」时不演串门，用一句话代替。 */
export function prankText(prank: Prank): string {
  return { bonk: 'TA 朝你扔了纸团', note: 'TA 贴了张鬼脸', lights: 'TA 关了你的灯' }[prank];
}

export class LanOverlay {
  private notes: PinnedNote[] = [];
  private falling: { text: string; at: number } | null = null;
  private hearts: Heart[] = [];
  private toast: { text: string; at: number } | null = null;
  private cuddle: { at: number; pair: readonly [Character, Character] } | null = null;
  private peerRubAt = -Infinity;
  private peer: Character = '布布';

  pin({ id, text }: LanNote): void {
    // 被盖住的那张等重新露出来再算时间。
    const covered = this.notes.at(-1);
    if (covered) covered.seenAt = undefined;
    this.notes.push({ id, text });
    if (this.notes.length > maxNotes) this.notes.shift();
  }

  /** 有人动了键鼠。最上面那张刚开始计时时返回 true。 */
  markSeen(now: number): boolean {
    const top = this.notes.at(-1);
    if (!top || top.seenAt !== undefined) return false;
    top.seenAt = now;
    return true;
  }

  /** 最上面那张还要留多久；没在计时返回 null。 */
  noteRemaining(now: number): number | null {
    const seenAt = this.notes.at(-1)?.seenAt;
    return seenAt === undefined ? null : Math.max(0, seenAt + noteStayMs - now);
  }

  /** 最上面那张飘落。 */
  dropNote(now: number): LanNote | undefined {
    const note = this.notes.pop();
    if (note) this.falling = { text: note.text, at: now };
    return note;
  }

  /** 在小本本里删掉了，窗户上的也揭下来。 */
  unpin(id: string): void {
    this.notes = this.notes.filter((note) => note.id !== id);
  }

  /** 点在便利贴上就揭下最上面一张。 */
  peel(x: number, y: number): LanNote | undefined {
    const half = noteSize / 2;
    if (this.notes.length === 0 || Math.abs(x - pinnedPose.x) > half || Math.abs(y - pinnedPose.y) > half) return undefined;
    return this.notes.pop();
  }

  peerRubbed(from: Character, now: number): void {
    this.peerRubAt = now;
    this.peer = from;
    for (let i = 0; i < 3; i += 1) {
      this.hearts.push({
        at: now + i * 260,
        x: 120 + Math.random() * 330,
        y: 235 - Math.random() * 70,
        sway: Math.random() * Math.PI * 2,
        size: 1.3 + Math.random() * 0.9,
        color: heartColors[Math.floor(Math.random() * heartColors.length)],
      });
    }
    // 对方一直揉也不会越堆越多。
    if (this.hearts.length > 24) this.hearts.splice(0, this.hearts.length - 24);
  }

  /** 自己正在揉头时调用；对方也刚揉过，就一起「贴贴」。 */
  tryCuddle(own: Character, now: number): boolean {
    if (now - this.peerRubAt > together || (this.cuddle && now - this.cuddle.at < cuddleGapMs)) return false;
    this.cuddle = { at: now, pair: own === '一二' ? [own, this.peer] : [this.peer, own] };
    return true;
  }

  say(text: string, now: number): void {
    if (text) this.toast = { text, at: now };
  }

  animating(now: number): boolean {
    return this.hearts.some(({ at }) => now - at < heartMs)
      || (this.toast !== null && now - this.toast.at < toastMs)
      || (this.cuddle !== null && now - this.cuddle.at < cuddleMs)
      || (this.falling !== null && now - this.falling.at < noteFallMs);
  }

  /** still：开了「减少动态效果」，只画静止的样子。 */
  draw(ctx: CanvasRenderingContext2D, now: number, still: boolean): void {
    this.hearts = this.hearts.filter(({ at }) => now - at < heartMs);
    if (this.toast && now - this.toast.at >= toastMs) this.toast = null;

    // 下面压着的便利贴露出一点边。
    this.notes.forEach(({ text }, index) => {
      const depth = Math.min(3, this.notes.length - 1 - index);
      drawTextNote(ctx, text, {
        x: pinnedPose.x + depth * 3, y: pinnedPose.y - depth * 5,
        angle: pinnedPose.angle + (depth === 0 ? 0 : (depth % 2 ? 0.09 : -0.07)),
      });
    });
    if (this.falling) {
      const u = (now - this.falling.at) / noteFallMs;
      if (u >= 1 || still) this.falling = null;
      else {
        ctx.save();
        ctx.globalAlpha *= 1 - smoothStep((u - 0.5) / 0.5);
        drawTextNote(ctx, this.falling.text, {
          x: pinnedPose.x + Math.sin(u * 6) * 16, y: pinnedPose.y + 240 * easeInCubic(u),
          angle: pinnedPose.angle + Math.sin(u * 5) * 0.25,
        });
        ctx.restore();
      }
    }
    if (this.cuddle) {
      const elapsed = now - this.cuddle.at;
      if (elapsed < cuddleMs) drawCuddle(ctx, this.cuddle.pair, still ? cuddleMs / 2 : elapsed, still);
    }
    for (const heart of this.hearts) drawFloatingHeart(ctx, heart, still ? heartMs * 0.4 : now - heart.at);
    if (this.toast) drawToast(ctx, this.toast.text, still ? toastMs / 2 : now - this.toast.at);
  }
}

function drawHeart(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string, tilt = 0): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.scale(size, size);
  ctx.fillStyle = color;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.8 / size;
  ctx.lineJoin = 'round';
  ctx.fill(heartPath);
  ctx.stroke(heartPath);
  ctx.restore();
}

function drawFloatingHeart(ctx: CanvasRenderingContext2D, heart: Heart, elapsed: number): void {
  if (elapsed <= 0) return;
  const u = elapsed / heartMs;
  ctx.save();
  ctx.globalAlpha *= 1 - smoothStep((u - 0.65) / 0.35);
  const sway = Math.sin(heart.sway + u * 7);
  drawHeart(ctx, heart.x + sway * 14, heart.y - 190 * u, heart.size * easeOutBack(clamp(u / 0.16)), heart.color, sway * 0.22);
  ctx.restore();
}

/** 大爱心里两颗脑袋靠在一起蹭蹭。 */
function drawCuddle(
  ctx: CanvasRenderingContext2D, pair: readonly [Character, Character], elapsed: number, still: boolean,
): void {
  const shown = plateau(elapsed, 0, 320, cuddleMs - 320, cuddleMs);
  if (shown <= 0) return;
  const beat = still ? 0 : Math.sin(elapsed / 170);
  const pop = (elapsed < 420 ? easeOutBack(elapsed / 420) : 1) * (0.97 + 0.03 * beat);
  ctx.save();
  ctx.globalAlpha *= shown;
  ctx.translate(108, 158);
  ctx.scale(pop, pop);
  drawHeart(ctx, 0, 4, 9.2, '#ffc4d0');
  const nuzzle = still ? 0 : Math.sin(elapsed / 210);
  drawTinyHead(ctx, pair[0], -28 + nuzzle * 2, -14, 0.16 + nuzzle * 0.05);
  drawTinyHead(ctx, pair[1], 28 + nuzzle * 2, -14, -0.16 + nuzzle * 0.05);
  ctx.font = `900 25px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#fffaf3';
  ctx.strokeText('贴贴～', 2, 32);
  ctx.fillStyle = '#d9486e';
  ctx.fillText('贴贴～', 2, 32);
  ctx.restore();

  if (still) return;
  for (let i = 0; i < 9; i += 1) {
    const u = (elapsed / 1_700 + i / 9) % 1;
    ctx.save();
    ctx.globalAlpha *= shown * plateau(u, 0, 0.12, 0.6, 1);
    const sway = Math.sin(i * 2.1 + u * 6);
    drawHeart(ctx, 235 + (i * 173) % 320 + sway * 12, 330 - 300 * u, 1 + (i % 3) * 0.4, heartColors[i % 3], sway * 0.25);
    ctx.restore();
  }
}

function drawTinyHead(ctx: CanvasRenderingContext2D, character: Character, x: number, y: number, tilt: number): void {
  const bubu = character === '布布';
  const fur = bubu ? '#e4ad92' : '#fffefd';
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.scale(1.2, 1.2);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.fillStyle = ink;
    oval(ctx, side * 17, -17, 7.5, 7.5);
    if (bubu) {
      ctx.fillStyle = fur;
      oval(ctx, side * 17, -17, 4.8, 4.8);
    }
  }
  ctx.fillStyle = fur;
  oval(ctx, 0, -2, 25.5, 20.5);
  ctx.stroke();
  ctx.fillStyle = bubu ? '#feca8c' : '#ffc2bb';
  oval(ctx, -16, 6, 5, 4.4);
  oval(ctx, 16, 6, 5, 4.4);
  // 眯着眼笑。
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    ctx.moveTo(side * 9 - 4, 1);
    ctx.quadraticCurveTo(side * 9, -4.5, side * 9 + 4, 1);
  }
  ctx.moveTo(-4, 5);
  ctx.quadraticCurveTo(-2, 8.4, 0, 5.3);
  ctx.quadraticCurveTo(2, 8.4, 4, 5);
  ctx.stroke();
  ctx.restore();
}

function drawToast(ctx: CanvasRenderingContext2D, text: string, elapsed: number): void {
  const shown = plateau(elapsed, 0, 180, toastMs - 260, toastMs);
  if (shown <= 0) return;
  ctx.save();
  ctx.globalAlpha *= shown;
  ctx.font = `800 23px ${font}`;
  const width = ctx.measureText(text).width + 32;
  ctx.translate(14, 8 - (1 - shown) * 10);
  ctx.fillStyle = '#fffaf3';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(0, 0, width, 42, 20);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = ink;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 16, 22);
  ctx.restore();
}
