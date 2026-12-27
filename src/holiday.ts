// 节日装饰：按日期给房间、窗外和角色加上圣诞、新年和中国传统节日的小布置。
// 纯 Canvas 2D 矢量，坐标系与主场景相同（600×500）。窗户几何取自 scene.ts。

import { ink, type HolidayHat } from './bearScene';
import { paint, windowGeometry, type DayPart, type WindowDecor } from './scene';

export type ChineseFestival = 'lantern' | 'qingming' | 'duanwu' | 'qixi' | 'zhongyuan' | 'midautumn' | 'chongyang' | 'dongzhi' | 'laba';
export type Holiday = 'christmas' | 'newyear' | 'cny' | ChineseFestival;
export const holidays: readonly Holiday[] = ['christmas', 'newyear', 'cny', 'lantern', 'qingming', 'duanwu', 'qixi', 'zhongyuan', 'midautumn', 'chongyang', 'dongzhi', 'laba'];
export const holidayLabels: Record<Holiday, string> = { christmas: '圣诞', newyear: '新年', cny: '春节', lantern: '元宵', qingming: '清明', duanwu: '端午', qixi: '七夕', zhongyuan: '中元', midautumn: '中秋', chongyang: '重阳', dongzhi: '冬至', laba: '腊八' };

// 农历正月初一（公历）。表外的年份不显示春节布置。
const lunarNewYear: Record<number, readonly [number, number]> = {
  2026: [2, 17], 2027: [2, 6], 2028: [1, 26], 2029: [2, 13], 2030: [2, 3],
  2031: [1, 23], 2032: [2, 11], 2033: [1, 31], 2034: [2, 19], 2035: [2, 8],
};
const dayMs = 86_400_000;

// 按农历月日定的节日：[节日, 月, 起始日, 结束日]。
const lunarFestivals: readonly [ChineseFestival, number, number, number][] = [
  ['duanwu', 5, 2, 5], ['qixi', 7, 6, 7], ['zhongyuan', 7, 15, 15],
  ['midautumn', 8, 9, 16], ['chongyang', 9, 8, 9], ['laba', 12, 8, 8],
];

/** 系统农历的月、日；闰月或系统不支持农历时返回 null。 */
function lunarDate(date: Date): readonly [number, number] | null {
  try {
    const parts = new Intl.DateTimeFormat('en-u-ca-chinese', { month: 'numeric', day: 'numeric' }).formatToParts(date);
    const month = parts.find(part => part.type === 'month')?.value ?? '';
    const day = parts.find(part => part.type === 'day')?.value ?? '';
    return /^\d+$/.test(month) && /^\d+$/.test(day) ? [Number(month), Number(day)] : null;
  } catch {
    return null;
  }
}

/** 清明（前后各一天）和冬至当天：21 世纪的节气近似公式。 */
function solarTermFestival(year: number, month: number, day: number): ChineseFestival | null {
  const y = year % 100;
  if (month === 4 && Math.abs(day - (Math.floor(y * 0.2422 + 4.81) - Math.floor(y / 4))) <= 1) return 'qingming';
  if (month === 12 && day === Math.floor(y * 0.2422 + 21.94) - Math.floor(y / 4)) return 'dongzhi';
  return null;
}

// 每帧都会查询，同一天只算一次。
let cached: { key: number; holiday: Holiday | null } | null = null;

export function holidayAt(date: Date): Holiday | null {
  const key = date.getFullYear() * 10_000 + date.getMonth() * 100 + date.getDate();
  if (cached?.key !== key) cached = { key, holiday: findHoliday(date) };
  return cached.holiday;
}

/** 圣诞：12 月 1–26 日；新年：12 月 27 日–1 月 3 日；春节：除夕前一周到元宵（正月十五）。单日的传统节日优先，例如冬至当天盖过圣诞。 */
function findHoliday(date: Date): Holiday | null {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const solar = solarTermFestival(date.getFullYear(), month, day);
  if (solar) return solar;
  const lunar = lunarDate(date);
  const festival = lunar && lunarFestivals.find(([, m, from, to]) => m === lunar[0] && lunar[1] >= from && lunar[1] <= to);
  if (festival) return festival[0];
  if ((month === 12 && day >= 27) || (month === 1 && day <= 3)) return 'newyear';
  if (month === 12) return 'christmas';
  const cny = lunarNewYear[date.getFullYear()];
  if (cny) {
    const start = Date.UTC(date.getFullYear(), cny[0] - 1, cny[1]);
    const today = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    const offset = Math.round((today - start) / dayMs);
    if (offset === 14) return 'lantern';
    if (offset >= -7 && offset <= 14) return 'cny';
  }
  return null;
}

