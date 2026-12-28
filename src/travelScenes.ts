// 去过的地方：西安、南京、马鞍山、长白山、采尔马特、日内瓦、琉森、普吉岛、吉隆坡。
// 窗户右侧约四分之一会被角色的头挡住，地标都画在 x < 155 的范围里。

import { ink } from './bearScene';
import { drawBay, drawPalm, farSkyline, glass, isNight, paint, waterline, windows, type Palette } from './scene';

type Ctx = CanvasRenderingContext2D;
type Points = readonly (readonly [number, number])[];

function polygon(path: Path2D, points: Points): void {
  points.forEach(([x, y], index) => (index === 0 ? path.moveTo(x, y) : path.lineTo(x, y)));
  path.closePath();
}

function line(ctx: Ctx, width: number, build: () => void, color = ink): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  build();
  ctx.stroke();
}

/** 按白天（含清晨）/ 傍晚 / 夜晚取色。 */
function tone(palette: Palette, day: string, dusk: string, night: string): string {
  return isNight(palette) ? night : palette.lit ? dusk : day;
}

/** 中式屋檐：两端上翘。 */
function eave(ctx: Ctx, fill: string, center: number, half: number, y: number, depth: number, width = 1.8): void {
  paint(ctx, fill, (p) => {
    p.moveTo(center - half - 5, y + depth);
    p.quadraticCurveTo(center - half + 2, y + depth - 2, center - half + 8, y);
    p.lineTo(center + half - 8, y);
    p.quadraticCurveTo(center + half - 2, y + depth - 2, center + half + 5, y + depth);
    p.closePath();
  }, width);
}

function fir(ctx: Ctx, fill: string, x: number, base: number, height: number): void {
  const half = height * 0.32;
  paint(ctx, fill, (p) => polygon(p, [
    [x, base - height], [x + half * 0.62, base - height * 0.52], [x + half * 0.38, base - height * 0.52],
    [x + half, base], [x - half, base], [x - half * 0.38, base - height * 0.52], [x - half * 0.62, base - height * 0.52],
  ]), 1.5);
}

function swan(ctx: Ctx, x: number, y: number): void {
  // 脖子和头：先描粗边再叠白线，保证 S 形清楚
  const neck = () => {
    ctx.moveTo(x + 5, y - 4);
    ctx.quadraticCurveTo(x + 11, y - 8, x + 7, y - 12);
    ctx.quadraticCurveTo(x + 5, y - 18, x + 10, y - 18);
  };
  line(ctx, 6.4, neck);
  paint(ctx, '#ff9d4d', (p) => polygon(p, [[x + 11, y - 20], [x + 17.5, y - 16.5], [x + 11, y - 15.5]]), 1.2);
  paint(ctx, '#ffffff', (p) => {
    p.moveTo(x - 13, y - 9);
    p.quadraticCurveTo(x - 2, y - 12, x + 5, y - 6);
    p.quadraticCurveTo(x + 12, y - 7, x + 9, y - 2);
    p.quadraticCurveTo(x + 6, y + 2, x - 2, y + 2);
    p.quadraticCurveTo(x - 11, y + 1, x - 13, y - 9);
    p.closePath();
  }, 1.6);
  line(ctx, 3.4, neck, '#ffffff');
  line(ctx, 1.3, () => { ctx.moveTo(x - 7, y - 5); ctx.quadraticCurveTo(x - 2, y - 1, x + 3, y - 4); });
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(x + 9.6, y - 18.2, 0.9, 0, Math.PI * 2);
  ctx.fill();
}

function swissFlag(ctx: Ctx, x: number, top: number, base: number): void {
  line(ctx, 1.8, () => { ctx.moveTo(x, top); ctx.lineTo(x, base); });
  paint(ctx, '#e5383b', (p) => p.rect(x, top, 13, 13), 1.5);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x + 5.2, top + 2.8, 2.6, 7.4);
  ctx.fillRect(x + 2.8, top + 5.2, 7.4, 2.6);
}

