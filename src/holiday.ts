// 节日装饰：按日期给房间、窗外和角色加上圣诞、新年、春节的小布置。
// 纯 Canvas 2D 矢量，坐标系与主场景相同（600×500）。窗户几何取自 scene.ts。

import { ink, type HolidayHat } from './bearScene';
import { windowGeometry, type DayPart, type WindowDecor } from './scene';

export type Holiday = 'christmas' | 'newyear' | 'cny';
export const holidays: readonly Holiday[] = ['christmas', 'newyear', 'cny'];
export const holidayLabels: Record<Holiday, string> = { christmas: '圣诞', newyear: '新年', cny: '春节' };

// 农历正月初一（公历）。表外的年份不显示春节布置。
const lunarNewYear: Record<number, readonly [number, number]> = {
  2026: [2, 17], 2027: [2, 6], 2028: [1, 26], 2029: [2, 13], 2030: [2, 3],
  2031: [1, 23], 2032: [2, 11], 2033: [1, 31], 2034: [2, 19], 2035: [2, 8],
};
const dayMs = 86_400_000;

/** 圣诞：12 月 1–26 日；新年：12 月 27 日–1 月 3 日；春节：除夕前一周到元宵（正月十五）。 */
export function holidayAt(date: Date): Holiday | null {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  if ((month === 12 && day >= 27) || (month === 1 && day <= 3)) return 'newyear';
  if (month === 12) return 'christmas';
  const cny = lunarNewYear[date.getFullYear()];
  if (cny) {
    const start = Date.UTC(date.getFullYear(), cny[0] - 1, cny[1]);
    const today = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    const offset = Math.round((today - start) / dayMs);
    if (offset >= -7 && offset <= 14) return 'cny';
  }
  return null;
}

export const holidayHats: Record<Holiday, HolidayHat> = { christmas: 'santa', newyear: 'party', cny: 'cny' };

const red = '#e8473b';
const gold = '#f5c04a';
const green = '#4f9e5a';
const { frame, glass } = windowGeometry;

// 固定的伪随机雪花，避免每帧跳动。
const snowflakes: readonly [number, number, number][] = (() => {
  let seed = 7;
  const next = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  return Array.from({ length: 26 }, () => [
    glass.left + 4 + next() * (glass.right - glass.left - 8),
    glass.top + 4 + next() * (glass.bottom - glass.top - 10),
    2.4 + next() * 2.4,
  ] as [number, number, number]);
})();

export function holidayWindowDecor(holiday: Holiday): WindowDecor {
  switch (holiday) {
    case 'christmas':
      return { glass: drawSnowfall, frame: drawWindowLights };
    case 'newyear':
      return { glass: (ctx, part) => drawFireworks(ctx, part, ['#ffd66b', '#ff8fb1', '#8fd3ff']) };
    case 'cny':
      return { glass: (ctx, part) => drawFireworks(ctx, part, ['#ffd66b', '#ff6b5b', '#ffb347']) };
  }
}

/** 房间里的布置，画在窗户之后、角色之前。 */
export function drawHolidayRoom(ctx: CanvasRenderingContext2D, holiday: Holiday, date: Date): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (holiday === 'christmas') {
    drawWreath(ctx, 548, 205);
    drawTree(ctx, 560, 410);
  } else if (holiday === 'newyear') {
    const year = date.getMonth() === 11 ? date.getFullYear() + 1 : date.getFullYear();
    drawBunting(ctx, String(year));
  } else {
    drawLantern(ctx, 58, 0);
    drawLantern(ctx, 174, 0);
    drawFuDiamond(ctx, 548, 205);
  }
  ctx.restore();
}