/** 中元是祭奠的日子，不戴头饰。 */
export const holidayHats: Record<Holiday, HolidayHat | null> = {
  christmas: 'santa', newyear: 'party', cny: 'cny', lantern: 'cny', qingming: 'willow', duanwu: null, qixi: 'rose',
  zhongyuan: null, midautumn: 'bunny', chongyang: 'chrysanthemum', dongzhi: 'beanie', laba: 'beanie',
};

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
    case 'lantern':
      return { sky: drawSkyLanterns };
    case 'qingming':
      return { glass: drawDrizzle };
    case 'duanwu':
      return { glass: drawDragonBoat };
    case 'qixi':
      return { sky: drawMagpieBridge };
    case 'zhongyuan':
      return { glass: drawRiverLanterns };
    case 'midautumn':
      return { hideMoon: true, sky: drawFullMoon, frame: (ctx) => drawBranch(ctx, green, '#ffc145', 2.6) };
    case 'chongyang':
      return { sky: drawGeese };
    case 'dongzhi':
    case 'laba':
      return { frame: (ctx) => drawBranch(ctx, null, '#ff8fa8', 4) };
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
  } else if (holiday === 'cny') {
    drawLantern(ctx, 58, 0);
    drawLantern(ctx, 174, 0);
    drawDiamond(ctx, 548, 205, '福');
  } else {
    drawFestivalRoom(ctx, holiday);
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

function drawLantern(ctx: CanvasRenderingContext2D, x: number, top: number, body = red, rib = '#b8322a'): void {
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
  ctx.fillStyle = body;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.ellipse(x, top + 33, 19, 15, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = rib;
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

function drawDiamond(ctx: CanvasRenderingContext2D, x: number, y: number, character: string): void {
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
  ctx.fillText(character, x, y + 1);
}

// —— 其他传统节日 ————————————————————————————————————————————
// 窗户右侧约四分之一会被角色的头挡住，窗上的主要图案都靠左画。

function circle(ctx: CanvasRenderingContext2D, fill: string, x: number, y: number, r: number, width = 1.6): void {
  paint(ctx, fill, (p) => p.arc(x, y, r, 0, Math.PI * 2), width);
}

function line(ctx: CanvasRenderingContext2D, color: string, width: number, points: readonly (readonly [number, number])[]): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}

function drawFestivalRoom(ctx: CanvasRenderingContext2D, festival: ChineseFestival): void {
  const wallX = 548;
  const wallY = 205;
  const x = 556;
  switch (festival) {
    case 'lantern':
      drawLantern(ctx, 58, 0);
      drawLantern(ctx, 116, 0, '#ffb04f', '#d9822b');
      drawLantern(ctx, 174, 0, '#ff8fb1', '#d9608a');
      drawDiamond(ctx, wallX, wallY, '圆');
      drawBowl(ctx, x, drawStool(ctx, x), '#fff6e6', () => {
        for (const dx of [-12, 0, 12]) circle(ctx, '#ffffff', x + dx, 352, 6.5);
      });
      break;
    case 'qingming': {
      drawKite(ctx, wallX, wallY);
      const top = drawStool(ctx, x);
      for (const [dx, dy] of [[-12, -8], [12, -8], [0, -20]] as const) circle(ctx, '#7fb85c', x + dx, top - 2 + dy, 9.5, 2);
      paint(ctx, '#ffffff', (p) => p.ellipse(x, top - 1, 27, 4, 0, 0, Math.PI * 2), 2);
      break;
    }
    case 'duanwu': {
      drawMugwort(ctx, wallX, wallY);
      const top = drawStool(ctx, x);
      drawZongzi(ctx, x - 12, top);
      drawZongzi(ctx, x + 12, top);
      break;
    }
    case 'qixi':
      for (const [dx, dy, size, color] of [[-12, -6, 1, '#ff8fb1'], [14, 12, 0.8, red]] as const) {
        line(ctx, ink, 1.6, [[wallX + dx, wallY - 46], [wallX + dx, wallY + dy]]);
        drawHeart(ctx, wallX + dx, wallY + dy, size, color);
      }
      drawVase(ctx, x, drawStool(ctx, x), '#ff8fb1', 6);
      break;
    case 'zhongyuan':
      drawLotusLamp(ctx, x, drawStool(ctx, x) - 1, 1.5);
      break;
    case 'midautumn': {
      drawLantern(ctx, 58, 0, '#ffb04f', '#d9822b');
      drawLantern(ctx, 174, 0, '#ffb04f', '#d9822b');
      drawDiamond(ctx, wallX, wallY, '月');
      const top = drawStool(ctx, x);
      for (const [dx, dy] of [[-13, 0], [13, 0], [0, -12]] as const) {
        paint(ctx, '#d99648', (p) => p.roundRect(x + dx - 12, top - 16 + dy, 24, 12, 4), 2);
        line(ctx, '#a9652c', 1.6, [[x + dx - 6, top - 12 + dy], [x + dx - 6, top - 8 + dy]]);
        line(ctx, '#a9652c', 1.6, [[x + dx + 6, top - 12 + dy], [x + dx + 6, top - 8 + dy]]);
      }
      paint(ctx, '#ffffff', (p) => p.ellipse(x, top - 2, 29, 4, 0, 0, Math.PI * 2), 2);
      break;
    }
    case 'chongyang':
      drawDiamond(ctx, wallX, wallY, '寿');
      drawVase(ctx, x, drawStool(ctx, x), '#ffcf4d', 11);
      break;
    case 'dongzhi':
      drawDiamond(ctx, wallX, wallY, '冬');
      drawBowl(ctx, x, drawStool(ctx, x), '#f3e6cc', () => {
        for (const dx of [-12, 0, 12]) {
          paint(ctx, '#fffaf0', (p) => {
            p.moveTo(x + dx - 9, 355);
            p.quadraticCurveTo(x + dx, 336, x + dx + 9, 355);
            p.closePath();
          }, 1.6);
        }
      });
      break;
    case 'laba':
      drawDiamond(ctx, wallX, wallY, '腊');
      drawBowl(ctx, x, drawStool(ctx, x), '#a8604a', () => {
        for (const [dx, color] of [[-14, red], [-5, '#f5d9a0'], [4, red], [13, '#d9a05a']] as const) circle(ctx, color, x + dx, 354, 4, 1.3);
      });
  }
}

/** 放节令食物的小圆凳，返回凳面高度。 */
function drawStool(ctx: CanvasRenderingContext2D, x: number): number {
  const base = 410;
  const top = 374;
  ctx.fillStyle = 'rgba(72,36,28,0.14)';
  ctx.beginPath();
  ctx.ellipse(x, base + 1, 30, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  for (const side of [-1, 1]) {
    line(ctx, ink, 8, [[x + side * 18, top + 6], [x + side * 23, base]]);
    line(ctx, '#c98a5e', 3.6, [[x + side * 18, top + 6], [x + side * 23, base]]);
  }
  paint(ctx, '#dba474', (p) => p.roundRect(x - 32, top, 64, 9, 4), 2.4);
  return top;
}

/** 冒热气的碗；food 画在碗沿之上，被碗身挡住下半。 */
function drawBowl(ctx: CanvasRenderingContext2D, x: number, top: number, soup: string, food: () => void): void {
  paint(ctx, soup, (p) => p.ellipse(x, top - 18, 24, 5, 0, 0, Math.PI * 2), 2);
  food();
  paint(ctx, '#e8695b', (p) => {
    p.moveTo(x - 25, top - 18);
    p.quadraticCurveTo(x, top - 10, x + 25, top - 18);
    p.quadraticCurveTo(x + 21, top - 2, x + 10, top - 1);
    p.lineTo(x - 10, top - 1);
    p.quadraticCurveTo(x - 21, top - 2, x - 25, top - 18);
    p.closePath();
  }, 2.2);
  ctx.strokeStyle = 'rgba(150,130,120,0.5)';
  ctx.lineWidth = 2.4;
  for (const dx of [-10, 8]) {
    ctx.beginPath();
    ctx.moveTo(x + dx, top - 38);
    ctx.bezierCurveTo(x + dx - 6, top - 45, x + dx + 6, top - 50, x + dx, top - 58);
    ctx.stroke();
  }
}

function drawZongzi(ctx: CanvasRenderingContext2D, x: number, base: number): void {
  paint(ctx, '#5f9e58', (p) => {
    p.moveTo(x, base - 27);
    p.quadraticCurveTo(x + 5, base - 25, x + 14, base - 5);
    p.quadraticCurveTo(x + 14, base - 1, x + 9, base - 1);
    p.lineTo(x - 9, base - 1);
    p.quadraticCurveTo(x - 14, base - 1, x - 14, base - 5);
    p.quadraticCurveTo(x - 5, base - 25, x, base - 27);
    p.closePath();
  }, 2.2);
  line(ctx, '#f7e3b0', 2, [[x - 8, base - 14], [x + 8, base - 11]]);
  line(ctx, '#f7e3b0', 2, [[x - 10, base - 9], [x + 10, base - 6]]);
}

function drawVase(ctx: CanvasRenderingContext2D, x: number, top: number, color: string, petals: number): void {
  for (const [dx, dy] of [[-16, -42], [16, -44], [0, -56]] as const) {
    line(ctx, green, 2.6, [[x, top - 18], [x + dx, top + dy]]);
    for (let i = 0; i < petals; i++) {
      const angle = (i / petals) * Math.PI * 2;
      paint(ctx, color, (p) => p.ellipse(x + dx + Math.cos(angle) * 6, top + dy + Math.sin(angle) * 6, 5, petals > 8 ? 2.4 : 4, angle, 0, Math.PI * 2), 1.3);
    }
    circle(ctx, '#e8962e', x + dx, top + dy, 3.2, 1.3);
  }
  paint(ctx, '#9cc4de', (p) => {
    p.moveTo(x - 8, top - 25);
    p.lineTo(x + 8, top - 25);
    p.quadraticCurveTo(x + 19, top - 10, x + 9, top - 1);
    p.lineTo(x - 9, top - 1);
    p.quadraticCurveTo(x - 19, top - 10, x - 8, top - 25);
    p.closePath();
  }, 2.2);
}

function drawHeart(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string): void {
  paint(ctx, color, (p) => {
    p.moveTo(x, y + 18 * size);
    p.bezierCurveTo(x - 32 * size, y - 2 * size, x - 14 * size, y - 22 * size, x, y - 6 * size);
    p.bezierCurveTo(x + 14 * size, y - 22 * size, x + 32 * size, y - 2 * size, x, y + 18 * size);
    p.closePath();
  }, 2.2);
}

/** 门边挂的艾草和菖蒲。 */
function drawMugwort(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  for (const dx of [-20, -10, 0, 10, 20]) {
    paint(ctx, dx % 20 ? '#8fb98a' : green, (p) => {
      p.moveTo(x, y - 22);
      p.quadraticCurveTo(x + dx - 7, y + 12, x + dx, y + 40 - Math.abs(dx) * 0.5);
      p.quadraticCurveTo(x + dx + 7, y + 12, x, y - 22);
      p.closePath();
    }, 1.8);
    line(ctx, '#7a9a5a', 2.6, [[x, y - 22], [x - dx * 0.5, y - 38]]);
  }
  paint(ctx, red, (p) => p.roundRect(x - 9, y - 25, 18, 9, 4), 2);
}

function drawKite(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  for (const side of [-1, 1]) {
    ctx.strokeStyle = '#e8695b';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(x + side * 5, y + 24);
    ctx.quadraticCurveTo(x + side * 18, y + 36, x + side * 8, y + 54);
    ctx.stroke();
  }
  paint(ctx, '#8fd0f2', (p) => {
    p.moveTo(x, y - 32);
    p.lineTo(x + 27, y - 4);
    p.lineTo(x, y + 28);
    p.lineTo(x - 27, y - 4);
    p.closePath();
  }, 2.4);
  paint(ctx, '#ffd66b', (p) => {
    p.moveTo(x, y - 32);
    p.lineTo(x + 27, y - 4);
    p.lineTo(x, y - 4);
    p.closePath();
  }, 1.8);
  line(ctx, ink, 1.8, [[x, y - 32], [x, y + 28]]);
}

function drawLotusLamp(ctx: CanvasRenderingContext2D, x: number, base: number, size: number): void {
  const glow = ctx.createRadialGradient(x, base - 12 * size, 1, x, base - 12 * size, 22 * size);
  glow.addColorStop(0, 'rgba(255,205,110,0.7)');
  glow.addColorStop(1, 'rgba(255,205,110,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - 22 * size, base - 34 * size, 44 * size, 44 * size);
  paint(ctx, '#ffe08a', (p) => p.ellipse(x, base - 12 * size, 3 * size, 6 * size, 0, 0, Math.PI * 2), 1.4);
  for (const [dx, tilt] of [[-8, -0.7], [8, 0.7], [0, 0]] as const) {
    paint(ctx, '#ffb3c7', (p) => p.ellipse(x + dx * size, base - 5 * size, 4.5 * size, 7 * size, tilt, 0, Math.PI * 2), 1.5);
  }
}

/** 窗玻璃最下方的一条水面。 */
function drawWaterStrip(ctx: CanvasRenderingContext2D, part: DayPart, top: number): void {
  ctx.fillStyle = part === 'night' ? '#26346a' : part === 'dusk' ? '#d98f86' : '#6fbfd8';
  ctx.fillRect(glass.left, top, glass.right - glass.left, glass.bottom - top);
  line(ctx, ink, 1.8, [[glass.left, top], [glass.right, top]]);
}

function drawDragonBoat(ctx: CanvasRenderingContext2D, part: DayPart): void {
  drawWaterStrip(ctx, part, 224);
  ctx.save();
  ctx.translate(-8, 18);
  ctx.scale(0.92, 0.92);
  for (const x of [86, 106, 126]) {
    line(ctx, ink, 2, [[x + 2, 208], [x - 7, 232]]);
    circle(ctx, red, x, 213, 5.5);
    circle(ctx, '#ffe3c9', x, 204, 4.5);
  }
  // 船身、龙尾和龙头
  paint(ctx, '#f5a93c', (p) => {
    p.moveTo(52, 206);
    p.quadraticCurveTo(60, 217, 74, 217);
    p.lineTo(144, 217);
    p.quadraticCurveTo(156, 215, 156, 200);
    p.lineTo(167, 204);
    p.quadraticCurveTo(166, 230, 144, 230);
    p.lineTo(76, 230);
    p.quadraticCurveTo(56, 229, 52, 206);
    p.closePath();
  }, 2);
  paint(ctx, green, (p) => p.roundRect(154, 190, 25, 14, 6), 2);
  circle(ctx, '#ffffff', 163, 193, 3, 1.4);
  line(ctx, gold, 2.4, [[157, 190], [150, 181]]);
  line(ctx, red, 2.4, [[171, 200], [179, 200]]);
  ctx.restore();
}

function drawRiverLanterns(ctx: CanvasRenderingContext2D, part: DayPart): void {
  drawWaterStrip(ctx, part, 218);
  drawLotusLamp(ctx, 52, 231, 0.95);
  drawLotusLamp(ctx, 94, 226, 0.75);
  drawLotusLamp(ctx, 138, 232, 1);
}

function drawDrizzle(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.globalAlpha = 0.75;
  for (const [x, y] of snowflakes) line(ctx, '#e4f2fa', 2, [[x, y], [x - 4, y + 11]]);
  ctx.restore();
}

function drawSkyLanterns(ctx: CanvasRenderingContext2D): void {
  for (const [x, y, size] of [[60, 112, 1], [92, 90, 0.75], [124, 110, 0.9], [150, 84, 0.65], [186, 122, 0.8]] as const) {
    paint(ctx, '#ffad4d', (p) => {
      p.moveTo(x - 6 * size, y + 9 * size);
      p.lineTo(x - 9 * size, y - 6 * size);
      p.quadraticCurveTo(x, y - 14 * size, x + 9 * size, y - 6 * size);
      p.lineTo(x + 6 * size, y + 9 * size);
      p.closePath();
    }, 1.6);
    ctx.fillStyle = '#fff0a8';
    ctx.beginPath();
    ctx.arc(x, y + 4 * size, 3 * size, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawMagpieBridge(ctx: CanvasRenderingContext2D, part: DayPart): void {
  // 银河
  ctx.save();
  ctx.globalAlpha = part === 'night' ? 0.35 : 0.5;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 16;
  ctx.beginPath();
  ctx.moveTo(34, 130);
  ctx.quadraticCurveTo(116, 52, 200, 122);
  ctx.stroke();
  ctx.restore();
  // 搭桥的喜鹊
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const x = 44 + 112 * t;
    const y = 122 - 120 * t * (1 - t);
    paint(ctx, part === 'night' ? '#d5ddfb' : '#4a5680', (p) => {
      p.moveTo(x - 9, y - 6);
      p.quadraticCurveTo(x - 2, y - 7, x, y);
      p.quadraticCurveTo(x + 2, y - 7, x + 9, y - 6);
      p.quadraticCurveTo(x + 4, y + 5, x, y + 5);
      p.quadraticCurveTo(x - 4, y + 5, x - 9, y - 6);
      p.closePath();
    }, 1.3);
  }
  drawHeart(ctx, 100, 80, 0.4, '#ff8fb1');
}

function drawFullMoon(ctx: CanvasRenderingContext2D, part: DayPart): void {
  if (part === 'day' || part === 'dawn') return;
  const x = 118;
  const y = 98;
  ctx.fillStyle = 'rgba(255,240,180,0.28)';
  ctx.beginPath();
  ctx.arc(x, y, 28, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff0b5';
  ctx.beginPath();
  ctx.arc(x, y, 21, 0, Math.PI * 2);
  ctx.fill();
  // 月里的玉兔
  ctx.fillStyle = '#e8cf86';
  ctx.beginPath();
  ctx.ellipse(x + 2, y + 6, 8, 6, 0, 0, Math.PI * 2);
  ctx.ellipse(x - 6, y - 1, 4.5, 4, 0, 0, Math.PI * 2);
  ctx.ellipse(x - 7, y - 9, 1.8, 6, -0.2, 0, Math.PI * 2);
  ctx.ellipse(x - 3, y - 9, 1.8, 6, 0.25, 0, Math.PI * 2);
  ctx.fill();
}

function drawGeese(ctx: CanvasRenderingContext2D, part: DayPart): void {
  const color = part === 'night' ? '#e6ebff' : ink;
  for (const [dx, dy] of [[0, 0], [14, -8], [14, 9], [28, -15], [28, 18]] as const) {
    const x = 88 + dx;
    const y = 102 + dy;
    line(ctx, color, 2, [[x - 5, y - 3], [x, y], [x + 5, y - 3]]);
  }
}

/** 从窗框左上角探出的花枝：桂花带叶，梅花只有花。 */
function drawBranch(ctx: CanvasRenderingContext2D, leaf: string | null, flower: string, size: number): void {
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#7a4a3a';
  ctx.beginPath();
  ctx.moveTo(frame.left - 4, 74);
  ctx.quadraticCurveTo(60, 62, 94, 76);
  ctx.moveTo(56, 66);
  ctx.quadraticCurveTo(68, 72, 72, 88);
  ctx.stroke();
  const spots = [[36, 68], [54, 64], [72, 66], [92, 75], [66, 78], [72, 88]] as const;
  for (const [x, y] of spots) {
    if (leaf) paint(ctx, leaf, (p) => p.ellipse(x + 7, y + 5, 8, 3.6, 0.5, 0, Math.PI * 2), 1.4);
  }
  for (const [x, y] of spots) {
    for (let i = 0; i < 5; i++) {
      const angle = (i / 5) * Math.PI * 2 - Math.PI / 2;
      circle(ctx, flower, x + Math.cos(angle) * size, y + Math.sin(angle) * size, size * 0.75, 1);
    }
    ctx.fillStyle = '#fff2a8';
    ctx.beginPath();
    ctx.arc(x, y, size * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }
}