/** 西安：大雁塔、城墙和城楼，远处是秦岭。 */
export function drawXian(ctx: Ctx, palette: Palette): void {
  ctx.fillStyle = palette.far;
  ctx.beginPath();
  ctx.moveTo(glass.left, 210);
  ctx.lineTo(glass.left, 170);
  ctx.quadraticCurveTo(52, 146, 74, 168);
  ctx.quadraticCurveTo(100, 150, 130, 170);
  ctx.quadraticCurveTo(164, 142, glass.right, 166);
  ctx.lineTo(glass.right, 210);
  ctx.closePath();
  ctx.fill();
  // 塔下的树
  for (const [x, r] of [[88, 12], [146, 13], [166, 11]] as const) {
    paint(ctx, tone(palette, '#8cc282', '#a59a62', '#35605c'), (p) => p.arc(x, 202, r, 0, Math.PI * 2), 1.6);
  }
  // 大雁塔：七层方塔，逐层收窄
  const brick = tone(palette, '#e3c08d', '#dba67a', '#94809a');
  const trim = tone(palette, '#c99c66', '#b97f58', '#75658a');
  const x = 117;
  let y = 208;
  for (let tier = 0; tier < 7; tier++) {
    const half = 23 - tier * 2.3;
    const height = 17 - tier * 0.9;
    paint(ctx, brick, (p) => polygon(p, [
      [x - half, y], [x - half + 1.6, y - height], [x + half - 1.6, y - height], [x + half, y],
    ]), 1.8);
    ctx.fillStyle = palette.lit ? '#ffd879' : '#7a4a35';
    ctx.beginPath();
    ctx.moveTo(x - 3, y - 2);
    ctx.lineTo(x - 3, y - height * 0.45);
    ctx.arc(x, y - height * 0.45, 3, Math.PI, 0);
    ctx.lineTo(x + 3, y - 2);
    ctx.closePath();
    ctx.fill();
    y -= height;
    paint(ctx, trim, (p) => p.rect(x - half - 0.6, y - 2, half * 2 + 1.2, 3), 1.3);
    y -= 1.5;
  }
  paint(ctx, trim, (p) => polygon(p, [[x - 10, y], [x, y - 9], [x + 10, y]]), 1.8);
  paint(ctx, '#f2c14e', (p) => p.ellipse(x, y - 12, 2.4, 4, 0, 0, Math.PI * 2), 1.4);
  // 城楼
  const roof = tone(palette, '#6f8078', '#746670', '#434d74');
  const red = isNight(palette) ? '#9e3a33' : '#c94b3c';
  paint(ctx, red, (p) => p.rect(40, 190, 40, 19), 1.8);
  ctx.fillStyle = palette.lit ? '#ffd879' : '#7a2e26';
  for (let wx = 44; wx < 77; wx += 8) ctx.fillRect(wx, 195, 4.5, 10);
  eave(ctx, roof, 60, 25, 182, 9);
  paint(ctx, red, (p) => p.rect(46, 174, 28, 8), 1.8);
  eave(ctx, roof, 60, 19, 163, 11);
  // 城墙：垛口、砖缝和门洞
  const wall = tone(palette, '#b8b2a8', '#b39a94', '#626c94');
  paint(ctx, wall, (p) => {
    p.moveTo(glass.left - 3, glass.bottom + 3);
    p.lineTo(glass.left - 3, 206);
    for (let wx = glass.left - 3; wx < glass.right + 3; wx += 13) {
      p.lineTo(wx, 206);
      p.lineTo(wx + 8, 206);
      p.lineTo(wx + 8, 211);
      p.lineTo(wx + 13, 211);
    }
    p.lineTo(glass.right + 3, glass.bottom + 3);
    p.closePath();
  });
  line(ctx, 1, () => {
    for (const [wx, wy] of [[36, 220], [84, 219], [104, 228], [128, 220], [148, 231], [92, 234]] as const) {
      ctx.moveTo(wx, wy);
      ctx.lineTo(wx + 9, wy);
    }
  }, 'rgba(72,36,28,0.45)');
  ctx.fillStyle = '#4a2a24';
  ctx.beginPath();
  ctx.moveTo(51, glass.bottom);
  ctx.lineTo(51, 226);
  ctx.arc(60, 226, 9, Math.PI, 0);
  ctx.lineTo(69, glass.bottom);
  ctx.closePath();
  ctx.fill();
  for (const lx of [44, 76]) {
    paint(ctx, '#ff5a4a', (p) => p.ellipse(lx, 222, 4.4, 5, 0, 0, Math.PI * 2), 1.4);
    line(ctx, 1.4, () => { ctx.moveTo(lx, 227); ctx.lineTo(lx, 231); }, '#f2c14e');
  }
}

/** 南京：紫金山下的中山陵，窗边一枝金黄的梧桐。 */
export function drawNanjing(ctx: Ctx, palette: Palette): void {
  paint(ctx, tone(palette, '#a5cfae', '#cf9f88', '#34507a'), (p) => {
    p.moveTo(glass.left - 3, 200);
    p.lineTo(glass.left - 3, 162);
    p.quadraticCurveTo(60, 146, 84, 124);
    p.quadraticCurveTo(108, 104, 132, 126);
    p.quadraticCurveTo(160, 150, glass.right + 3, 154);
    p.lineTo(glass.right + 3, 200);
    p.closePath();
  }, 2);
  // 山坡上的松林
  paint(ctx, tone(palette, '#6fae78', '#8f8a5a', '#2c5558'), (p) => {
    p.moveTo(glass.left - 3, glass.bottom + 3);
    p.lineTo(glass.left - 3, 190);
    for (let x = glass.left - 3; x < glass.right + 3; x += 16) p.quadraticCurveTo(x + 8, 172, x + 16, 188);
    p.lineTo(glass.right + 8, glass.bottom + 3);
    p.closePath();
  }, 1.8);
  // 层层石阶
  const stone = tone(palette, '#f3efe6', '#f3dcc9', '#8390c0');
  paint(ctx, stone, (p) => polygon(p, [[92, 184], [132, 184], [158, glass.bottom + 3], [66, glass.bottom + 3]]));
  line(ctx, 1.1, () => {
    for (let i = 1; i < 8; i++) {
      const y = 184 + i * 7;
      const spread = (y - 184) * 0.46;
      ctx.moveTo(93 - spread, y);
      ctx.lineTo(131 + spread, y);
    }
  }, 'rgba(72,36,28,0.4)');
  paint(ctx, tone(palette, '#8cc282', '#a59a62', '#3f6f66'), (p) => polygon(p, [[108, 190], [116, 190], [122, glass.bottom + 3], [102, glass.bottom + 3]]), 1.3);
  // 祭堂：白墙、三道拱门、蓝色琉璃瓦
  const blue = tone(palette, '#4a83cc', '#5b77b4', '#34569c');
  paint(ctx, stone, (p) => p.rect(82, 180, 60, 6), 1.8);
  paint(ctx, stone, (p) => p.rect(86, 152, 52, 28));
  for (const x of [98, 112, 126]) {
    ctx.fillStyle = palette.lit ? '#ffd879' : '#5a6f8f';
    ctx.beginPath();
    ctx.moveTo(x - 4, 180);
    ctx.lineTo(x - 4, 165);
    ctx.arc(x, 165, 4, Math.PI, 0);
    ctx.lineTo(x + 4, 180);
    ctx.closePath();
    ctx.fill();
  }
  eave(ctx, blue, 112, 32, 142, 11, 2);
  paint(ctx, stone, (p) => p.rect(95, 134, 34, 8), 1.8);
  eave(ctx, blue, 112, 23, 117, 17, 2);
  line(ctx, 3, () => { ctx.moveTo(98, 116); ctx.lineTo(126, 116); });
  // 台阶两侧的雪松
  const pine = tone(palette, '#4f9468', '#6f7a50', '#24494f');
  for (const [x, base, height] of [[74, 206, 34], [150, 206, 34], [54, 226, 42], [170, 226, 42]] as const) fir(ctx, pine, x, base, height);
  // 梧桐枝
  line(ctx, 3, () => {
    ctx.moveTo(glass.left - 3, 92);
    ctx.quadraticCurveTo(52, 90, 76, 104);
    ctx.moveTo(50, 92);
    ctx.lineTo(62, 82);
  }, '#8a6248');
  for (const [x, y, angle] of [[42, 84, -0.5], [44, 101, 0.7], [60, 79, -0.3], [58, 103, 0.9], [68, 91, -0.2], [78, 107, 0.6]] as const) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    paint(ctx, x % 4 === 0 ? '#f0a94a' : '#f4c95a', (p) => polygon(p, [
      [0, 8], [-3, 4], [-8, 4], [-6, 0], [-7, -5], [-3, -3], [0, -8], [3, -3], [7, -5], [6, 0], [8, 4], [3, 4],
    ]), 1.2);
    ctx.restore();
  }
}