function drawSnowfall(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = 'rgba(90,110,150,0.7)';
  ctx.lineWidth = 1.2;
  for (const [x, y, r] of snowflakes) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

function drawWindowLights(ctx: CanvasRenderingContext2D, part: DayPart): void {
  // 窗台积雪
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  const sillY = frame.bottom - 2;
  ctx.moveTo(frame.left - 10, sillY + 2);
  ctx.bezierCurveTo(frame.left - 10, sillY - 8, frame.left + 30, sillY - 7, frame.left + 50, sillY - 4);
  ctx.bezierCurveTo(frame.left + 90, sillY - 9, frame.left + 140, sillY - 3, frame.left + 170, sillY - 6);
  ctx.bezierCurveTo(frame.right + 6, sillY - 8, frame.right + 12, sillY - 4, frame.right + 10, sillY + 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 三段彩灯挂在窗框上沿
  const hooks = [frame.left + 4, 85, 148, frame.right - 4];
  const hookY = frame.top + 10;
  const colorsCycle = [red, gold, green, '#5aa7e8'];
  let bulb = 0;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.8;
  for (let i = 0; i < hooks.length - 1; i++) {
    const x0 = hooks[i];
    const x1 = hooks[i + 1];
    const cx = (x0 + x1) / 2;
    const sag = hookY + 22;
    ctx.beginPath();
    ctx.moveTo(x0, hookY);
    ctx.quadraticCurveTo(cx, sag, x1, hookY);
    ctx.stroke();
    for (const t of [0.25, 0.5, 0.75]) {
      const x = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * cx + t * t * x1;
      const y = (1 - t) * (1 - t) * hookY + 2 * (1 - t) * t * sag + t * t * hookY;
      const color = colorsCycle[bulb++ % colorsCycle.length];
      if (part === 'night' || part === 'dusk') {
        ctx.fillStyle = `${color}55`;
        ctx.beginPath();
        ctx.arc(x, y + 6, 9, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = ink;
      ctx.fillRect(x - 2, y, 4, 3);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(x, y + 7, 3.6, 4.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.lineWidth = 1.8;
    }
  }
}

function drawFireworks(ctx: CanvasRenderingContext2D, part: DayPart, palette: readonly string[]): void {
  const bursts: readonly [number, number, number][] = [[72, 104, 24], [158, 92, 20], [118, 134, 14]];
  ctx.save();
  ctx.globalAlpha = part === 'day' ? 0.75 : 1;
  ctx.lineCap = 'round';
  bursts.forEach(([x, y, radius], index) => {
    const color = palette[index % palette.length];
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2.2;
    const spokes = 12;
    for (let i = 0; i < spokes; i++) {
      const angle = (i / spokes) * Math.PI * 2 + index * 0.3;
      const inner = radius * 0.35;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(angle) * inner, y + Math.sin(angle) * inner);
      ctx.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + Math.cos(angle) * (radius + 4), y + Math.sin(angle) * (radius + 4), 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#fffbe8';
    ctx.beginPath();
    ctx.arc(x, y, 2.4, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.restore();
}

function drawWreath(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.6;
  ctx.fillStyle = green;
  ctx.beginPath();
  ctx.arc(x, y, 28, 0, Math.PI * 2);
  ctx.arc(x, y, 14, 0, Math.PI * 2, true);
  ctx.fill('evenodd');
  ctx.beginPath();
  ctx.arc(x, y, 28, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, 14, 0, Math.PI * 2);
  ctx.stroke();
  // 叶片纹理
  ctx.strokeStyle = '#3c7f46';
  ctx.lineWidth = 2;
  for (let i = 0; i < 10; i++) {
    const angle = (i / 10) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(angle) * 17, y + Math.sin(angle) * 17);
    ctx.lineTo(x + Math.cos(angle + 0.25) * 25, y + Math.sin(angle + 0.25) * 25);
    ctx.stroke();
  }
  // 浆果
  ctx.fillStyle = red;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.4;
  for (const angle of [-2.4, -1.2, -0.2, 0.9, 2.9, 3.8]) {
    ctx.beginPath();
    ctx.arc(x + Math.cos(angle) * 21, y + Math.sin(angle) * 21, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  // 蝴蝶结
  ctx.fillStyle = red;
  ctx.lineWidth = 2.2;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x, y + 26);
    ctx.quadraticCurveTo(x + side * 16, y + 14, x + side * 15, y + 30);
    ctx.quadraticCurveTo(x + side * 8, y + 32, x, y + 26);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y + 28);
    ctx.lineTo(x + side * 8, y + 44);
    ctx.lineTo(x + side * 3, y + 43);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(x, y + 27, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawTree(ctx: CanvasRenderingContext2D, x: number, base: number): void {
  ctx.fillStyle = 'rgba(72,36,28,0.14)';
  ctx.beginPath();
  ctx.ellipse(x, base + 1, 26, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  // 花盆
  ctx.fillStyle = '#c98a5e';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(x - 12, base - 14);
  ctx.lineTo(x + 12, base - 14);
  ctx.lineTo(x + 9, base);
  ctx.lineTo(x - 9, base);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // 三层树冠，从下往上画
  const tiers: readonly [number, number, number][] = [[base - 62, base - 14, 34], [base - 80, base - 40, 27], [base - 96, base - 62, 20]];
  ctx.fillStyle = green;
  for (const [top, bottom, half] of tiers) {
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.quadraticCurveTo(x + half * 0.5, (top + bottom) / 2, x + half, bottom);
    ctx.quadraticCurveTo(x, bottom + 5, x - half, bottom);
    ctx.quadraticCurveTo(x - half * 0.5, (top + bottom) / 2, x, top);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  // 小球
  const balls: readonly [number, number, string][] = [
    [-16, -22, red], [10, -26, gold], [22, -18, '#5aa7e8'], [-6, -46, '#5aa7e8'], [12, -50, red], [-14, -52, gold], [2, -70, red],
  ];
  ctx.lineWidth = 1.4;
  for (const [dx, dy, color] of balls) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x + dx, base + dy, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  // 星星
  ctx.fillStyle = gold;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i / 10) * Math.PI * 2;
    const r = i % 2 === 0 ? 10 : 4.4;
    const px = x + Math.cos(angle) * r;
    const py = base - 98 + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawBunting(ctx: CanvasRenderingContext2D, label: string): void {
  const start = { x: 4, y: 6 };
  const end = { x: 228, y: 6 };
  const control = { x: 116, y: 34 };
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.quadraticCurveTo(control.x, control.y, end.x, end.y);
  ctx.stroke();
  const flagColors = ['#ffb3c7', '#ffe08a', '#a8e6cf', '#a9d3ff', '#ffc9a3', '#d8c2ff'];
  const characters = [...label];
  const count = characters.length;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 15px ui-rounded, "SF Pro Rounded", system-ui, sans-serif';
  characters.forEach((character, index) => {
    const t = (index + 1) / (count + 1);
    const x = (1 - t) * (1 - t) * start.x + 2 * (1 - t) * t * control.x + t * t * end.x;
    const y = (1 - t) * (1 - t) * start.y + 2 * (1 - t) * t * control.y + t * t * end.y;
    ctx.fillStyle = flagColors[index % flagColors.length];
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(x - 15, y - 1);
    ctx.lineTo(x + 15, y - 1);
    ctx.lineTo(x, y + 32);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.fillText(character, x, y + 10);
  });
}

function drawLantern(ctx: CanvasRenderingContext2D, x: number, top: number): void {
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(x, top);
  ctx.lineTo(x, top + 14);
  ctx.stroke();
  // 上下金色盖
  ctx.fillStyle = gold;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x - 8, top + 13, 16, 6, 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(x - 8, top + 47, 16, 6, 2);
  ctx.fill();
  ctx.stroke();
  // 灯笼身
  ctx.fillStyle = red;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.ellipse(x, top + 33, 19, 15, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#b8322a';
  ctx.lineWidth = 1.6;
  for (const dx of [-9, 0, 9]) {
    ctx.beginPath();
    ctx.moveTo(x + dx * 0.6, top + 19);
    ctx.quadraticCurveTo(x + dx * 1.5, top + 33, x + dx * 0.6, top + 47);
    ctx.stroke();
  }
  // 流苏
  ctx.strokeStyle = gold;
  ctx.lineWidth = 2;
  for (const dx of [-3, 0, 3]) {
    ctx.beginPath();
    ctx.moveTo(x + dx, top + 53);
    ctx.lineTo(x + dx * 1.3, top + 66);
    ctx.stroke();
  }
}

function drawFuDiamond(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = red;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.roundRect(-26, -26, 52, 52, 4);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = gold;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.roundRect(-21, -21, 42, 42, 2);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#ffd66b';
  ctx.font = '900 30px "PingFang SC", "Songti SC", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('福', x, y + 1);
}
