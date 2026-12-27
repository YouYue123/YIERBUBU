import { drawBearScene, ink, type Character, type HeadRubMotion, type Workstation } from './bearScene';
import { bell, clamp, easeInCubic, easeInOutCubic, easeOutCubic, mix, smoothStep } from './drawUtils';
import { drawTextNote, pinnedPose } from './stickyNote';

// 串门捣乱：另一位始终躲在画面外，只听得见「嘿嘿」，捣乱全靠道具。
// 桌宠照常坐着挨捣乱，最后气鼓鼓地「哼」一声。

export const pranks = ['bonk', 'note', 'lights'] as const;
export type Prank = typeof pranks[number];

export interface Visit {
  host: Character;
  guest: Character;
  prank: Prank;
  startedAt: number;
  // 敲键打断时把捣乱截短到这一刻，直接进入「哼」。
  cutAt?: number;
  /** 真的由配对的另一台电脑发来：就算正在敲键，也至少演到砸中、贴上那一下。 */
  remote?: boolean;
  /** 对方写在便利贴上的字。 */
  text?: string;
}

const reactionMs = 1_800;
const remoteMinMs = 1_600;
const prankMs: Record<Prank, number> = { bonk: 2_600, note: 3_200, lights: 3_000 };
const noRub = { x: 0, y: 0, amount: 0 };

export function otherCharacter(character: Character): Character {
  return character === '一二' ? '布布' : '一二';
}

export function randomPrank(): Prank {
  return pranks[Math.floor(Math.random() * pranks.length)];
}

export function isPrank(value: unknown): value is Prank {
  return pranks.includes(value as Prank);
}

function prankLength(visit: Visit): number {
  const full = prankMs[visit.prank];
  return visit.cutAt === undefined ? full : Math.min(full, visit.cutAt);
}

export function visitDuration(visit: Visit): number {
  return prankLength(visit) + reactionMs;
}

// 把捣乱截到当前进度；已经在「哼」阶段就不变。
export function cutVisit(visit: Visit, elapsedMs: number): void {
  if (elapsedMs < prankLength(visit)) visit.cutAt = Math.max(visit.remote ? remoteMinMs : 0, elapsedMs);
}

export function visitLabel(visit: Visit): string {
  if (visit.text) return `${visit.guest}给${visit.host}贴了便利贴：${visit.text}`;
  const action = { bonk: '朝{host}扔纸团', note: '往{host}脸上贴便利贴', lights: '把{host}的灯关了' }[visit.prank];
  return `${visit.guest}${action.replace('{host}', visit.host)}`;
}

export function drawVisit(ctx: CanvasRenderingContext2D, visit: Visit, elapsedMs: number, workstation: Workstation): void {
  const length = prankLength(visit);
  const t = elapsedMs;
  const p = Math.min(t, length);
  const done = t >= length;

  if (visit.prank === 'bonk') drawBonk(ctx, visit.host, p, done, workstation);
  else if (visit.prank === 'note') drawNote(ctx, visit.host, p, done, t - length, workstation, visit.text);
  else drawLights(ctx, visit.host, p, done, workstation);

  // 躲在左边画面外偷笑。
  const giggleAt = { bonk: 900, note: 900, lights: 500 }[visit.prank];
  // 写了字的便利贴之后要贴到窗户上，气泡早点收，别挡着字。
  const giggle = visit.text ? bell(t, giggleAt, giggleAt + 250, giggleAt + 1_200) : done ? bell(t, length - 400, length, length + 700) : bell(t, giggleAt, giggleAt + 250, length + 600);
  if (giggle > 0) drawBubble(ctx, '嘿嘿～', giggle, 24, 70, 'left');
  const huff = bell(t, length + 150, length + 450, length + reactionMs);
  if (huff > 0 && visit.text) {
    drawBubble(ctx, '收到～', huff, 470, 128, 'left');
  } else if (huff > 0) {
    drawBubble(ctx, '哼！', huff, 470, 128, 'left');
    drawAngerMark(ctx, 432, 96, huff, t);
  }
}