/** 马鞍山：长江边的采石矶，翠螺山顶立着三台阁；江上是李白的小船，夜里能捞到月亮。 */
export function drawMaanshan(ctx: Ctx, palette: Palette): void {
  const shore = 200;
  // 对岸那座马鞍形的山，城市因它得名
  paint(ctx, palette.far, (p) => {
    p.moveTo(86, shore + 2);
    p.quadraticCurveTo(100, 160, 113, 159);
    p.quadraticCurveTo(120, 159, 126, 171);
    p.quadraticCurveTo(136, 181, 147, 169);
    p.quadraticCurveTo(156, 153, 167, 155);
    p.quadraticCurveTo(184, 160, glass.right + 3, 184);
    p.lineTo(glass.right + 3, shore + 2);
    p.closePath();
  }, 1.6);
  drawBay(ctx, palette, [], shore);
  // 三台阁：五层方阁，琉璃瓦、飞檐翘角
  const wall = tone(palette, '#f8eee0', '#f8dcc4', '#8a94c2');
  const red = isNight(palette) ? '#9e3a33' : '#c94b3c';
  const tile = tone(palette, '#f0b64a', '#e09a4c', '#a8824e');
  const x = 68;
  let y = 158;
  for (let tier = 0; tier < 5; tier++) {
    const half = 19 - tier * 2.4;
    const height = 10 - tier * 0.5;
    paint(ctx, wall, (p) => p.rect(x - half, y - height, half * 2, height), 1.6);
    ctx.fillStyle = palette.lit ? '#ffd879' : '#8a5a45';
    for (const wx of [-0.5, 0, 0.5]) ctx.fillRect(x + wx * half - 1.8, y - height + 2.5, 3.6, height - 4);
    ctx.fillStyle = red;
    for (const px of [-half + 1, half - 3]) ctx.fillRect(x + px, y - height + 1, 2, height - 2);
    y -= height;
    if (tier < 4) eave(ctx, tile, x, half + 2, y - 5, 6, 1.6);
    y -= 5;
  }
  // 攒尖顶和宝顶
  paint(ctx, tile, (p) => {
    p.moveTo(x - 17, y + 6);
    p.quadraticCurveTo(x - 6, y + 2, x, y - 10);
    p.quadraticCurveTo(x + 6, y + 2, x + 17, y + 6);
    p.closePath();
  }, 1.8);
  paint(ctx, '#f2c14e', (p) => p.ellipse(x, y - 12, 2.2, 3.4, 0, 0, Math.PI * 2), 1.3);
  // 临江的石壁
  const rock = tone(palette, '#cdb9a0', '#c79c84', '#5d6590');
  paint(ctx, rock, (p) => polygon(p, [
    [glass.left - 3, glass.bottom + 3], [glass.left - 3, 172], [94, 168], [103, 178], [101, 190], [109, 199], [104, 212], [92, 219], [74, 224], [60, glass.bottom + 3],
  ]));
  line(ctx, 1.3, () => {
    for (const points of [[[92, 181], [88, 193], [93, 204]], [[74, 187], [77, 200], [71, 213]], [[52, 192], [55, 206], [49, 220]]] as const) {
      points.forEach(([px, py], index) => (index === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    }
  }, 'rgba(72,36,28,0.45)');
  // 翠螺山的树
  paint(ctx, tone(palette, '#7fbd83', '#9b9560', '#2f5f5c'), (p) => {
    p.moveTo(glass.left - 3, 190);
    p.lineTo(glass.left - 3, 160);
    p.quadraticCurveTo(38, 149, 46, 158);
    p.quadraticCurveTo(54, 148, 63, 157);
    p.quadraticCurveTo(72, 149, 80, 157);
    p.quadraticCurveTo(91, 152, 95, 164);
    p.quadraticCurveTo(108, 168, 103, 180);
    p.quadraticCurveTo(94, 187, 86, 180);
    p.quadraticCurveTo(76, 191, 65, 183);
    p.quadraticCurveTo(54, 194, 45, 186);
    p.quadraticCurveTo(37, 195, glass.left - 3, 190);
    p.closePath();
  }, 1.8);
  // 夜里江心的月影
  if (isNight(palette)) {
    ctx.fillStyle = '#fff0b8';
    for (const [dy, half] of [[0, 4.5], [3.4, 7.5], [6.8, 6], [10.2, 3]] as const) {
      ctx.beginPath();
      ctx.roundRect(149 - half + (dy === 3.4 ? 1.5 : 0), 216 + dy, half * 2, 2.2, 1.1);
      ctx.fill();
    }
  }
  // 李白：白衣黑幞头，站在船头伸手捞月
  const robe = tone(palette, '#ffffff', '#fff0e2', '#dfe4fa');
  paint(ctx, robe, (p) => {
    p.moveTo(117, 221);
    p.quadraticCurveTo(117, 207, 123, 204);
    p.quadraticCurveTo(130, 204, 131, 221);
    p.closePath();
  }, 1.6);
  paint(ctx, robe, (p) => polygon(p, [[125, 206], [139, 207], [138, 213], [126, 212]]), 1.4);
  paint(ctx, '#ffe3cf', (p) => p.arc(140, 209.5, 1.8, 0, Math.PI * 2), 1.1);
  paint(ctx, '#ffe3cf', (p) => p.arc(124, 199, 5, 0, Math.PI * 2), 1.5);
  paint(ctx, '#4b4450', (p) => {
    p.moveTo(118.5, 197.5);
    p.quadraticCurveTo(119, 190, 124, 190);
    p.quadraticCurveTo(129, 191, 129, 197);
    p.closePath();
  }, 1.3);
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(126.4, 199.6, 0.9, 0, Math.PI * 2);
  ctx.fill();
  // 小船和酒葫芦
  paint(ctx, tone(palette, '#c98d5a', '#b97750', '#7c5f6e'), (p) => {
    p.moveTo(94, 217);
    p.quadraticCurveTo(116, 224, 140, 217);
    p.quadraticCurveTo(136, 230, 124, 230);
    p.lineTo(108, 230);
    p.quadraticCurveTo(98, 230, 94, 217);
    p.closePath();
  }, 1.8);
  paint(ctx, '#e8a04c', (p) => p.arc(108, 216.5, 3.6, 0, Math.PI * 2), 1.3);
  paint(ctx, '#e8a04c', (p) => p.arc(108, 211.4, 2.2, 0, Math.PI * 2), 1.2);
}

/** 长白山：群峰环抱的天池，近处是岳桦林。 */
export function drawChangbaishan(ctx: Ctx, palette: Palette): void {
  const rock = tone(palette, '#8f9bb8', '#b58692', '#3f4d80');
  const ridge: Points = [
    [28, 160], [42, 134], [50, 142], [62, 112], [72, 126], [80, 120], [94, 142], [104, 134], [116, 108], [126, 122],
    [134, 116], [148, 140], [160, 124], [176, 142], [190, 128], [205, 150],
  ];
  paint(ctx, rock, (p) => polygon(p, [...ridge, [205, 190], [28, 190]]), 2);
  // 峰顶积雪
  for (const cap of [
    [[52, 137], [62, 112], [72, 126], [68, 132], [63, 127], [58, 135]],
    [[107, 128], [116, 108], [126, 122], [121, 129], [116, 122], [112, 131]],
    [[152, 134], [160, 124], [169, 134], [163, 137], [159, 132]],
    [[36, 145], [42, 134], [47, 139], [43, 145]],
  ] as Points[]) paint(ctx, '#ffffff', (p) => polygon(p, cap), 1.5);
  // 天池
  const lake = tone(palette, '#2f86c9', '#a9789c', '#1c2f73');
  paint(ctx, lake, (p) => {
    p.moveTo(28, 176);
    p.quadraticCurveTo(60, 160, 112, 162);
    p.quadraticCurveTo(170, 162, 205, 176);
    p.lineTo(205, 216);
    p.lineTo(28, 216);
    p.closePath();
  }, 2);
  // 群峰的倒影与波光
  ctx.fillStyle = tone(palette, 'rgba(255,255,255,0.25)', 'rgba(255,226,196,0.35)', 'rgba(160,178,235,0.22)');
  for (const [x, half, depth] of [[66, 14, 20], [120, 16, 22], [160, 11, 14]] as const) {
    ctx.beginPath();
    ctx.moveTo(x - half, 172);
    ctx.lineTo(x, 172 + depth);
    ctx.lineTo(x + half, 172);
    ctx.closePath();
    ctx.fill();
  }
  line(ctx, 1.8, () => {
    for (const [x, y, w] of [[84, 184, 18], [134, 192, 16], [98, 200, 22]] as const) {
      ctx.moveTo(x, y);
      ctx.lineTo(x + w, y);
    }
  }, palette.ripple);
  // 近处山坡，带几块残雪
  paint(ctx, tone(palette, '#a8c98a', '#b79a6c', '#3a5f68'), (p) => {
    p.moveTo(28, glass.bottom + 3);
    p.lineTo(28, 196);
    p.quadraticCurveTo(62, 200, 92, 214);
    p.quadraticCurveTo(140, 222, 205, 200);
    p.lineTo(205, glass.bottom + 3);
    p.closePath();
  }, 2);
  ctx.fillStyle = isNight(palette) ? '#c4d0f2' : '#ffffff';
  for (const [x, y, rx] of [[100, 226, 13], [138, 230, 10], [72, 232, 8]] as const) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, 3, 0.05, 0, Math.PI * 2);
    ctx.fill();
  }
  // 岳桦：白树干、黑斑、金黄树冠
  for (const [x, base, top] of [[46, 236, 158], [62, 238, 172]] as const) {
    paint(ctx, tone(palette, '#fbfaf5', '#fbe9da', '#c4cbe8'), (p) => polygon(p, [[x - 2.6, base], [x - 1.8, top], [x + 1.8, top], [x + 2.6, base]]), 1.5);
    line(ctx, 1.4, () => {
      for (let y = top + 24; y < base - 4; y += 11) {
        ctx.moveTo(x - 1.6, y);
        ctx.lineTo(x + 0.6, y);
      }
    });
    const leaf = tone(palette, '#f3cf5b', '#eda654', '#8a8a5c');
    paint(ctx, leaf, (p) => {
      p.moveTo(x - 11, top + 14);
      p.quadraticCurveTo(x - 15, top + 2, x - 7, top - 4);
      p.quadraticCurveTo(x - 4, top - 16, x + 4, top - 11);
      p.quadraticCurveTo(x + 13, top - 6, x + 10, top + 4);
      p.quadraticCurveTo(x + 12, top + 16, x + 1, top + 15);
      p.quadraticCurveTo(x - 6, top + 20, x - 11, top + 14);
      p.closePath();
    }, 1.6);
  }
}

