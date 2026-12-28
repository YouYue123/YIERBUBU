// 窗外城市风景：桌子后面的一扇拱形小窗，画当地地标；天色随本地时间变化。
// 纯 Canvas 2D 矢量，无位图、无离屏 canvas；坐标系与主场景相同（600×500）。

import { ink } from './bearScene';
import {
  drawChangbaishan, drawGeneva, drawKualaLumpur, drawLucerne, drawMaanshan, drawNanjing, drawPhuket, drawXian, drawZermatt,
} from './travelScenes';

export const sceneIds = [
  'shanghai', 'beijing', 'hongkong', 'xian', 'nanjing', 'maanshan', 'changbaishan',
  'singapore', 'kualalumpur', 'phuket', 'bali', 'tokyo', 'sydney',
  'paris', 'geneva', 'lucerne', 'zermatt', 'sanfrancisco',
] as const;
export type SceneId = typeof sceneIds[number];
export type SceneChoice = 'auto' | SceneId | 'off';

export const sceneLabels: Record<SceneId, string> = {
  singapore: '新加坡',
  bali: '巴厘岛',
  shanghai: '上海',
  beijing: '北京',
  hongkong: '香港',
  tokyo: '东京',
  sydney: '悉尼',
  paris: '巴黎',
  sanfrancisco: '旧金山',
  xian: '西安',
  nanjing: '南京',
  maanshan: '马鞍山',
  changbaishan: '长白山',
  zermatt: '采尔马特',
  geneva: '日内瓦',
  lucerne: '琉森',
  phuket: '普吉岛',
  kualalumpur: '吉隆坡',
};

// 定位不可用时按系统时区猜城市（同一时区多座城市时取最常见的那座）。
const timeZoneScenes: Record<string, SceneId> = {
  'Asia/Singapore': 'singapore',
  'Asia/Makassar': 'bali',
  'Asia/Kuala_Lumpur': 'kualalumpur',
  'Asia/Bangkok': 'phuket',
  'Asia/Shanghai': 'shanghai',
  'Asia/Chongqing': 'shanghai',
  'Asia/Hong_Kong': 'hongkong',
  'Asia/Macau': 'hongkong',
  'Asia/Tokyo': 'tokyo',
  'Australia/Sydney': 'sydney',
  'Australia/Melbourne': 'sydney',
  'Europe/Paris': 'paris',
  'Europe/Zurich': 'lucerne',
  'America/Los_Angeles': 'sanfrancisco',
};

export type DayPart = 'dawn' | 'day' | 'dusk' | 'night';

export interface Palette {
  skyTop: string;
  skyBottom: string;
  far: string;
  building: string;
  water: string;
  ripple: string;
  lit: boolean;
}

const palettes: Record<DayPart, Palette> = {
  dawn: { skyTop: '#ffd6c4', skyBottom: '#ffeedd', far: '#efc9c2', building: '#fbf3ee', water: '#a9cfe0', ripple: '#ffffff', lit: false },
  day: { skyTop: '#8fd0f2', skyBottom: '#dff3fb', far: '#b9dbe9', building: '#fbfcfd', water: '#6fbfd8', ripple: '#e7f7fc', lit: false },
  dusk: { skyTop: '#f39c8f', skyBottom: '#ffd59a', far: '#e5a596', building: '#fde9dc', water: '#e59f8f', ripple: '#ffe2c4', lit: true },
  night: { skyTop: '#1f2b57', skyBottom: '#43568f', far: '#36457a', building: '#56689e', water: '#26346a', ripple: '#7c8fd0', lit: true },
};

export const isNight = (palette: Palette): boolean => palette.skyTop === palettes.night.skyTop;

const frameFill = '#f3e2cb';
const frameShade = '#e2c9a8';

// 拱形窗洞（外框）与玻璃区域。
const frame = { left: 22, right: 210, top: 58, bottom: 248, radius: 52 };
const inset = 9;

/** 系统时区就在画好的城市时，定位不可用也能猜个大概。 */
export function sceneFromTimeZone(): SceneId | null {
  try {
    return timeZoneScenes[Intl.DateTimeFormat().resolvedOptions().timeZone] ?? null;
  } catch {
    return null;
  }
}

export function dayPartAt(date: Date): DayPart {
  const hour = date.getHours() + date.getMinutes() / 60;
  if (hour >= 6 && hour < 8) return 'dawn';
  if (hour >= 8 && hour < 18) return 'day';
  if (hour >= 18 && hour < 19.5) return 'dusk';
  return 'night';
}

/** 天色下一次变化前多久（ms），让静止画面也能按时换天色。 */
export function msUntilDayPartChange(date: Date): number {
  const boundaries = [6, 8, 18, 19.5, 30];
  const hour = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
  const next = boundaries.find(boundary => boundary > hour) ?? 30;
  return Math.max(1_000, (next - hour) * 3_600_000);
}

function archPath(left: number, right: number, top: number, bottom: number, radius: number): Path2D {
  const path = new Path2D();
  path.moveTo(left, bottom);
  path.lineTo(left, top + radius);
  path.arcTo(left, top, left + radius, top, radius);
  path.lineTo(right - radius, top);
  path.arcTo(right, top, right, top + radius, radius);
  path.lineTo(right, bottom);
  path.closePath();
  return path;
}