// 被砸、被贴时头一缩、眯成 >_<。
function flinch(amount: number, x = 8, y = 26): HeadRubMotion {
  return { x: x * amount, y: y * amount, amount: clamp(amount), noPaw: true };
}

// ---- 扔纸团：从左边飞进来砸中脑袋，弹开掉出画面，头上冒星星。
const bonkHitMs = 650;
const bonkPoint = { x: 228, y: 92 };

function drawBonk(ctx: CanvasRenderingContext2D, host: Character, p: number, done: boolean, workstation: Workstation): void {
  const hit = bell(p, bonkHitMs - 40, bonkHitMs + 80, bonkHitMs + 700);
  drawBearScene(ctx, null, null, workstation, host, 'left', done ? noRub : flinch(hit), null);
  if (done) return;

  let ball: { x: number; y: number; spin: number } | null = null;
  if (p < bonkHitMs) {
    const u = p / bonkHitMs;
    ball = { x: -40 + (bonkPoint.x + 40) * u, y: 230 + (bonkPoint.y - 230) * u - 120 * 4 * u * (1 - u) * 0.6, spin: u * 6 };
  } else if (p < bonkHitMs + 900) {
    const u = (p - bonkHitMs) / 900;
    ball = { x: bonkPoint.x - 170 * u, y: bonkPoint.y - 70 * u + 520 * u * u, spin: 6 - u * 8 };
  }
  if (ball) drawPaperBall(ctx, ball.x, ball.y, ball.spin);

  const pop = bell(p, bonkHitMs, bonkHitMs + 90, bonkHitMs + 650);
  if (pop > 0) drawPopText(ctx, '咚', bonkPoint.x - 30, bonkPoint.y - 30, pop);
  const dizzy = bell(p, bonkHitMs + 100, bonkHitMs + 400, prankMs.bonk);
  if (dizzy > 0) drawDizzyStars(ctx, p, dizzy);
}

function drawPaperBall(ctx: CanvasRenderingContext2D, x: number, y: number, spin: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(spin);
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = ink;
  ctx.fillStyle = '#fbf7ee';
  const ball = new Path2D('M -22 -6 L -14 -20 L 2 -24 L 17 -16 L 24 0 L 18 16 L 2 23 L -15 19 L -24 6 Z');
  ctx.fill(ball);
  ctx.stroke(ball);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(72, 36, 28, 0.55)';
  ctx.beginPath();
  ctx.moveTo(-12, -10); ctx.lineTo(0, -2); ctx.lineTo(12, -9);
  ctx.moveTo(0, -2); ctx.lineTo(-3, 13);
  ctx.moveTo(6, 6); ctx.lineTo(15, 4);
  ctx.stroke();
  ctx.restore();
}

function drawDizzyStars(ctx: CanvasRenderingContext2D, p: number, visibility: number): void {
  ctx.save();
  ctx.globalAlpha *= clamp(visibility * 1.5);
  for (let i = 0; i < 3; i += 1) {
    const angle = p / 260 + (i * Math.PI * 2) / 3;
    const x = bonkPoint.x + 10 + Math.cos(angle) * 58;
    const y = bonkPoint.y - 6 + Math.sin(angle) * 16;
    drawStar(ctx, x, y, 11);
  }
  ctx.restore();
}

function drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const r = i % 2 === 0 ? size : size * 0.45;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fillStyle = '#ffd34d';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.2;
  ctx.lineJoin = 'round';
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawPopText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, visibility: number): void {
  ctx.save();
  ctx.globalAlpha *= clamp(visibility * 1.4);
  ctx.translate(x, y);
  ctx.rotate(-0.18);
  ctx.scale(0.7 + 0.4 * easeOutCubic(clamp(visibility * 1.5)), 0.7 + 0.4 * easeOutCubic(clamp(visibility * 1.5)));
  ctx.font = '900 34px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#fffaf3';
  ctx.strokeText(text, 0, 0);
  ctx.fillStyle = '#e5484d';
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

// ---- 贴便利贴：一张便利贴转着飞来「啪」地贴在脸上，桌宠甩甩头把它甩掉。
const noteStickMs = 600;
const noteSpot = { x: 270, y: 168 };
const shakeStart = 1_700;

function drawNote(
  ctx: CanvasRenderingContext2D, host: Character, p: number, done: boolean, after: number, workstation: Workstation,
  text?: string,
): void {
  const slap = bell(p, noteStickMs - 30, noteStickMs + 60, noteStickMs + 500);
  const shakeU = clamp((p - shakeStart) / 900);
  const shaking = p >= shakeStart && !done;
  const shake = shaking ? Math.sin(shakeU * Math.PI * 6) * (1 - shakeU) : 0;
  const rub = done ? noRub : shaking
    ? { x: 46 * shake, y: 8, amount: smoothStep(bell(shakeU, 0, 0.08, 1) * 3), noPaw: true }
    : flinch(slap, 4, 18);
  drawBearScene(ctx, null, null, workstation, host, 'left', rub, null);

  // 便利贴的位置：飞入 -> 贴住（跟着甩头）-> 被甩飞落下。
  let note: { x: number; y: number; angle: number; alpha: number } | null = null;
  if (p < noteStickMs) {
    const u = easeOutCubic(p / noteStickMs);
    note = { x: -60 + (noteSpot.x + 60) * u, y: 90 + (noteSpot.y - 90) * u, angle: (1 - u) * -5 - 0.12, alpha: 1 };
  } else {
    // 被甩掉后（或被敲键打断时）飘落出画面。
    const fallStart = shakeStart + 450;
    const fallElapsed = done && p < fallStart ? after : p >= fallStart ? p - fallStart + (done ? after : 0) : null;
    if (fallElapsed === null) {
      note = { x: noteSpot.x + rub.x * 0.6, y: noteSpot.y, angle: -0.12 + rub.x * 0.004, alpha: 1 };
    } else if (text) {
      // 写了字的不扔掉，揭下来贴到窗户上。
      const u = easeInOutCubic(clamp(fallElapsed / 800));
      note = {
        x: mix(noteSpot.x, pinnedPose.x, u),
        y: mix(noteSpot.y, pinnedPose.y, u) - 50 * Math.sin(u * Math.PI),
        angle: mix(-0.12, pinnedPose.angle, u) + 0.3 * Math.sin(u * Math.PI),
        alpha: 1,
      };
    } else if (fallElapsed < 900) {
      const u = fallElapsed / 900;
      note = {
        x: noteSpot.x + 30 * Math.sin(u * 7) + 60 * u,
        y: noteSpot.y + 360 * easeInCubic(u),
        angle: -0.12 + Math.sin(u * 7) * 0.5,
        alpha: 1 - smoothStep((u - 0.75) / 0.25),
      };
    }
  }
  if (note && text) drawTextNote(ctx, text, note);
  else if (note) drawStickyNote(ctx, note);
  if (!done) {
    const pop = bell(p, noteStickMs, noteStickMs + 90, noteStickMs + 600);
    if (pop > 0) drawPopText(ctx, '啪', noteSpot.x - 70, noteSpot.y - 70, pop);
  }
}

function drawStickyNote(ctx: CanvasRenderingContext2D, { x, y, angle, alpha }: { x: number; y: number; angle: number; alpha: number }): void {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = ink;
  ctx.fillStyle = '#ffe680';
  ctx.beginPath();
  ctx.rect(-36, -36, 72, 72);
  ctx.fill();
  ctx.stroke();
  // 顶部一条浅色胶边。
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.fillRect(-34.7, -34.7, 69.4, 12);
  // 便利贴上画了个歪歪扭扭的笑脸。
  ctx.strokeStyle = '#d0603e';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(-11, 2, 2.2, 0, Math.PI * 2);
  ctx.moveTo(13.2, 2);
  ctx.arc(11, 2, 2.2, 0, Math.PI * 2);
  ctx.moveTo(-12, 14);
  ctx.quadraticCurveTo(0, 24, 13, 13);
  ctx.stroke();
  ctx.restore();
}

// ---- 关灯：「啪嗒」一声画面变暗，黑暗里只剩桌宠眨巴的眼睛和一个问号，再「啪嗒」亮回来。
const darkInMs = 450;
const darkOutStart = 2_450;
const hostEyes = { 一二: [{ x: 240, y: 236 }, { x: 344, y: 236 }], 布布: [{ x: 240, y: 236 }, { x: 344, y: 236 }] };

function drawLights(ctx: CanvasRenderingContext2D, host: Character, p: number, done: boolean, workstation: Workstation): void {
  drawBearScene(ctx, null, null, workstation, host, 'left', noRub, null);
  const restore = done ? 1 : smoothStep((p - darkOutStart) / 300);
  const dark = smoothStep(p / 160) * (1 - restore);
  if (dark > 0.01) {
    ctx.save();
    ctx.fillStyle = `rgba(22, 20, 40, ${0.82 * dark})`;
    ctx.fillRect(0, 0, 600, 500);
    // 黑暗里眨巴的眼睛。
    const blink = Math.abs(Math.sin(p / 380)) < 0.12 ? 0.2 : 1;
    ctx.fillStyle = `rgba(255, 255, 255, ${dark})`;
    for (const eye of hostEyes[host]) {
      ctx.beginPath();
      ctx.ellipse(eye.x, eye.y, 7, 9 * blink, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    const question = bell(p, darkInMs + 300, darkInMs + 600, darkOutStart);
    if (question > 0) drawPopText(ctx, '？', 420, 150, question);
  }
  const clickOff = bell(p, 0, 80, 600);
  if (!done && clickOff > 0) drawPopText(ctx, '啪嗒', 70, 220, clickOff);
  const clickOn = bell(p, darkOutStart, darkOutStart + 80, darkOutStart + 600);
  if (!done && clickOn > 0) drawPopText(ctx, '啪嗒', 70, 220, clickOn);
}

function drawAngerMark(ctx: CanvasRenderingContext2D, x: number, y: number, visibility: number, t: number): void {
  const pulse = 1 + 0.12 * Math.sin(t / 90);
  ctx.save();
  ctx.globalAlpha *= clamp(visibility * 1.6);
  ctx.translate(x, y);
  ctx.scale(1.8 * pulse, 1.8 * pulse);
  ctx.strokeStyle = '#e5484d';
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  // 四段向外弯的折角，拼成「💢」青筋。
  for (let i = 0; i < 4; i += 1) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 2);
    ctx.beginPath();
    ctx.moveTo(5, -17);
    ctx.quadraticCurveTo(5, -5, 17, -5);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawBubble(
  ctx: CanvasRenderingContext2D, text: string, visibility: number, x: number, y: number, tail: 'down' | 'left',
): void {
  ctx.save();
  ctx.globalAlpha *= clamp(visibility * 1.6);
  ctx.font = '700 26px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
  const width = ctx.measureText(text).width + 36;
  const height = 50;
  const pop = 0.85 + 0.15 * smoothStep(visibility * 2);
  ctx.translate(x + width / 2, y + height / 2);
  ctx.scale(pop, pop);
  ctx.translate(-(x + width / 2), -(y + height / 2));
  const bubble = new Path2D();
  bubble.roundRect(x, y, width, height, 22);
  ctx.fillStyle = '#fffaf3';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3.2;
  ctx.lineJoin = 'round';
  ctx.fill(bubble);
  ctx.stroke(bubble);
  // 小尾巴是开口路径：填充盖住气泡在尾巴根部的描边，只描两条边。
  const tailPath = new Path2D();
  if (tail === 'down') {
    tailPath.moveTo(x + 30, y + height - 6);
    tailPath.lineTo(x + 40, y + height + 22);
    tailPath.lineTo(x + 54, y + height - 6);
  } else {
    tailPath.moveTo(x + 6, y + 14);
    tailPath.lineTo(x - 20, y + 36);
    tailPath.lineTo(x + 6, y + 34);
  }
  ctx.fill(tailPath);
  ctx.stroke(tailPath);
  ctx.fillStyle = ink;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 18, y + height / 2 + 1);
  ctx.restore();
}