function chalet(ctx: Ctx, palette: Palette, x: number, base: number, width: number): void {
  const wall = base - width * 0.46;
  paint(ctx, tone(palette, '#f1e6d5', '#ecd2bb', '#8f97c2'), (p) => p.rect(x, base - width * 0.18, width, width * 0.18), 1.6);
  paint(ctx, tone(palette, '#a9683f', '#96573b', '#6a4652'), (p) => polygon(p, [
    [x, base - width * 0.18], [x, wall], [x + width / 2, wall - width * 0.3], [x + width, wall], [x + width, base - width * 0.18],
  ]), 1.8);
  ctx.fillStyle = palette.lit ? '#ffd879' : '#dff0f7';
  for (const wx of [0.2, 0.6]) ctx.fillRect(x + width * wx, wall + 2, width * 0.2, width * 0.15);
  // 窗台上的天竺葵
  ctx.fillStyle = '#ff6b6b';
  for (const wx of [0.22, 0.31, 0.62, 0.71]) {
    ctx.beginPath();
    ctx.arc(x + width * wx, wall + 3 + width * 0.16, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // 积雪的宽屋顶
  paint(ctx, isNight(palette) ? '#d5def8' : '#ffffff', (p) => polygon(p, [
    [x - 6, wall + 4], [x + width / 2, wall - width * 0.38], [x + width + 6, wall + 4], [x + width + 3, wall + 8],
    [x + width / 2, wall - width * 0.2], [x - 3, wall + 8],
  ]), 1.8);
}

/** 采尔马特：马特洪峰、木屋和红色登山小火车。 */
export function drawZermatt(ctx: Ctx, palette: Palette): void {
  // 旁边的雪山
  paint(ctx, tone(palette, '#c9d8ea', '#e0afa6', '#4a5a90'), (p) => polygon(p, [
    [28, 196], [28, 164], [44, 148], [60, 168], [150, 170], [168, 146], [184, 160], [205, 148], [205, 196],
  ]), 1.6);
  // 马特洪峰：略微歪向一边的尖顶
  const snow = tone(palette, '#f7fbff', '#ffd3bd', '#b7c4ea');
  const shade = tone(palette, '#93a4bf', '#b87f8b', '#53639c');
  paint(ctx, snow, (p) => polygon(p, [
    [40, 200], [58, 172], [72, 150], [82, 122], [92, 100], [98, 82], [106, 80], [112, 88], [114, 104], [124, 126],
    [134, 148], [152, 172], [172, 200],
  ]), 2.2);
  paint(ctx, shade, (p) => polygon(p, [
    [106, 80], [112, 88], [114, 104], [124, 126], [134, 148], [152, 172], [172, 200], [128, 200], [120, 176], [112, 160],
    [114, 140], [106, 122], [108, 104], [102, 92],
  ]), 1.4);
  // 岩壁纹理
  line(ctx, 1.5, () => {
    for (const [x1, y1, x2, y2] of [[92, 112, 86, 130], [98, 126, 90, 148], [80, 148, 70, 168], [100, 152, 94, 172], [120, 144, 126, 160], [134, 164, 142, 178]] as const) {
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
  }, tone(palette, '#7788a8', '#9a6877', '#3c4a80'));
  // 山坡
  paint(ctx, tone(palette, '#9fce87', '#b99a68', '#39615f'), (p) => {
    p.moveTo(28, glass.bottom + 3);
    p.lineTo(28, 186);
    p.quadraticCurveTo(80, 202, 120, 192);
    p.quadraticCurveTo(168, 180, 205, 188);
    p.lineTo(205, glass.bottom + 3);
    p.closePath();
  }, 2);
  // 登山小火车
  line(ctx, 1.8, () => { ctx.moveTo(28, 197); ctx.quadraticCurveTo(90, 210, 205, 197); });
  for (const [x, y, angle] of [[104, 197, 0], [128, 196.5, -0.05]] as const) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    paint(ctx, '#e04a3f', (p) => p.roundRect(-11, -5, 22, 10, 2.5), 1.7);
    ctx.fillStyle = palette.lit ? '#ffd879' : '#ffffff';
    for (const wx of [-8, -2, 4]) ctx.fillRect(wx, -2.5, 4, 3.5);
    ctx.restore();
  }
  // 木屋与冷杉
  const pine = tone(palette, '#4f9468', '#6f7a50', '#24494f');
  fir(ctx, pine, 40, 220, 30);
  fir(ctx, pine, 158, 224, 32);
  chalet(ctx, palette, 50, 234, 38);
  chalet(ctx, palette, 106, 237, 34);
  fir(ctx, pine, 97, 240, 28);
}

/** 日内瓦：莱芒湖上的大喷泉，远处是勃朗峰。 */
export function drawGeneva(ctx: Ctx, palette: Palette): void {
  const line0 = 200;
  // 勃朗峰
  paint(ctx, tone(palette, '#a9bfdc', '#d39c9c', '#40508a'), (p) => polygon(p, [
    [28, 190], [28, 168], [48, 152], [62, 160], [92, 134], [104, 128], [118, 138], [132, 134], [156, 156], [176, 146], [205, 166], [205, 190],
  ]), 1.8);
  paint(ctx, isNight(palette) ? '#cfd9f6' : '#ffffff', (p) => polygon(p, [
    [76, 148], [92, 134], [104, 128], [118, 138], [132, 134], [146, 147], [136, 147], [128, 143], [118, 150], [106, 142], [94, 149], [86, 146],
  ]), 1.4);
  paint(ctx, tone(palette, '#8dbf8f', '#ab8d6c', '#34586a'), (p) => {
    p.moveTo(28, line0);
    p.lineTo(28, 182);
    p.quadraticCurveTo(80, 170, 124, 180);
    p.quadraticCurveTo(168, 172, 205, 180);
    p.lineTo(205, line0);
    p.closePath();
  }, 1.6);
  // 湖畔老楼
  for (const [x, width, top] of [[36, 18, 178], [54, 16, 183], [112, 18, 180], [130, 20, 176], [150, 16, 182], [166, 20, 178]] as const) {
    paint(ctx, tone(palette, '#f7ead3', '#eccfb3', '#6c78a8'), (p) => p.rect(x, top, width, line0 - top), 1.5);
    paint(ctx, tone(palette, '#b98a72', '#a0705f', '#4a4c7c'), (p) => polygon(p, [[x - 1, top], [x + 3, top - 7], [x + width - 3, top - 7], [x + width + 1, top]]), 1.5);
    ctx.fillStyle = palette.lit ? '#ffd879' : '#9db3c8';
    for (let wx = x + 3; wx < x + width - 3; wx += 5) {
      ctx.fillRect(wx, top + 4, 2.6, 4);
      ctx.fillRect(wx, top + 11, 2.6, 4);
    }
  }
  drawBay(ctx, palette, [50, 124, 150], line0);
  // 大喷泉：细水柱直冲天际，到顶后像羽毛一样随风飘落
  const column = (p: Path2D | Ctx) => {
    p.moveTo(74, 209);
    p.quadraticCurveTo(76, 140, 77, 92);
    p.quadraticCurveTo(79, 76, 89, 82);
    p.quadraticCurveTo(99, 82, 101, 94);
    p.quadraticCurveTo(110, 100, 109, 114);
    p.quadraticCurveTo(116, 124, 112, 138);
    p.quadraticCurveTo(117, 150, 111, 162);
    p.quadraticCurveTo(112, 176, 104, 184);
    p.quadraticCurveTo(104, 150, 96, 128);
    p.quadraticCurveTo(90, 112, 84, 110);
    p.quadraticCurveTo(81, 150, 81, 209);
  };
  const mist = ctx.createLinearGradient(0, 120, 0, 186);
  const spray = tone(palette, '255,255,255', '255,246,236', '205,222,255');
  mist.addColorStop(0, `rgba(${spray},0.92)`);
  mist.addColorStop(1, `rgba(${spray},0.35)`);
  ctx.fillStyle = mist;
  ctx.beginPath();
  column(ctx);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = `rgba(${spray},0.95)`;
  ctx.fillRect(75.6, 120, 5, 89);
  const mistLine = tone(palette, '#7fb4d6', '#cf8f86', '#8fa4e0');
  line(ctx, 1.4, () => column(ctx), mistLine);
  line(ctx, 1.8, () => {
    for (const [x, y] of [[92, 94], [99, 110], [103, 128], [106, 146], [107, 164]] as const) {
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 3, y + 3, x + 3.5, y + 8);
    }
    for (const [x, y] of [[98, 194], [105, 192], [111, 186]] as const) {
      ctx.moveTo(x, y);
      ctx.lineTo(x + 0.8, y + 4);
    }
  }, mistLine);
  paint(ctx, '#d8d2c8', (p) => p.roundRect(68, 208, 19, 5, 2), 1.5);
  // 白色游船
  paint(ctx, '#ffffff', (p) => {
    p.moveTo(112, 220);
    p.lineTo(158, 220);
    p.quadraticCurveTo(155, 229, 148, 229);
    p.lineTo(120, 229);
    p.quadraticCurveTo(114, 228, 112, 220);
    p.closePath();
  }, 1.7);
  paint(ctx, '#ffffff', (p) => p.roundRect(122, 212, 28, 8, 2), 1.6);
  ctx.fillStyle = palette.lit ? '#ffd879' : '#9cc9e0';
  for (let x = 125; x < 148; x += 6) ctx.fillRect(x, 214.5, 3.4, 3.4);
  swissFlag(ctx, 116, 199, 220);
  swan(ctx, 48, 232);
}

/** 琉森：开满花的卡佩尔廊桥与八角水塔，背后是皮拉图斯山。 */
export function drawLucerne(ctx: Ctx, palette: Palette): void {
  // 皮拉图斯山
  paint(ctx, tone(palette, '#9db2cd', '#c89296', '#3d4c82'), (p) => polygon(p, [
    [28, 192], [28, 160], [42, 142], [52, 146], [64, 118], [72, 124], [80, 108], [92, 128], [100, 124], [120, 150], [146, 158], [168, 148], [205, 168], [205, 192],
  ]), 1.8);
  ctx.fillStyle = isNight(palette) ? '#cfd9f6' : '#ffffff';
  for (const cap of [[[73, 121], [80, 108], [88, 121], [84, 125], [80, 120], [76, 126]], [[59, 129], [64, 118], [70, 123], [66, 129]]] as Points[]) {
    const path = new Path2D();
    polygon(path, cap);
    ctx.fill(path);
  }
  // 老城彩色山墙屋
  const line0 = 206;
  for (const [x, width, top, fill] of [[32, 15, 174, '#f6d9a8'], [47, 14, 180, '#f3b9a4'], [61, 16, 172, '#fbf3e4'], [77, 14, 179, '#cfe0c4'], [140, 16, 176, '#f6d9a8'], [156, 15, 181, '#f3b9a4'], [171, 18, 174, '#fbf3e4']] as const) {
    paint(ctx, isNight(palette) ? '#6875a6' : fill, (p) => p.rect(x, top, width, line0 - top), 1.5);
    paint(ctx, tone(palette, '#c0694f', '#a9574a', '#57426c'), (p) => polygon(p, [[x - 1.5, top], [x + width / 2, top - 11], [x + width + 1.5, top]]), 1.5);
    ctx.fillStyle = palette.lit ? '#ffd879' : '#8fa8c0';
    ctx.fillRect(x + 3, top + 4, 3, 4);
    ctx.fillRect(x + width - 6, top + 4, 3, 4);
  }
  drawBay(ctx, palette, [60, 118, 150], line0);
  // 廊桥：桥墩、木栏、长长的坡顶和一路鲜花
  const wood = tone(palette, '#a8714a', '#94593f', '#624659');
  for (let x = 40; x < 200; x += 22) paint(ctx, tone(palette, '#c9bfae', '#c2a493', '#5f6894'), (p) => p.rect(x, 212, 6, 12), 1.4);
  paint(ctx, wood, (p) => p.rect(glass.left - 3, 198, glass.right - glass.left + 6, 15), 1.8);
  ctx.fillStyle = palette.lit ? '#ffcf70' : '#5f3a28';
  for (let x = 33; x < 200; x += 9) ctx.fillRect(x, 200, 6, 5);
  paint(ctx, tone(palette, '#b5583f', '#9c4a3e', '#543c66'), (p) => polygon(p, [
    [glass.left - 3, 199], [glass.left - 3, 188], [glass.right + 3, 188], [glass.right + 3, 199],
  ]), 1.8);
  line(ctx, 1, () => {
    for (let x = 38; x < 200; x += 9) {
      ctx.moveTo(x, 190);
      ctx.lineTo(x - 2, 198);
    }
  }, 'rgba(72,36,28,0.4)');
  for (let x = 33, i = 0; x < 200; x += 6, i++) {
    ctx.fillStyle = ['#ff6b7f', '#ffb3c7', '#ff8f5a'][i % 3];
    ctx.beginPath();
    ctx.arc(x, 211 + (i % 2), 3, 0, Math.PI * 2);
    ctx.fill();
  }
  // 八角水塔
  const stone = tone(palette, '#e2d3ba', '#d9b79c', '#7f89b6');
  paint(ctx, stone, (p) => polygon(p, [[100, 222], [101, 150], [131, 150], [132, 222]]), 2.1);
  ctx.fillStyle = 'rgba(72,36,28,0.12)';
  ctx.fillRect(122, 151, 8.5, 70);
  line(ctx, 1.2, () => {
    ctx.moveTo(110, 151);
    ctx.lineTo(109.5, 221);
    ctx.moveTo(122, 151);
    ctx.lineTo(122.5, 221);
  }, 'rgba(72,36,28,0.4)');
  ctx.fillStyle = palette.lit ? '#ffd879' : '#6b4a3a';
  for (const y of [158, 176, 194]) ctx.fillRect(114, y, 4.5, 7);
  paint(ctx, tone(palette, '#b5583f', '#9c4a3e', '#543c66'), (p) => {
    p.moveTo(94, 152);
    p.quadraticCurveTo(108, 142, 116, 106);
    p.quadraticCurveTo(124, 142, 138, 152);
    p.closePath();
  }, 2.1);
  line(ctx, 1.6, () => { ctx.moveTo(116, 106); ctx.lineTo(116, 98); });
  ctx.fillStyle = '#f2c14e';
  ctx.beginPath();
  ctx.arc(116, 98, 2, 0, Math.PI * 2);
  ctx.fill();
  swan(ctx, 62, 234);
}

/** 石灰岩孤岛：陡直的崖壁，海浪在水线处掏出凹槽，顶上和岩缝里长着树。 */
function karst(ctx: Ctx, palette: Palette, x: number, base: number, half: number, height: number, notch: number): void {
  const at = (dx: number, dy: number): readonly [number, number] => [x + half * dx, base - height * dy];
  paint(ctx, tone(palette, '#d3c6b4', '#c99a86', '#5b6796'), (p) => polygon(p, [
    at(-notch, 0), at(-notch - 0.06, 0.14), at(-0.94, 0.24), at(-1, 0.44), at(-0.86, 0.56), at(-0.9, 0.76), at(-0.62, 0.86),
    at(-0.4, 0.98), at(-0.06, 0.92), at(0.22, 1), at(0.5, 0.86), at(0.76, 0.8), at(0.84, 0.58), at(1, 0.46), at(0.96, 0.24),
    at(notch + 0.06, 0.14), at(notch, 0),
  ]), 2);
  line(ctx, 1.4, () => {
    for (const [dx, from, to] of [[-0.5, 0.6, 0.34], [-0.1, 0.5, 0.2], [0.3, 0.66, 0.42], [0.62, 0.42, 0.22]] as const) {
      ctx.moveTo(...at(dx, from));
      ctx.lineTo(...at(dx + 0.05, to));
    }
  }, tone(palette, '#a8967f', '#a87566', '#46517f'));
  const green = tone(palette, '#6db36f', '#8f8f58', '#2f6660');
  for (const [dx, dy, size] of [[-0.78, 0.76, 0.24], [0.74, 0.74, 0.26], [0.42, 0.9, 0.3], [-0.42, 0.95, 0.32], [0.04, 1, 0.34]] as const) {
    paint(ctx, green, (p) => p.ellipse(...at(dx, dy), half * size, Math.max(5, half * size * 0.72), 0, 0, Math.PI * 2), 1.5);
  }
  ctx.fillStyle = green;
  for (const [dx, dy, size] of [[-0.4, 0.86, 0.34], [0.1, 0.9, 0.4], [0.5, 0.82, 0.26], [0.8, 0.42, 0.14], [-0.76, 0.4, 0.13]] as const) {
    ctx.beginPath();
    ctx.ellipse(...at(dx, dy), half * size, half * size * 0.6, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** 普吉岛：海上的石灰岩孤岛、系着彩带的长尾船和椰子树。 */
export function drawPhuket(ctx: Ctx, palette: Palette): void {
  const line0 = 192;
  ctx.fillStyle = palette.far;
  ctx.beginPath();
  ctx.ellipse(48, line0, 26, 16, 0, Math.PI, 0);
  ctx.ellipse(84, line0, 16, 10, 0, Math.PI, 0);
  ctx.fill();
  drawBay(ctx, { ...palette, water: tone(palette, '#4cc6cf', palette.water, palette.water) }, [98, 124, 148], line0);
  karst(ctx, palette, 156, 202, 27, 72, 0.84);
  karst(ctx, palette, 109, 208, 13, 74, 0.55);
  // 岛脚的浪花
  line(ctx, 2, () => {
    ctx.moveTo(98, 209);
    ctx.lineTo(120, 209);
    ctx.moveTo(136, 203);
    ctx.lineTo(172, 203);
  }, palette.ripple);
  // 沙滩与椰子树
  paint(ctx, tone(palette, '#f8e3b4', '#dfba90', '#7a7ba0'), (p) => {
    p.moveTo(28, glass.bottom + 3);
    p.lineTo(28, 210);
    p.quadraticCurveTo(62, 208, 86, glass.bottom + 3);
    p.closePath();
  }, 1.8);
  drawPalm(ctx, palette, 64, 138, -1);
  // 长尾船
  paint(ctx, '#c97b4a', (p) => {
    p.moveTo(92, 221);
    p.lineTo(136, 222);
    p.quadraticCurveTo(149, 220, 153, 206);
    p.lineTo(157, 207);
    p.quadraticCurveTo(155, 226, 142, 232);
    p.lineTo(100, 232);
    p.quadraticCurveTo(94, 229, 92, 221);
    p.closePath();
  }, 1.8);
  line(ctx, 1.6, () => {
    for (const x of [106, 130]) {
      ctx.moveTo(x, 222);
      ctx.lineTo(x, 211);
    }
  });
  paint(ctx, '#5b9fe0', (p) => {
    p.moveTo(101, 212);
    p.quadraticCurveTo(118, 203, 135, 212);
    p.closePath();
  }, 1.6);
  for (const [dy, color] of [[0, '#ff5a7a'], [3.4, '#ffd24a'], [6.8, '#58c08a']] as const) {
    line(ctx, 3, () => {
      ctx.moveTo(152 - dy * 0.35, 210 + dy);
      ctx.lineTo(157 - dy * 0.3, 211 + dy);
    }, color);
  }
}

/** 吉隆坡：双子塔与天桥，左边是吉隆坡塔。 */
export function drawKualaLumpur(ctx: Ctx, palette: Palette): void {
  farSkyline(ctx, palette, 212);
  // 吉隆坡塔
  paint(ctx, palette.building, (p) => polygon(p, [[47, 212], [49, 142], [55, 142], [57, 212]]), 1.8);
  paint(ctx, palette.building, (p) => {
    p.moveTo(47, 144);
    p.lineTo(41, 133);
    p.lineTo(63, 133);
    p.lineTo(57, 144);
    p.closePath();
  }, 1.8);
  paint(ctx, palette.lit ? '#ffd879' : '#9fd0e4', (p) => p.roundRect(40, 127, 24, 6.5, 2), 1.6);
  paint(ctx, palette.building, (p) => p.rect(48, 118, 8, 9), 1.6);
  line(ctx, 2, () => { ctx.moveTo(52, 118); ctx.lineTo(52, 96); });
  // 天桥
  const steel = tone(palette, '#dbe7ef', '#f0d9cb', '#7f90c8');
  line(ctx, 2.2, () => {
    ctx.moveTo(97, 188);
    ctx.lineTo(108, 167);
    ctx.lineTo(119, 188);
  });
  paint(ctx, steel, (p) => p.rect(94, 160, 28, 7), 1.7);
  // 双子塔：逐级收分的塔身和尖顶
  for (const x of [85, 131]) {
    const steps: Points = [[13, 214], [13, 142], [11, 142], [11, 122], [8.6, 122], [8.6, 108], [6, 108], [6, 98], [3.4, 98], [2.2, 90]];
    paint(ctx, steel, (p) => polygon(p, [
      ...steps.map(([half, y]) => [x - half, y] as const),
      ...[...steps].reverse().map(([half, y]) => [x + half, y] as const),
    ]), 2.1);
    ctx.fillStyle = 'rgba(72,36,28,0.10)';
    ctx.fillRect(x + 5, 143, 7, 70);
    windows(ctx, palette, x - 9.5, 148, 19, 212, 7);
    windows(ctx, palette, x - 7.5, 127, 15, 145, 7);
    ctx.fillStyle = palette.lit ? '#ffd879' : '#cfe3ee';
    ctx.fillRect(x - 5.5, 113, 11, 2.6);
    ctx.fillRect(x - 3.4, 102, 6.8, 2.4);
    line(ctx, 2, () => { ctx.moveTo(x, 90); ctx.lineTo(x, 74); });
    ctx.fillStyle = palette.lit ? '#fff2b8' : '#ffffff';
    ctx.beginPath();
    ctx.arc(x, 87, 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.3;
    ctx.stroke();
  }
  // 城中城公园与音乐喷泉
  const tree = tone(palette, '#79be74', '#93945a', '#316460');
  for (const [x, r] of [[36, 11], [54, 13], [72, 10], [140, 11], [158, 13], [180, 14]] as const) {
    paint(ctx, tree, (p) => p.arc(x, 214, r, 0, Math.PI * 2), 1.7);
  }
  drawBay(ctx, palette, [70, 104, 140], 218);
  const jets = palette.lit ? ['#ff9ecb', '#ffe08a', '#8fe3ff', '#ffe08a', '#ff9ecb'] : ['#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff'];
  jets.forEach((color, i) => {
    const x = 84 + i * 12;
    const height = [12, 18, 25, 18, 12][i];
    line(ctx, 2.6, () => {
      ctx.moveTo(x, 230);
      ctx.lineTo(x, 230 - height);
      ctx.moveTo(x, 230 - height);
      ctx.quadraticCurveTo(x - 4, 230 - height - 1, x - 5, 230 - height + 6);
      ctx.moveTo(x, 230 - height);
      ctx.quadraticCurveTo(x + 4, 230 - height - 1, x + 5, 230 - height + 6);
    }, color);
  });
}