const outerPath = archPath(frame.left, frame.right, frame.top, frame.bottom, frame.radius);
const glassPath = archPath(frame.left + inset, frame.right - inset, frame.top + inset, frame.bottom - inset, frame.radius - inset);
export const glass = { left: frame.left + inset, right: frame.right - inset, top: frame.top + inset, bottom: frame.bottom - inset };
export const waterline = 204;

/** 窗框与玻璃的位置，供节日装饰对齐。 */
export const windowGeometry = { frame, glass } as const;

/** 节日等额外布置：sky 画在天空上、地标之后；glass 画在玻璃内（已裁剪），frame 画在窗框和窗台之上。 */
export interface WindowDecor {
  /** 夜里不画平常的弯月（中秋换成满月）。 */
  hideMoon?: boolean;
  sky?: (ctx: CanvasRenderingContext2D, part: DayPart) => void;
  glass?: (ctx: CanvasRenderingContext2D, part: DayPart) => void;
  frame?: (ctx: CanvasRenderingContext2D, part: DayPart) => void;
}

const stars: readonly [number, number, number][] = [
  [48, 92, 1.6], [70, 112, 1.1], [92, 86, 1.4], [120, 104, 1.2], [146, 82, 1.7], [176, 110, 1.2], [60, 140, 1], [188, 132, 1.3],
];

// 远处的城市剪影（x, 宽, 高）。
const skyline: readonly [number, number, number][] = [
  [31, 14, 40], [45, 10, 58], [58, 16, 34], [150, 12, 46], [162, 16, 70], [178, 10, 52], [188, 14, 38],
];

export function drawSceneBackdrop(ctx: CanvasRenderingContext2D, scene: SceneId, date: Date, decor?: WindowDecor): void {
  const part = dayPartAt(date);
  const palette = palettes[part];
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 外框
  ctx.fillStyle = frameFill;
  ctx.fill(outerPath);

  ctx.save();
  ctx.clip(glassPath);
  const sky = ctx.createLinearGradient(0, glass.top, 0, waterline);
  sky.addColorStop(0, palette.skyTop);
  sky.addColorStop(1, palette.skyBottom);
  ctx.fillStyle = sky;
  ctx.fillRect(glass.left, glass.top, glass.right - glass.left, glass.bottom - glass.top);

  drawSkyDetails(ctx, part, decor?.hideMoon);
  decor?.sky?.(ctx, part);
  cityPainters[scene](ctx, palette);
  decor?.glass?.(ctx, part);
  ctx.restore();

  // 玻璃反光
  ctx.save();
  ctx.clip(glassPath);
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(glass.left + 14, glass.top + 60);
  ctx.lineTo(glass.left + 40, glass.top + 30);
  ctx.moveTo(glass.left + 16, glass.top + 80);
  ctx.lineTo(glass.left + 30, glass.top + 64);
  ctx.stroke();
  ctx.restore();

  // 框线
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3.4;
  ctx.stroke(outerPath);
  ctx.lineWidth = 2.4;
  ctx.stroke(glassPath);

  // 窗台 + 一盆胡姬花（新加坡国花）
  ctx.fillStyle = frameShade;
  ctx.beginPath();
  ctx.roundRect(frame.left - 10, frame.bottom - 2, frame.right - frame.left + 20, 11, 4);
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.stroke();
  decor?.frame?.(ctx, part);
  if (scene === 'singapore') drawOrchid(ctx, frame.left + 16, frame.bottom - 2);
  ctx.restore();
}

function drawSkyDetails(ctx: CanvasRenderingContext2D, part: DayPart, hideMoon = false): void {
  if (part === 'night') {
    ctx.fillStyle = '#fff6d8';
    for (const [x, y, r] of stars) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    if (hideMoon) return;
    // 弯月
    ctx.beginPath();
    ctx.arc(170, 94, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = palettes.night.skyTop;
    ctx.beginPath();
    ctx.arc(176, 90, 10, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const sunY = part === 'day' ? 96 : 150;
  ctx.fillStyle = part === 'day' ? '#ffe27a' : '#ffb46b';
  ctx.beginPath();
  ctx.arc(170, sunY, part === 'day' ? 11 : 14, 0, Math.PI * 2);
  ctx.fill();
  if (part === 'day') {
    drawCloud(ctx, 62, 98, 1);
    drawCloud(ctx, 128, 124, 0.75);
  }
}

function drawCloud(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(x, y, 8 * size, Math.PI * 0.5, Math.PI * 1.5);
  ctx.arc(x + 9 * size, y - 6 * size, 9 * size, Math.PI, Math.PI * 2);
  ctx.arc(x + 20 * size, y, 8 * size, Math.PI * 1.5, Math.PI * 0.5);
  ctx.closePath();
  ctx.fill();
}

function drawSingapore(ctx: CanvasRenderingContext2D, palette: Palette): void {
  // 远处楼群
  ctx.fillStyle = palette.far;
  for (const [x, width, height] of skyline) {
    ctx.beginPath();
    ctx.roundRect(x, waterline - height, width, height + 2, [3, 3, 0, 0]);
    ctx.fill();
  }

  drawFlyer(ctx, palette);
  drawMarinaBaySands(ctx, palette);

  drawBay(ctx, palette, [112, 126, 140]);
  drawMerlion(ctx, palette, 70, 222);
}

/** 水面：海湾 / 江面，夜里带灯光倒影。 */
export function drawBay(ctx: CanvasRenderingContext2D, palette: Palette, lightXs: readonly number[], line = waterline): void {
  ctx.fillStyle = palette.water;
  ctx.fillRect(glass.left, line, glass.right - glass.left, glass.bottom - line);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(glass.left, line);
  ctx.lineTo(glass.right, line);
  ctx.stroke();
  ctx.strokeStyle = palette.ripple;
  for (const [x, dy, w] of [[48, 12, 16], [112, 10, 22], [150, 22, 18], [80, 26, 14]] as const) {
    ctx.beginPath();
    ctx.moveTo(x, line + dy);
    ctx.lineTo(x + w, line + dy);
    ctx.stroke();
  }
  if (palette.lit) {
    ctx.strokeStyle = 'rgba(255,214,120,0.7)';
    for (const x of lightXs) {
      ctx.beginPath();
      ctx.moveTo(x, line + 6);
      ctx.lineTo(x + 4, line + 6);
      ctx.moveTo(x - 1, line + 14);
      ctx.lineTo(x + 5, line + 14);
      ctx.stroke();
    }
  }
}

/** 新加坡摩天观景轮 */
function drawFlyer(ctx: CanvasRenderingContext2D, palette: Palette): void {
  const cx = 56;
  const cy = 150;
  const r = 24;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2;
  // 支架
  ctx.beginPath();
  ctx.moveTo(cx - 12, waterline);
  ctx.lineTo(cx, cy);
  ctx.lineTo(cx + 12, waterline);
  ctx.stroke();
  // 辐条
  ctx.strokeStyle = palette.lit ? '#b9c6ee' : '#9fb3c4';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
    ctx.stroke();
  }
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  // 座舱
  ctx.fillStyle = palette.lit ? '#ffd879' : '#ffffff';
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
}

/** 滨海湾金沙：三栋微微外撇的塔楼托着一艘「船」。 */
function drawMarinaBaySands(ctx: CanvasRenderingContext2D, palette: Palette): void {
  const towers = [94, 114, 134];
  const top = 122;
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = ink;
  for (const x of towers) {
    ctx.fillStyle = palette.building;
    ctx.beginPath();
    ctx.moveTo(x, top + 6);
    ctx.lineTo(x + 13, top + 6);
    ctx.quadraticCurveTo(x + 14, 170, x + 17, waterline);
    ctx.lineTo(x - 2, waterline);
    ctx.quadraticCurveTo(x, 170, x, top + 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 楼层窗
    ctx.fillStyle = palette.lit ? '#ffd879' : '#cfe3ee';
    for (let y = top + 14; y < waterline - 6; y += 10) {
      ctx.fillRect(x + 3, y, 7, 3);
    }
  }
  // 空中花园「船」
  ctx.fillStyle = palette.building;
  ctx.beginPath();
  ctx.moveTo(86, top + 1);
  ctx.lineTo(160, top - 2);
  ctx.quadraticCurveTo(166, top - 2, 164, top + 3);
  ctx.lineTo(152, top + 7);
  ctx.lineTo(90, top + 8);
  ctx.quadraticCurveTo(84, top + 6, 86, top + 1);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // 船上的小树
  ctx.fillStyle = '#7cc47f';
  for (const x of [100, 118, 136]) {
    ctx.beginPath();
    ctx.arc(x, top - 1, 3, Math.PI, Math.PI * 2);
    ctx.fill();
  }
}

/** Q 版鱼尾狮，朝海湾喷水。 */
function drawMerlion(ctx: CanvasRenderingContext2D, palette: Palette, x: number, y: number): void {
  ctx.lineWidth = 2;
  ctx.strokeStyle = ink;
  // 底座
  ctx.fillStyle = palette.lit ? '#c9cfe6' : '#e8e3da';
  ctx.beginPath();
  ctx.roundRect(x - 12, y + 2, 24, 8, 2);
  ctx.fill();
  ctx.stroke();
  // 鱼尾身体
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(x - 7, y + 2);
  ctx.quadraticCurveTo(x - 10, y - 8, x - 4, y - 14);
  ctx.lineTo(x + 6, y - 12);
  ctx.quadraticCurveTo(x + 8, y - 4, x + 6, y + 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // 尾巴卷
  ctx.beginPath();
  ctx.moveTo(x - 7, y);
  ctx.quadraticCurveTo(x - 16, y - 2, x - 13, y - 9);
  ctx.stroke();
  // 狮头鬃毛
  ctx.beginPath();
  ctx.arc(x + 2, y - 18, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(x + 5, y - 19, 1.2, 0, Math.PI * 2);
  ctx.fill();
  // 喷泉
  ctx.strokeStyle = palette.lit ? '#bcd8ff' : '#ffffff';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(x + 9, y - 16);
  ctx.quadraticCurveTo(x + 24, y - 26, x + 34, y - 6);
  ctx.stroke();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 9, y - 14.6);
  ctx.quadraticCurveTo(x + 24, y - 24.6, x + 34, y - 4.6);
  ctx.stroke();
}

function drawOrchid(ctx: CanvasRenderingContext2D, x: number, sill: number): void {
  ctx.lineWidth = 2;
  ctx.strokeStyle = ink;
  // 花盆
  ctx.fillStyle = '#e59b7a';
  ctx.beginPath();
  ctx.moveTo(x - 9, sill - 14);
  ctx.lineTo(x + 9, sill - 14);
  ctx.lineTo(x + 6, sill);
  ctx.lineTo(x - 6, sill);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // 叶子
  ctx.fillStyle = '#7cc47f';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(x + side * 6, sill - 17, 7, 3, side * -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  // 花茎与花
  ctx.beginPath();
  ctx.moveTo(x, sill - 15);
  ctx.quadraticCurveTo(x + 2, sill - 30, x + 8, sill - 34);
  ctx.stroke();
  ctx.fillStyle = '#c98bd8';
  for (const [dx, dy] of [[8, -36], [2, -30]] as const) {
    ctx.beginPath();
    ctx.arc(x + dx, sill + dy, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff2a8';
    ctx.beginPath();
    ctx.arc(x + dx, sill + dy, 1.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c98bd8';
  }
}

// —— 其他城市 ——————————————————————————————————————————————

/** 描边填色的小工具：先填色再用深棕描边。 */
export function paint(ctx: CanvasRenderingContext2D, fill: string, build: (path: Path2D) => void, width = 2.2): void {
  const path = new Path2D();
  build(path);
  ctx.fillStyle = fill;
  ctx.fill(path);
  ctx.strokeStyle = ink;
  ctx.lineWidth = width;
  ctx.stroke(path);
}

/** 楼身上一排排小窗：白天淡蓝，傍晚和夜里亮灯。 */
export function windows(ctx: CanvasRenderingContext2D, palette: Palette, x: number, top: number, width: number, bottom: number, step = 10): void {
  ctx.fillStyle = palette.lit ? '#ffd879' : '#cfe3ee';
  for (let y = top; y < bottom - 4; y += step) ctx.fillRect(x, y, width, 3);
}

export function farSkyline(ctx: CanvasRenderingContext2D, palette: Palette, line = waterline): void {
  ctx.fillStyle = palette.far;
  for (const [x, width, height] of skyline) {
    ctx.beginPath();
    ctx.roundRect(x, line - height, width, height + 2, [3, 3, 0, 0]);
    ctx.fill();
  }
}

function drawShanghai(ctx: CanvasRenderingContext2D, palette: Palette): void {
  farSkyline(ctx, palette);
  // 上海中心：微微扭转收分的塔
  paint(ctx, palette.building, (p) => {
    p.moveTo(114, waterline);
    p.quadraticCurveTo(116, 140, 123, 80);
    p.lineTo(132, 76);
    p.quadraticCurveTo(140, 140, 140, waterline);
    p.closePath();
  });
  ctx.strokeStyle = palette.lit ? '#ffd879' : '#cfe3ee';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(126, 84);
  ctx.quadraticCurveTo(122, 150, 128, waterline - 2);
  ctx.stroke();
  // 金茂：层层收分的塔 + 尖顶
  paint(ctx, palette.building, (p) => {
    p.moveTo(146, waterline);
    p.lineTo(148, 150);
    p.lineTo(151, 126);
    p.lineTo(154, 112);
    p.lineTo(156, 96);
    p.lineTo(158, 112);
    p.lineTo(161, 126);
    p.lineTo(164, 150);
    p.lineTo(166, waterline);
    p.closePath();
  });
  windows(ctx, palette, 151, 132, 10, waterline, 9);
  // 东方明珠
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const legX of [58, 86]) {
    ctx.moveTo(legX, waterline);
    ctx.lineTo(72, 172);
  }
  ctx.moveTo(72, 100);
  ctx.lineTo(72, 78);
  ctx.stroke();
  paint(ctx, palette.building, (p) => p.rect(69, 100, 6, waterline - 100), 1.8);
  const pearl = palette.lit ? '#ff7fb0' : '#f58fb3';
  for (const [y, r] of [[176, 13], [128, 9], [104, 4.5]] as const) {
    paint(ctx, pearl, (p) => p.arc(72, y, r, 0, Math.PI * 2));
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath();
    ctx.arc(72 - r * 0.35, y - r * 0.35, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }
  drawBay(ctx, palette, [66, 124, 152]);
}

function drawBeijing(ctx: CanvasRenderingContext2D, palette: Palette): void {
  const red = isNight(palette) ? '#9e3a33' : '#c94b3c';
  const gold = '#f2c14e';
  // 远处胡同灰瓦
  ctx.fillStyle = palette.far;
  for (const x of [31, 150, 176]) {
    ctx.beginPath();
    ctx.moveTo(x, 184);
    ctx.lineTo(x + 10, 172);
    ctx.lineTo(x + 26, 172);
    ctx.lineTo(x + 36, 184);
    ctx.closePath();
    ctx.fill();
  }
  // 城台红墙与门洞
  paint(ctx, red, (p) => p.rect(glass.left - 2, 182, glass.right - glass.left + 4, glass.bottom - 180));
  ctx.fillStyle = '#4a2a24';
  for (const [x, w, h] of [[62, 12, 22], [100, 18, 30], [144, 12, 22]] as const) {
    ctx.beginPath();
    ctx.moveTo(x - w / 2, glass.bottom);
    ctx.lineTo(x - w / 2, glass.bottom - h + w / 2);
    ctx.arc(x, glass.bottom - h + w / 2, w / 2, Math.PI, 0);
    ctx.lineTo(x + w / 2, glass.bottom);
    ctx.closePath();
    ctx.fill();
  }
  // 城楼
  paint(ctx, red, (p) => p.rect(56, 152, 88, 30));
  ctx.fillStyle = palette.lit ? '#ffd879' : '#7a2e26';
  for (let x = 62; x < 140; x += 12) ctx.fillRect(x, 158, 6, 18);
  const eave = (left: number, right: number, y: number, depth: number) => paint(ctx, gold, (p) => {
    p.moveTo(left - 8, y + depth + 2);
    p.quadraticCurveTo(left, y + depth - 2, left + 8, y);
    p.lineTo(right - 8, y);
    p.quadraticCurveTo(right, y + depth - 2, right + 8, y + depth + 2);
    p.closePath();
  });
  eave(50, 150, 142, 10);
  paint(ctx, red, (p) => p.rect(66, 128, 68, 14));
  eave(60, 140, 116, 12);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(66, 116);
  ctx.lineTo(134, 116);
  ctx.stroke();
  // 红灯笼
  for (const x of [72, 128]) {
    paint(ctx, '#ff5a4a', (p) => p.ellipse(x, 168, 5, 6, 0, 0, Math.PI * 2), 1.6);
    ctx.fillStyle = gold;
    ctx.fillRect(x - 3, 161, 6, 2);
  }
}

function drawHongKong(ctx: CanvasRenderingContext2D, palette: Palette): void {
  // 太平山
  const night = isNight(palette);
  paint(ctx, night ? '#2f4a63' : palette.lit ? '#c9907e' : '#8fc293', (p) => {
    p.moveTo(glass.left - 2, waterline);
    p.lineTo(glass.left - 2, 136);
    p.quadraticCurveTo(70, 108, 120, 132);
    p.quadraticCurveTo(160, 116, glass.right + 2, 128);
    p.lineTo(glass.right + 2, waterline);
    p.closePath();
  }, 2);
  // 楼群
  for (const [x, width, top] of [[36, 14, 158], [52, 16, 138], [70, 14, 162], [112, 14, 144], [148, 14, 150], [164, 14, 132]] as const) {
    paint(ctx, palette.building, (p) => p.rect(x, top, width, waterline - top), 1.8);
    windows(ctx, palette, x + 3, top + 6, width - 6, waterline, 8);
  }
  // 中银大厦：三角切面
  paint(ctx, palette.lit ? '#8fa6d6' : '#cfdcea', (p) => {
    p.moveTo(88, waterline);
    p.lineTo(88, 128);
    p.lineTo(100, 96);
    p.lineTo(108, 112);
    p.lineTo(108, waterline);
    p.closePath();
  });
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (const y of [140, 170]) {
    ctx.moveTo(88, y);
    ctx.lineTo(108, y + 22);
    ctx.moveTo(108, y);
    ctx.lineTo(88, y + 22);
  }
  ctx.stroke();
  // 国际金融中心二期
  paint(ctx, palette.building, (p) => {
    p.moveTo(128, waterline);
    p.lineTo(128, 100);
    p.lineTo(131, 92);
    p.lineTo(135, 84);
    p.lineTo(139, 92);
    p.lineTo(142, 100);
    p.lineTo(142, waterline);
    p.closePath();
  });
  windows(ctx, palette, 131, 106, 8, waterline, 8);
  drawBay(ctx, palette, [58, 100, 136]);
  // 天星小轮
  paint(ctx, '#3f8f5c', (p) => p.roundRect(44, 216, 34, 7, 2), 1.8);
  paint(ctx, '#ffffff', (p) => p.roundRect(48, 209, 26, 7, 2), 1.8);
  ctx.fillStyle = palette.lit ? '#ffd879' : '#9cc9e0';
  for (let x = 51; x < 72; x += 6) ctx.fillRect(x, 211, 3, 3);
}

function drawTokyo(ctx: CanvasRenderingContext2D, palette: Palette): void {
  const night = isNight(palette);
  // 富士山
  paint(ctx, night ? '#3b4a7c' : palette.lit ? '#b98fa6' : '#8fa9d9', (p) => {
    p.moveTo(glass.left - 2, 196);
    p.lineTo(70, 116);
    p.lineTo(84, 116);
    p.lineTo(170, 196);
    p.closePath();
  }, 2);
  paint(ctx, '#ffffff', (p) => {
    p.moveTo(58, 132);
    p.lineTo(70, 116);
    p.lineTo(84, 116);
    p.lineTo(98, 132);
    p.lineTo(90, 128);
    p.lineTo(84, 134);
    p.lineTo(77, 127);
    p.lineTo(70, 134);
    p.lineTo(64, 128);
    p.closePath();
  }, 1.8);
  // 低矮城区
  paint(ctx, palette.far, (p) => p.rect(glass.left - 2, 196, glass.right - glass.left + 4, glass.bottom - 194), 2);
  for (const [x, width, top] of [[36, 16, 186], [56, 12, 178], [92, 16, 184], [160, 16, 176]] as const) {
    paint(ctx, palette.building, (p) => p.rect(x, top, width, glass.bottom - top), 1.6);
    windows(ctx, palette, x + 3, top + 5, width - 6, glass.bottom, 8);
  }
  // 东京塔：红白相间的铁塔
  const orange = '#ec5b3b';
  paint(ctx, orange, (p) => {
    p.moveTo(112, glass.bottom);
    p.quadraticCurveTo(124, 170, 128, 120);
    p.lineTo(130, 84);
    p.lineTo(132, 120);
    p.quadraticCurveTo(136, 170, 148, glass.bottom);
    p.lineTo(140, glass.bottom);
    p.quadraticCurveTo(130, 200, 120, glass.bottom);
    p.closePath();
  });
  ctx.fillStyle = '#ffffff';
  for (const [y, half] of [[134, 3.2], [176, 6.5], [204, 10]] as const) ctx.fillRect(130 - half, y, half * 2, 4);
  paint(ctx, palette.lit ? '#ffd879' : '#ffffff', (p) => p.rect(121, 158, 18, 6), 1.8);
  paint(ctx, palette.lit ? '#ffd879' : '#ffffff', (p) => p.rect(125, 118, 10, 5), 1.6);
  // 樱花枝
  ctx.strokeStyle = '#7a4a3a';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(glass.left - 2, 84);
  ctx.quadraticCurveTo(52, 86, 76, 98);
  ctx.moveTo(52, 88);
  ctx.lineTo(60, 78);
  ctx.stroke();
  ctx.fillStyle = '#ffc1d6';
  for (const [x, y] of [[44, 82], [58, 76], [64, 92], [76, 98], [50, 94], [36, 90]] as const) {
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawSydney(ctx: CanvasRenderingContext2D, palette: Palette): void {
  const line = 200;
  farSkyline(ctx, palette, line);
  // 海港大桥
  ctx.strokeStyle = ink;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(136, 196);
  ctx.quadraticCurveTo(178, 104, 222, 196);
  ctx.stroke();
  ctx.strokeStyle = palette.lit ? '#9aa7c9' : '#8e9aa8';
  ctx.lineWidth = 3.4;
  ctx.stroke();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let x = 150; x < 205; x += 9) {
    const t = (x - 136) / 86;
    ctx.moveTo(x, 196 - (1 - (2 * t - 1) ** 2) * 46 + 2);
    ctx.lineTo(x, 176);
  }
  ctx.stroke();
  paint(ctx, palette.building, (p) => p.rect(130, 176, glass.right - 128, 5), 1.8);
  paint(ctx, '#e8dcc6', (p) => p.rect(128, 166, 10, line - 166), 1.8);
  // 歌剧院：一组白色帆壳
  paint(ctx, '#e8dcc6', (p) => p.rect(38, line - 8, 92, 8), 1.8);
  const sail = (x: number, height: number, width: number) => paint(ctx, palette.lit ? '#fff2df' : '#ffffff', (p) => {
    p.moveTo(x, line - 8);
    p.quadraticCurveTo(x + width * 0.15, line - 8 - height, x + width, line - 8 - height * 0.92);
    p.quadraticCurveTo(x + width * 0.7, line - 8 - height * 0.45, x + width * 0.9, line - 8);
    p.closePath();
  }, 2);
  sail(44, 30, 24);
  sail(60, 44, 30);
  sail(84, 34, 26);
  sail(102, 24, 20);
  drawBay(ctx, palette, [70, 96, 150], line);
}

function drawParis(ctx: CanvasRenderingContext2D, palette: Palette): void {
  const ground = 214;
  // 奥斯曼式公寓：奶油立面 + 灰蓝斜屋顶
  for (const [x, width, top] of [[30, 26, 160], [150, 26, 166], [174, 26, 156]] as const) {
    paint(ctx, palette.lit ? '#e9d6bd' : '#f1e4cc', (p) => p.rect(x, top, width, ground - top), 1.8);
    paint(ctx, '#7f8fa6', (p) => {
      p.moveTo(x - 2, top);
      p.lineTo(x + 4, top - 12);
      p.lineTo(x + width - 4, top - 12);
      p.lineTo(x + width + 2, top);
      p.closePath();
    }, 1.8);
    ctx.fillStyle = palette.lit ? '#ffd879' : '#9db3c8';
    for (let y = top + 8; y < ground - 8; y += 12) {
      for (let wx = x + 4; wx < x + width - 4; wx += 8) ctx.fillRect(wx, y, 4, 6);
    }
  }
  // 埃菲尔铁塔
  const iron = palette.lit ? '#d9a04a' : '#a8714c';
  paint(ctx, iron, (p) => {
    p.moveTo(84, ground);
    p.quadraticCurveTo(102, 176, 108, 124);
    p.lineTo(111, 84);
    p.lineTo(113, 84);
    p.lineTo(116, 124);
    p.quadraticCurveTo(122, 176, 140, ground);
    p.lineTo(130, ground);
    p.quadraticCurveTo(112, 186, 94, ground);
    p.closePath();
  });
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const [y, half] of [[150, 7], [170, 11], [190, 16]] as const) {
    ctx.moveTo(112 - half, y);
    ctx.lineTo(112 + half, y + 14);
    ctx.moveTo(112 + half, y);
    ctx.lineTo(112 - half, y + 14);
  }
  ctx.stroke();
  paint(ctx, iron, (p) => p.rect(97, 176, 30, 4), 1.8);
  paint(ctx, iron, (p) => p.rect(105, 132, 14, 3), 1.6);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(112, 84);
  ctx.lineTo(112, 76);
  ctx.stroke();
  // 塞纳河
  drawBay(ctx, palette, [104, 118], ground);
  // 河边小树
  for (const x of [66, 150]) {
    paint(ctx, '#7cbf72', (p) => p.arc(x, ground - 6, 7, 0, Math.PI * 2), 1.6);
  }
}

function drawSanFrancisco(ctx: CanvasRenderingContext2D, palette: Palette): void {
  const night = isNight(palette);
  // 马林岬角的山
  paint(ctx, night ? '#2f3f62' : palette.lit ? '#c49a86' : '#a9c08f', (p) => {
    p.moveTo(glass.left - 2, waterline);
    p.lineTo(glass.left - 2, 150);
    p.quadraticCurveTo(80, 134, 130, 168);
    p.quadraticCurveTo(170, 150, glass.right + 2, 164);
    p.lineTo(glass.right + 2, waterline);
    p.closePath();
  }, 2);
  drawBay(ctx, palette, [72, 112, 160]);
  // 金门大桥
  const orange = '#d9472f';
  const deckY = 184;
  ctx.strokeStyle = orange;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(glass.left - 2, 174);
  ctx.quadraticCurveTo(54, 160, 70, 100);
  ctx.quadraticCurveTo(115, 214, 160, 100);
  ctx.quadraticCurveTo(178, 160, glass.right + 2, 172);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 78; x < 156; x += 7) {
    const t = (x - 70) / 90;
    const cableY = 100 + 4 * 57 * t * (1 - t);
    ctx.moveTo(x, cableY);
    ctx.lineTo(x, deckY);
  }
  ctx.stroke();
  paint(ctx, orange, (p) => p.rect(glass.left - 2, deckY, glass.right - glass.left + 4, 5), 1.8);
  for (const x of [70, 160]) {
    paint(ctx, orange, (p) => {
      p.rect(x - 6, 98, 4, waterline + 6 - 98);
      p.rect(x + 2, 98, 4, waterline + 6 - 98);
    }, 1.6);
    ctx.fillStyle = orange;
    for (const y of [110, 134, 160]) ctx.fillRect(x - 3, y, 6, 3);
  }
  // 小帆船
  paint(ctx, '#ffffff', (p) => {
    p.moveTo(112, 220);
    p.lineTo(112, 204);
    p.lineTo(122, 220);
    p.closePath();
  }, 1.6);
  paint(ctx, '#e59b7a', (p) => {
    p.moveTo(104, 222);
    p.lineTo(126, 222);
    p.lineTo(122, 227);
    p.lineTo(108, 227);
    p.closePath();
  }, 1.6);
  // 雾
  if (!night) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.ellipse(52, 156, 26, 6, 0, 0, Math.PI * 2);
    ctx.ellipse(150, 148, 22, 5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** 多层茅草顶的梅鲁塔，从下往上层层收窄。 */
function drawMeru(ctx: CanvasRenderingContext2D, palette: Palette, x: number, base: number, tiers: number, half: number, step: number): void {
  const thatch = palette.lit ? '#594a5c' : '#75605a';
  // 石台与塔身
  paint(ctx, palette.lit ? '#b9a7ac' : '#d9cdbd', (p) => p.rect(x - half * 0.95, base - 7, half * 1.9, 7), 1.8);
  paint(ctx, '#c9583f', (p) => p.rect(x - half * 0.55, base - 20, half * 1.1, 13), 1.8);
  ctx.fillStyle = palette.lit ? '#ffd879' : '#f2c14e';
  ctx.fillRect(x - 2.5, base - 17, 5, 10);
  for (let i = 0; i < tiers; i++) {
    const width = half * (1 - (i / tiers) * 0.68);
    const eave = base - 18 - i * step;
    if (i > 0) paint(ctx, '#e0a24a', (p) => p.rect(x - width * 0.4, eave - 1, width * 0.8, step * 0.5), 1.2);
    paint(ctx, thatch, (p) => {
      p.moveTo(x - width, eave);
      p.quadraticCurveTo(x - width * 0.55, eave - step * 0.25, x - width * 0.4, eave - step * 0.72);
      p.lineTo(x + width * 0.4, eave - step * 0.72);
      p.quadraticCurveTo(x + width * 0.55, eave - step * 0.25, x + width, eave);
      p.closePath();
    }, 1.7);
  }
  // 塔尖
  const top = base - 18 - (tiers - 1) * step - step * 0.72;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(x, top);
  ctx.lineTo(x, top - 6);
  ctx.stroke();
}

/** 椰子树：树干从树冠往 side 一侧弯下去落地。 */
export function drawPalm(ctx: CanvasRenderingContext2D, palette: Palette, crownX: number, crownY: number, side: 1 | -1): void {
  paint(ctx, '#a9764f', (p) => {
    p.moveTo(crownX + side * 12, crownY + 82);
    p.quadraticCurveTo(crownX + side * 12, crownY + 34, crownX - side * 2, crownY);
    p.lineTo(crownX + side * 3, crownY);
    p.quadraticCurveTo(crownX + side * 19, crownY + 34, crownX + side * 20, crownY + 82);
    p.closePath();
  }, 1.8);
  for (const [dx, dy] of [[-28, 12], [28, 14], [-25, -8], [26, -7], [-8, -22], [13, -20]] as const) {
    paint(ctx, isNight(palette) ? '#3f7d62' : '#69b56c', (p) => {
      p.moveTo(crownX, crownY);
      p.quadraticCurveTo(crownX + dx * 0.5, crownY + dy - 13, crownX + dx, crownY + dy);
      p.quadraticCurveTo(crownX + dx * 0.5, crownY + dy - 4, crownX, crownY);
      p.closePath();
    }, 1.5);
  }
  for (const dx of [-3, 4]) paint(ctx, '#8a5a3c', (p) => p.arc(crownX + dx, crownY + 3, 3, 0, Math.PI * 2), 1.4);
}

function drawBali(ctx: CanvasRenderingContext2D, palette: Palette): void {
  const night = isNight(palette);
  // 阿贡火山
  paint(ctx, night ? '#34466f' : palette.lit ? '#b98592' : '#8fb5b8', (p) => {
    p.moveTo(glass.left - 2, 182);
    p.quadraticCurveTo(58, 158, 72, 124);
    p.lineTo(78, 127);
    p.lineTo(85, 123);
    p.quadraticCurveTo(108, 168, glass.right + 2, 190);
    p.lineTo(glass.right + 2, waterline);
    p.lineTo(glass.left - 2, waterline);
    p.closePath();
  }, 2);
  // 湖边树林
  paint(ctx, night ? '#2c5552' : palette.lit ? '#8a9a62' : '#7fbf78', (p) => {
    p.moveTo(glass.left - 2, waterline);
    p.lineTo(glass.left - 2, 190);
    p.quadraticCurveTo(48, 180, 66, 191);
    p.quadraticCurveTo(92, 182, 116, 191);
    p.quadraticCurveTo(150, 180, glass.right + 2, 188);
    p.lineTo(glass.right + 2, waterline);
    p.closePath();
  }, 1.8);
  drawBay(ctx, palette, [62, 112, 150]);
  // 水神庙：湖上一高一矮两座梅鲁塔
  drawMeru(ctx, palette, 62, 209, 3, 15, 11);
  drawMeru(ctx, palette, 112, 211, 7, 22, 11);
  // 沙滩和椰子树
  paint(ctx, palette.lit ? '#d9b68f' : '#f6dfb0', (p) => {
    p.moveTo(140, glass.bottom + 2);
    p.quadraticCurveTo(160, 216, glass.right + 2, 214);
    p.lineTo(glass.right + 2, glass.bottom + 2);
    p.closePath();
  }, 1.8);
  drawPalm(ctx, palette, 168, 142, 1);
  // 蜘蛛船（jukung）
  paint(ctx, '#ff9b6b', (p) => {
    p.moveTo(79, 222);
    p.lineTo(79, 202);
    p.lineTo(93, 220);
    p.closePath();
  }, 1.6);
  paint(ctx, '#ffffff', (p) => {
    p.moveTo(64, 221);
    p.quadraticCurveTo(80, 227, 98, 221);
    p.quadraticCurveTo(92, 230, 80, 230);
    p.quadraticCurveTo(68, 230, 64, 221);
    p.closePath();
  }, 1.6);
}

const cityPainters: Record<SceneId, (ctx: CanvasRenderingContext2D, palette: Palette) => void> = {
  singapore: drawSingapore,
  bali: drawBali,
  shanghai: drawShanghai,
  beijing: drawBeijing,
  hongkong: drawHongKong,
  tokyo: drawTokyo,
  sydney: drawSydney,
  paris: drawParis,
  sanfrancisco: drawSanFrancisco,
  xian: drawXian,
  nanjing: drawNanjing,
  maanshan: drawMaanshan,
  changbaishan: drawChangbaishan,
  zermatt: drawZermatt,
  geneva: drawGeneva,
  lucerne: drawLucerne,
  phuket: drawPhuket,
  kualalumpur: drawKualaLumpur,
};
