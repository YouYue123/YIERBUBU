import './style.css';
import { keyAtPoint, keyForCode, keyPoint, keyPosition, type KeyPlacement } from './keyboard';
import { mouseGripPoint, mouseHome, type MousePosition } from './mouse';
import { drawBearScene, drawSceneChair, scene, setHolidayHat, type Character, type HeadHitArea, type HeadRubMotion, type PawMotion } from './bearScene';
import { drawFishingFrame, fishingEntryFrame, fishingFrameMs } from './fishing';
import { fishingChairMotion, fishingEnterMs, fishingHandoff } from './fishingChairMotion';
import { smoothStep } from './drawUtils';
import {
  bobaDurationMs, deepSleepIdleMs, deskIdleEnterMs, deskIdleExitPoseAt, deskIdleFrameMs, deskIdlePoseAt, idleDelayMs,
  isLateNight, shortIdleCooldownMs, teaDurationMs, shortIdleMaxMs, shortIdleMinMs, shortIdleTriggerChance, type DeskIdlePose,
  type IdleKind,
} from './idleActions';
import { characterSwitchMs, drawCharacterSwitch, switchSpritesReady } from './characterSwitch';
import { drawEntrance, entranceMs } from './entrance';
import { drawExit, exitMs, redrawWhenExitLoads } from './exit';
import { drawStretchFrame, stretchFramesReady } from './stretch';
import { stretchChairMotion, stretchDurationMs } from './stretchMotion';
import { whistleDurationMs } from './whistle';
import { drawMakeupFrame } from './makeup';
import { makeupDurationMs, makeupNextFrameIn } from './makeupMotion';
import { nosePickDurationMs, nosePickNextFrameIn } from './nosePick';
import { colaDurationMs } from './cola';
import { cookieDurationMs } from './cookie';
import { drumstickDurationMs } from './drumstick';
import { noodleDurationMs } from './noodle';
import { drawCheekPinchFrame, type CheekPinchMotion } from './cheekPinch';
import { showKeyProjection } from './keyProjection';
import { tauri, type Countdown, type PetPreferences, type PetSettings } from './desktopApi';
import { drawSceneBackdrop, msUntilDayPartChange, sceneFromTimeZone, type SceneChoice, type SceneId } from './scene';
import { drawHolidayRoom, holidayAt, holidayHats, holidayWindowDecor, type Holiday } from './holiday';
import { flushStats, recordKey, todayStats } from './stats';
import { drawStatsCard, onStatsCard } from './statsCard';
import { isDue, playChime, untilNextText } from './countdown';
import { drawCountdownSign, onCountdownSign, signSwingMs } from './countdownSign';
import { ClaudeOverlay, type ClaudeDone, type ClaudeStatus } from './claudeStatus';
import { WorkActor, WorkRhythm, type WorkFace } from './claudeWork';
import { LanOverlay, prankText, sentText, type LanIncoming, type LanNote, type LanSent } from './lanPlay';
import { noteFace } from './stickyNote';
import { cutVisit, drawVisit, isPrank, otherCharacter, visitDuration, visitLabel, type Prank, type Visit } from './visit';

const contactProgress = 0.75;
const minTapProgress = 0.94;
const changeKeySeconds = 0.06;
const mouseIdleDelayMs = 350;
const keyReleaseForMouse = 0.38;
const headRubRadius = 78;
const windowDragThreshold = 4;
const rapidKeyGapMs = 300;
const sweatDelayMs = 3_000;
const sweatFadeMs = 240;
const fishingExitMs = 1_340;
const fishingCycleStartMs = fishingEnterMs * fishingHandoff;
const fishingEntryOffsetMs = 62;
// Claude 干活时：忙久了冒汗，你不在时偶尔歇口气吃喝两口；你一敲键盘就让位。
const claudeSweatAfterMs = 120_000;
const claudeUserQuietMs = 1_200;
const claudeBreakEveryMs = 5 * 60_000;
const claudeBreakQuietMs = 20_000;
const claudeBreaks: readonly IdleKind[] = ['tea', 'boba', 'cola', 'cookie'];
const claudeFrameMs = 33;
// 双人互动：揉头时隔一会儿告诉对方一次；对方的捣乱最多排这么多个。
const lanRubEveryMs = 1_200;
const lanQueueMax = 3;

type PetAction =
  | { kind: 'key' | 'backgroundKey'; code: string; down: boolean }
  | { kind: 'mouse'; dx: number; dy: number }
  | { kind: 'activity' }
  | { kind: 'reset' };

const petWindow = tauri?.window.getCurrentWindow();
if (petWindow) document.documentElement.classList.add('desktop-pet');

interface KeyMotion {
  key: KeyPlacement;
  holds: number;
  progress: number;
  completingTap: boolean;
  /** Claude 随手点的键，头不跟着转过去。 */
  ambient?: boolean;
}

interface HandTarget {
  id: KeyPlacement | 'mouse';
  pose: PawMotion;
}

interface HandMotion {
  target: HandTarget['id'] | null;
  pose: PawMotion | null;
  from: PawMotion | null;
  travel: number;
}

interface HeadRubGesture {
  pointerId: number;
  start: MousePosition;
  offset: MousePosition;
}

interface PendingKeyTap {
  pointerId: number;
  start: MousePosition;
  key: KeyPlacement;
}

interface FishingMotion {
  amount: number;
  elapsedMs: number;
}

type LongIdleKind = 'fishing' | 'phone';

const shortIdleActions = {
  tea: { durationMs: teaDurationMs, weight: 2 },
  boba: { durationMs: bobaDurationMs, weight: 2 },
  cola: { durationMs: colaDurationMs, weight: 1 },
  noodle: { durationMs: noodleDurationMs, weight: 1 },
  drumstick: { durationMs: drumstickDurationMs, weight: 1 },
  cookie: { durationMs: cookieDurationMs, weight: 1 },
  stretch: { durationMs: stretchDurationMs, weight: 2, ready: stretchFramesReady },
  whistle: { durationMs: whistleDurationMs, weight: 1 },
  makeup: {
    durationMs: makeupDurationMs, weight: 2, nextFrameIn: makeupNextFrameIn,
    ready: (character: Character) => character === '一二',
  },
  nosePick: {
    durationMs: nosePickDurationMs, weight: 2, nextFrameIn: (elapsedMs: number) => nosePickNextFrameIn(elapsedMs, deskIdleFrameMs),
    ready: (character: Character) => character === '布布',
  },
};
type ShortIdleKind = keyof typeof shortIdleActions;
const shortIdleKinds = Object.keys(shortIdleActions) as ShortIdleKind[];

function isShortIdle(kind: IdleKind): kind is ShortIdleKind {
  return Object.hasOwn(shortIdleActions, kind);
}

function isIdleAvailable(kind: IdleKind, character: Character): boolean {
  if (!isShortIdle(kind)) return true;
  const action = shortIdleActions[kind];
  return !('ready' in action) || action.ready(character);
}

function pickShortIdle(character: Character): ShortIdleKind {
  const available = shortIdleKinds.filter(kind => isIdleAvailable(kind, character));
  let draw = Math.random() * available.reduce((total, kind) => total + shortIdleActions[kind].weight, 0);
  for (const kind of available) {
    draw -= shortIdleActions[kind].weight;
    if (draw < 0) return kind;
  }
  return available[available.length - 1];
}

function randomShortIdleDelay(): number {
  return shortIdleMinMs + Math.random() * (shortIdleMaxMs - shortIdleMinMs);
}

// manual：从菜单手动触发。只有敲键或左键点按桌宠才会打断，移动鼠标（包括去点菜单）不会。
interface QueuedIdle {
  kind: IdleKind;
  manual: boolean;
}

type IdleExit =
  | { kind: 'fishing'; at: number; elapsedMs: number }
  | { kind: 'desk'; at: number; from: DeskIdlePose };

const idleDescriptions: Record<IdleKind, string> = {
  fishing: '正在摸鱼',
  phone: '正在偷偷玩手机',
  tea: '正在喝热茶',
  boba: '正在喝珍珠奶茶',
  cola: '正在喝可乐',
  noodle: '正在吃泡面',
  drumstick: '正在啃鸡腿',
  cookie: '正在吃饼干',
  stretch: '正在伸懒腰',
  whistle: '正在吹口哨',
  makeup: '正在补妆',
  nosePick: '正在抠鼻屎',
  sleep: '正在打瞌睡',
};

function idleEnterDuration(kind: IdleKind): number {
  return kind === 'fishing' ? fishingEnterMs : deskIdleEnterMs[kind];
}

const canvas = document.querySelector<HTMLCanvasElement>('#bear-scene');
const status = document.querySelector<HTMLParagraphElement>('#press-status');
const characters = document.querySelector<HTMLFieldSetElement>('#characters');
const context = canvas?.getContext('2d');

if (!canvas || !status || !context || !characters) {
  throw new Error('一二和布布的画面需要 Canvas 2D、角色选择和按键状态提示。');
}

void startBearScene(canvas, context, status, characters);

function pressDepthAt(progress: number): number {
  return Math.max(0, (progress - contactProgress) / (1 - contactProgress));
}

function keyTarget(motion: KeyMotion | null, devicesFacePet: boolean): HandTarget | null {
  if (!motion) return null;
  const depth = pressDepthAt(motion.progress);
  return {
    id: motion.key,
    pose: { aim: keyPoint(motion.key, depth, devicesFacePet), swing: Math.min(1, motion.progress / contactProgress), pressDepth: depth },
  };
}

function updateHand(hand: HandMotion, target: HandTarget | null, seconds: number): boolean {
  if (!target) {
    hand.target = null;
    hand.pose = null;
    hand.from = null;
    return false;
  }

  const next = target.pose;
  if (hand.target !== target.id) {
    hand.target = target.id;
    hand.from = hand.pose;
    hand.travel = 0;
  }

  // 同一只爪换键或在键盘和鼠标之间切换时，从当前画面接着走。
  hand.travel = Math.min(1, hand.travel + seconds / changeKeySeconds);
  if (hand.from && hand.travel < 1) {
    const mix = hand.travel * hand.travel * (3 - 2 * hand.travel);
    const from = hand.from;
    hand.pose = {
      aim: { x: from.aim.x + (next.aim.x - from.aim.x) * mix, y: from.aim.y + (next.aim.y - from.aim.y) * mix },
      swing: Math.max(0, from.swing + (next.swing - from.swing) * mix - 0.26 * Math.sin(Math.PI * mix)),
      pressDepth: from.pressDepth + (next.pressDepth - from.pressDepth) * mix,
      mouseGrip: (from.mouseGrip ?? 0) * (1 - mix) + (next.mouseGrip ?? 0) * mix,
    };
    return true;
  }

  hand.pose = next;
  hand.from = null;
  return false;
}

function approach(value: number, target: number, blend: number, tolerance: number): number {
  const next = value + (target - value) * blend;
  return Math.abs(next - target) < tolerance ? target : next;
}

async function startBearScene(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  status: HTMLParagraphElement,
  characters: HTMLFieldSetElement,
): Promise<void> {
  const header = characters.closest('header')!;
  const stage = canvas.closest<HTMLDivElement>('.scene-stage')!;
  const projectionControl = document.querySelector<HTMLInputElement>('#pet-key-projection')!;
  const projectionLayer = document.querySelector<HTMLDivElement>('#key-projections')!;
  let inputEnabled = true;
  let projectionEnabled = projectionControl.checked;
  const depths = new Map<KeyPlacement, number>();
  const mouse = { ...mouseHome };
  const workstation = { pressDepths: depths, mouse, devicesFacePet: false };
  let character = syncCharacter();
  // 窗外场景：设置里的选择 + 定位结果（定位不可用时按时区推测）。
  let sceneChoice: SceneChoice = 'auto';
  let detectedScene: { scene: SceneId | null; known: boolean } = { scene: null, known: false };

  function setSceneOpacity(percentage: number): void {
    const opacity = String(percentage / 100);
    if (stage.style.opacity !== opacity) stage.style.opacity = opacity;
  }

  if (tauri) {
    const { core } = tauri;
    try {
      const settings = await core.invoke<PetSettings>('get_pet_settings');
      inputEnabled = settings.inputEnabled;
      character = settings.preferences.character;
      projectionEnabled = settings.preferences.keyProjection;
      workstation.devicesFacePet = settings.preferences.devicesFacePet;
      setSceneOpacity(settings.preferences.opacity);
      sceneChoice = settings.preferences.scene ?? 'auto';
      detectedScene = { scene: (settings.detectedScene as SceneId | null) ?? null, known: settings.locationKnown ?? false };
    } catch (error) {
      console.error('读取桌宠设置失败', error);
    }
    canvas.tabIndex = 0;
    canvas.title = '按住头顶揉一揉，按住左脸颊捏一捏，拖动身体或键盘移动桌宠，右键打开桌宠菜单';
    canvas.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      void core.invoke('open_pet_menu').catch((error: unknown) => {
        console.error('打开桌宠菜单失败', error);
        status.textContent = '打开桌宠菜单失败';
      });
    });
  } else {
    projectionControl.addEventListener('change', () => setProjectionEnabled(projectionControl.checked));
    characters.addEventListener('change', () => selectCharacter(syncCharacter()));
    const idleControl = document.querySelector<HTMLSelectElement>('#play-idle')!;
    idleControl.addEventListener('change', () => {
      if (idleControl.value) playIdle(idleControl.value as IdleKind);
      idleControl.value = '';
    });
    const sceneControl = document.querySelector<HTMLSelectElement>('#scene-choice')!;
    sceneControl.addEventListener('change', () => {
      sceneChoice = sceneControl.value as SceneChoice;
      updateBackdrop();
    });
    // 预览里可以把时间拨到早晚，检查天色。
    const hourControl = document.querySelector<HTMLSelectElement>('#scene-hour')!;
    hourControl.addEventListener('change', () => {
      const RealDate = Date;
      if (hourControl.value === '') {
        window.Date = RealDate;
      } else {
        const hour = Number(hourControl.value);
        window.Date = class extends RealDate {
          constructor(...args: []) {
            super(...args);
            if (args.length === 0) this.setHours(hour, 0, 0, 0);
          }
        } as DateConstructor;
      }
      render();
    });
    document.querySelector<HTMLButtonElement>('#stats-debug')!.addEventListener('click', () => setStatsSign(!statsSignVisible));
    // 浏览器预览连不了另一台电脑，用下拉框模拟对方发来的动作。
    const lanControl = document.querySelector<HTMLSelectElement>('#lan-debug')!;
    lanControl.addEventListener('change', () => {
      const [kind, detail = ''] = lanControl.value.split(':');
      const from = otherCharacter(character);
      const now = performance.now();
      if (kind === 'note') receiveLan({ kind, text: detail, from });
      else if (kind === 'prank' && isPrank(detail)) receiveLan({ kind, prank: detail, from });
      else if (kind === 'rub') receiveLan({ kind, from });
      else if (kind === 'cuddle') {
        receiveLan({ kind: 'rub', from });
        lan.tryCuddle(character, now);
      } else if (kind === 'sent') showLanSent({ kind: 'prank', prank: 'bonk', outcome: detail as LanSent['outcome'] });
      lanControl.value = '';
    });
    const countdownControl = document.querySelector<HTMLSelectElement>('#countdown-debug')!;
    countdownControl.addEventListener('change', () => {
      const [seconds, label = ''] = countdownControl.value.split(':');
      setCountdowns(seconds ? [{ id: crypto.randomUUID(), label, at: Date.now() + Number(seconds) * 1_000, chime: false }] : []);
    });
    // 浏览器预览没有 Claude 钩子，用下拉框模拟各种状态。
    const claudeControl = document.querySelector<HTMLSelectElement>('#claude-debug')!;
    claudeControl.addEventListener('change', () => {
      const [state, detail = 'thinking', count = '1'] = claudeControl.value.split(':');
      const finished = state === 'done' || state === 'error';
      applyClaudeStatus({
        state: finished ? 'idle' : state as ClaudeStatus['state'],
        activity: state === 'busy' ? detail as ClaudeStatus['activity'] : 'thinking',
        ask: state === 'attention' ? detail as ClaudeStatus['ask'] : null,
        activeCount: finished || state === 'idle' ? 0 : Number(count),
        cwdName: 'YIERBUBU',
        enabled: true,
      });
      if (finished) notifyClaudeDone({ ok: state === 'done', cwdName: 'YIERBUBU' });
    });
    const holidayControl = document.querySelector<HTMLSelectElement>('#holiday-debug')!;
    holidayControl.addEventListener('change', () => {
      holidayOverride = holidayControl.value === '' ? null : holidayControl.value as Holiday | 'none';
      render();
    });
  }

  let selectedCharacter = character;
  let characterSwitch: { to: Character; startedAt: number } | null = null;
  let gazeKey: KeyPlacement | undefined;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let entranceStartedAt: number | null = reducedMotion.matches || document.hidden ? null : performance.now();
  let exitStartedAt: number | null = null;
  const inputs = new Map<string, KeyMotion>();
  const motions = new Map<KeyPlacement, KeyMotion>();
  const left: HandMotion = { target: null, pose: null, from: null, travel: 1 };
  const right: HandMotion = { ...left };
  const headRub: HeadRubMotion = { x: 0, y: 0, amount: 0 };
  const cheekPinch: CheekPinchMotion = { x: 0, y: 0, amount: 0, returning: false };
  let headHitArea: HeadHitArea | null = null;
  let headRubGesture: HeadRubGesture | null = null;
  let cheekPinchGesture: HeadRubGesture | null = null;
  let pendingKeyTap: PendingKeyTap | null = null;
  let pointer: MousePosition | null = null;
  let nativeMouse = false;
  let mouseIdleTimer: number | undefined;
  let frameId: number | null = null;
  let previousTime = 0;
  let typingStartedAt = -Infinity;
  let lastKeyPressAt = -Infinity;
  let sweat: { startedAt: number; lastPressAt: number } | null = null;
  let sweatIdleTimer: number | undefined;
  let lastActivityAt = performance.now();
  let activeIdle: (QueuedIdle & { startedAt: number }) | null = null;
  let idleExit: IdleExit | null = null;
  // 等当前待机的退场动画播完后再开始的下一个待机（深度打盹或菜单选择的动作）。
  let pendingIdle: QueuedIdle | null = null;
  let lastLongIdle: LongIdleKind | null = null;
  let lastShortIdleEndedAt = -Infinity;
  let shortIdleAttemptedForAt = -1;
  let shortIdleDelayMs = randomShortIdleDelay();
  let idleTimer: number | undefined;
  let idleTimerAt = Infinity;
  let fishingFrameVisible = false;
  let backdrop: SceneId | null = null;
  let dayPartTimer: number | undefined;
  // 预览里可以强制显示某个节日；null 表示按日期。
  let holidayOverride: Holiday | 'none' | null = null;
  // 今日统计挂牌：菜单开关，选择存在本机。
  /** 最近到点的排在最前面，挂牌只显示它。 */
  let countdowns: Countdown[] = [];
  let countdownTimer: number | undefined;
  /** 挂牌上这个倒计时从什么时候开始摇。 */
  let dueSince: { id: string; at: number } | null = null;
  const statsSignKey = 'yierbubu.statsSign';
  let statsSignVisible = localStorage.getItem(statsSignKey) === 'on';
  // 配对的 TA 正在来捣乱；期间画面上只有一个角色。
  let visit: Visit | null = null;
  const lan = new LanOverlay();
  const lanQueue: Exclude<LanIncoming, { kind: 'rub' }>[] = [];
  let lanQueueTimer: number | undefined;
  let lanRedrawTimer: number | undefined;
  let lanNoteTimer: number | undefined;
  /** 正在往脸上贴的那张，演完贴到窗户上。 */
  let visitNote: LanNote | null = null;
  let lanRubTimer: number | undefined;
  const claude = new ClaudeOverlay();
  const claudeActor = new WorkActor();
  const claudeRhythm = new WorkRhythm();
  let claudeBusySince: number | null = null;
  let claudeBreakAt = Infinity;
  let claudeTypingTimer: number | undefined;
  let claudeDoneTimer: number | undefined;
  let claudeFrameTimer: number | undefined;
  let claudeTapSeq = 0;
  let lastUserKeyAt = -Infinity;
  let lastUserActivityAt = performance.now();

  function setProjectionEnabled(enabled: boolean): void {
    projectionEnabled = enabled;
    if (!enabled) projectionLayer.replaceChildren();
  }

  function fishingMotionAt(now: number): FishingMotion | null {
    if (reducedMotion.matches) {
      if (idleExit?.kind === 'fishing') idleExit = null;
      return activeIdle?.kind === 'fishing' ? { elapsedMs: fishingEnterMs, amount: 1 } : null;
    }
    if (activeIdle?.kind === 'fishing') {
      const elapsedMs = now - activeIdle.startedAt;
      return { elapsedMs, amount: Math.min(1, elapsedMs / fishingEnterMs) };
    }
    if (idleExit?.kind !== 'fishing') return null;
    const remaining = 1 - (now - idleExit.at) / fishingExitMs;
    if (remaining <= 0) {
      idleExit = null;
      return null;
    }
    const { elapsedMs } = idleExit;
    return { elapsedMs, amount: Math.min(1, elapsedMs / fishingEnterMs) * remaining };
  }

  function isFishingVisible(fishing: FishingMotion | null): fishing is FishingMotion {
    return fishing !== null && fishing.amount > 0;
  }

  function currentDeskIdleAt(now: number): DeskIdlePose | null {
    if (reducedMotion.matches) {
      if (idleExit?.kind === 'desk') idleExit = null;
      return activeIdle && activeIdle.kind !== 'fishing'
        ? deskIdlePoseAt(activeIdle.kind, deskIdleEnterMs[activeIdle.kind], true, character)
        : null;
    }
    if (activeIdle && activeIdle.kind !== 'fishing') {
      return deskIdlePoseAt(activeIdle.kind, now - activeIdle.startedAt, false, character);
    }
    if (idleExit?.kind === 'desk') {
      const pose = deskIdleExitPoseAt(idleExit.from, now - idleExit.at);
      if (!pose) idleExit = null;
      return pose;
    }
    return null;
  }

  function pickLongIdle(now: number): IdleKind {
    // 深夜（23:00–05:00）满 2 分钟或持续无操作满 8 分钟直接趴睡；常规时段在摸鱼与偷偷玩手机间轮换。
    if (isLateNight() || now - lastActivityAt >= deepSleepIdleMs) return 'sleep';
    const next: LongIdleKind = lastLongIdle
      ? (lastLongIdle === 'fishing' ? 'phone' : 'fishing')
      : (Math.random() < 0.5 ? 'fishing' : 'phone');
    lastLongIdle = next;
    return next;
  }

  function nextShortIdleAt(): number {
    if (shortIdleAttemptedForAt === lastActivityAt) return Infinity;
    return Math.max(lastActivityAt + shortIdleDelayMs, lastShortIdleEndedAt + shortIdleCooldownMs);
  }

  function nextIdleWaitMs(now: number): number {
    return Math.min(lastActivityAt + idleDelayMs, nextShortIdleAt()) - now;
  }

  function startIdle(kind: IdleKind, now: number, manual = false): void {
    activeIdle = { kind, startedAt: now, manual };
    pendingIdle = null;
    // 手动触发本身就是一次操作，避免长待机一开始就被判定为深度打盹。
    if (manual) lastActivityAt = now;
    projectionLayer.replaceChildren();
    updateSceneLabel();
    status.textContent = `${character}${idleDescriptions[kind]}`;
  }

  function beginIdleExit(now: number, next: QueuedIdle | null = null): void {
    if (!activeIdle) return;
    const elapsedMs = now - activeIdle.startedAt;
    if (isShortIdle(activeIdle.kind)) lastShortIdleEndedAt = now;
    if (reducedMotion.matches) {
      idleExit = null;
    } else if (activeIdle.kind === 'fishing') {
      idleExit = { kind: 'fishing', at: now, elapsedMs };
    } else {
      const from = deskIdlePoseAt(activeIdle.kind, elapsedMs, false, character);
      idleExit = from ? { kind: 'desk', at: now, from } : null;
    }
    const previousText = `${character}${idleDescriptions[activeIdle.kind]}`;
    activeIdle = null;
    pendingIdle = next;
    if (status.textContent === previousText) status.textContent = '';
    updateSceneLabel();
  }

  function armIdleTimer(now: number, waitMs: number): void {
    const delay = Math.max(1, Math.ceil(waitMs));
    idleTimerAt = now + delay;
    idleTimer = window.setTimeout(updateIdleScene, delay);
  }

  function scheduleIdleTick(now: number): void {
    window.clearTimeout(idleTimer);
    idleTimer = undefined;
    idleTimerAt = Infinity;
    if (document.hidden || entranceStartedAt !== null || exitStartedAt !== null || visit) return;

    if (!activeIdle) {
      if (pendingIdle || idleExit) return;
      armIdleTimer(now, nextIdleWaitMs(now));
      return;
    }

    if (isShortIdle(activeIdle.kind)) {
      const action = shortIdleActions[activeIdle.kind];
      const elapsed = now - activeIdle.startedAt;
      const remaining = action.durationMs - elapsed;
      if (remaining <= 0) {
        beginIdleExit(now);
        scheduleMotion();
        if (reducedMotion.matches) scheduleIdleTick(now);
        return;
      }
      if (reducedMotion.matches) {
        armIdleTimer(now, remaining);
        return;
      }
      if ('nextFrameIn' in action) {
        armIdleTimer(now, action.nextFrameIn(elapsed));
        return;
      }
      const enterMs = deskIdleEnterMs[activeIdle.kind];
      if (elapsed < enterMs) scheduleMotion();
      const wait = elapsed < enterMs ? enterMs - elapsed : deskIdleFrameMs;
      armIdleTimer(now, Math.min(wait, remaining));
      return;
    }

    const deepSleepRemaining = activeIdle.kind !== 'sleep' ? lastActivityAt + deepSleepIdleMs - now : Infinity;
    if (deepSleepRemaining <= 0) {
      beginIdleExit(now, { kind: 'sleep', manual: false });
      scheduleMotion();
      return;
    }

    if (reducedMotion.matches) {
      if (Number.isFinite(deepSleepRemaining)) armIdleTimer(now, deepSleepRemaining);
      return;
    }

    const elapsed = now - activeIdle.startedAt;
    const enterMs = idleEnterDuration(activeIdle.kind);
    if (elapsed < enterMs) scheduleMotion();
    const wait = elapsed < enterMs
      ? enterMs - elapsed
      : activeIdle.kind === 'fishing'
        ? fishingFrameMs - (elapsed - fishingCycleStartMs + fishingEntryOffsetMs) % fishingFrameMs
        : deskIdleFrameMs;
    armIdleTimer(now, Math.min(wait, deepSleepRemaining));
  }

  function render(): void {
    const holiday = currentHoliday();
    setHolidayHat(holiday ? holidayHats[holiday] : null);
    renderScene();
    if (exitStartedAt === null && entranceStartedAt === null) {
      // 场景各分支可能留下透明度或变换，挂牌和气泡总是按满不透明度、场景坐标绘制。
      ctx.save();
      ctx.setTransform(canvas.width / scene.width, 0, 0, canvas.height / scene.height, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      const now = performance.now();
      lan.draw(ctx, now, reducedMotion.matches);
      if (statsSignVisible) drawStatsCard(ctx, todayStats().keys);
      const countdown = countdowns[0];
      if (countdown) {
        const swinging = dueSince && !reducedMotion.matches ? now - dueSince.at : Infinity;
        drawCountdownSign(ctx, countdown, Date.now(), statsSignVisible, swinging);
      }
      claude.lowered = (statsSignVisible ? 86 : 0) + (!countdown ? 0 : isDue(countdown, Date.now()) ? 116 : 92);
      claude.draw(ctx, now, reducedMotion.matches, character);
      ctx.restore();
    }
  }

  function renderScene(): void {
    const now = performance.now();
    ctx.setTransform(canvas.width / scene.width, 0, 0, canvas.height / scene.height, 0, 0);
    ctx.clearRect(0, 0, scene.width, scene.height);
    const date = new Date();
    const holiday = currentHoliday();
    if (backdrop) drawSceneBackdrop(ctx, backdrop, date, holiday ? holidayWindowDecor(holiday) : undefined);
    if (holiday) drawHolidayRoom(ctx, holiday, date);
    if (exitStartedAt !== null) {
      const elapsed = Math.min(now - exitStartedAt, exitMs);
      headHitArea = null;
      fishingFrameVisible = false;
      drawExit(ctx, elapsed, character, workstation);
      return;
    }
    if (entranceStartedAt !== null) {
      const elapsed = now - entranceStartedAt;
      if (elapsed < entranceMs) {
        headHitArea = null;
        fishingFrameVisible = false;
        drawEntrance(ctx, elapsed, character, workstation);
        return;
      }
      endEntrance(now);
    }
    if (visit) {
      const elapsed = now - visit.startedAt;
      headHitArea = null;
      fishingFrameVisible = false;
      if (elapsed < visitDuration(visit)) {
        drawVisit(ctx, visit, elapsed, workstation);
        return;
      }
      endVisit(now);
    }
    updateCharacterSwitch(now);
    const claudeFace = claudeFaceAt(now);
    const sweatMotion = sweat && {
      elapsedMs: reducedMotion.matches ? 750 : now - sweat.startedAt,
      opacity: reducedMotion.matches ? 1
        : 1 - Math.min(1, Math.max(0, (now - sweat.lastPressAt - rapidKeyGapMs) / sweatFadeMs)),
    };
    const fishing = fishingMotionAt(now);
    let deskIdle = currentDeskIdleAt(now);
    if (!fishing && !deskIdle && !activeIdle && pendingIdle && !characterSwitch && !document.hidden) {
      const { kind, manual } = pendingIdle;
      pendingIdle = null;
      // 排队期间可能已换了角色，补妆和抠鼻屎要按当前角色重新确认。
      if (isIdleAvailable(kind, character)) {
        startIdle(kind, now, manual);
        deskIdle = currentDeskIdleAt(now);
        scheduleIdleTick(now);
      }
    }
    const amount = isFishingVisible(fishing) ? fishing.amount : 0;
    const facing = gazeKey ? keyPosition(gazeKey, workstation.devicesFacePet).facing : 'left';
    if (characterSwitch) {
      headHitArea = null;
      fishingFrameVisible = false;
      drawCharacterSwitch(ctx, now - characterSwitch.startedAt, character, characterSwitch.to, facing, workstation);
      return;
    }
    if (cheekPinch.amount > 0) {
      fishingFrameVisible = false;
      headHitArea = drawCheekPinchFrame(ctx, workstation, character, cheekPinch, reducedMotion.matches);
      return;
    }
    fishingFrameVisible = amount >= fishingHandoff;
    if (deskIdle?.kind === 'makeup') {
      headHitArea = drawMakeupFrame(ctx, workstation, deskIdle.pose);
      return;
    }
    if (deskIdle?.kind === 'stretch') {
      const { artwork, chairMs } = deskIdle.pose;
      const chair = stretchChairMotion(chairMs);
      headHitArea = artwork
        ? drawStretchFrame(ctx, workstation, character, artwork, chair)
        : drawBearScene(ctx, left.pose, right.pose, workstation, character, facing, headRub, sweatMotion, chair);
      return;
    }
    if (!fishing || amount === 0) {
      headHitArea = drawBearScene(ctx, left.pose, right.pose, workstation, character, facing, headRub, sweatMotion,
        undefined, 1, deskIdle, false, undefined, claudeFace);
      return;
    }

    if (fishingFrameVisible) {
      const entryTime = fishingEntryFrame * fishingFrameMs;
      const elapsed = reducedMotion.matches ? 0
        : entryTime + fishingEntryOffsetMs + Math.max(0, fishing.elapsedMs - fishingCycleStartMs);
      const titleOpacity = smoothStep((amount - 0.82) / 0.18);
      drawSceneChair(ctx, character, { swivel: 1 });
      headHitArea = drawFishingFrame(ctx, character, elapsed, titleOpacity);
      // 唤醒时先把当前拍鱼动作收回交接帧，再沿同一段坐姿动画返回。
      const exitFrom = Math.min(1, fishing.elapsedMs / fishingEnterMs);
      if (idleExit?.kind === 'fishing' && amount < exitFrom && exitFrom > fishingHandoff) {
        ctx.save();
        ctx.globalAlpha = smoothStep((exitFrom - amount) / (exitFrom - fishingHandoff));
        headHitArea = drawFishingFrame(ctx, character, entryTime, 0);
        ctx.restore();
      }
      return;
    }
    headHitArea = drawBearScene(ctx, left.pose, right.pose, workstation, character, facing,
      headRub, sweatMotion, fishingChairMotion(amount));
  }

  function syncCharacter(): Character {
    return characters.querySelector<HTMLInputElement>('input:checked')?.value === '布布' ? '布布' : '一二';
  }

  function updateSceneLabel(): void {
    const label = exitStartedAt !== null ? `${character}正在蹬桌下班`
      : entranceStartedAt !== null ? `${character}正在从键盘后粗现`
      : characterSwitch ? `${character}正在交接给${characterSwitch.to}`
      : visit ? visitLabel(visit)
      : cheekPinchGesture ? `${character}正在被捏脸`
      : activeIdle === null ? `${character}坐在键盘和鼠标前` : `${character}${idleDescriptions[activeIdle.kind]}`;
    canvas.setAttribute('aria-label', label);
  }

  // 出场动画只在这里结束：播完、切换角色、窗口隐藏或开启「减少动态效果」时。
  function endEntrance(now = performance.now()): void {
    if (entranceStartedAt === null) return;
    entranceStartedAt = null;
    lastActivityAt = now;
    updateSceneLabel();
  }

  function updateCharacterSwitch(now: number): void {
    if (!characterSwitch && selectedCharacter === character) return;

    const animateSwitch = !reducedMotion.matches && switchSpritesReady();
    if (!animateSwitch) {
      characterSwitch = null;
      idleExit = null;
      character = selectedCharacter;
      updateSceneLabel();
      status.textContent = `已选择${character}`;
      return;
    }

    if (characterSwitch && now - characterSwitch.startedAt >= characterSwitchMs) {
      character = characterSwitch.to;
      characterSwitch = null;
      updateSceneLabel();
      status.textContent = `已选择${character}`;
    }
    // 快速切回时先完成当前交接，再按最后一次选择继续。
    if (!characterSwitch && selectedCharacter !== character && !currentDeskIdleAt(now)
      && !isFishingVisible(fishingMotionAt(now))) {
      characterSwitch = { to: selectedCharacter, startedAt: now };
      updateSceneLabel();
      status.textContent = `正在切换到${selectedCharacter}`;
    }
  }

  function updateIdleScene(): void {
    window.clearTimeout(idleTimer);
    idleTimer = undefined;
    idleTimerAt = Infinity;
    if (document.hidden || entranceStartedAt !== null || exitStartedAt !== null || visit) return;

    const now = performance.now();
    if (activeIdle === null) {
      if (pendingIdle || idleExit) {
        scheduleMotion();
        return;
      }
      // Claude 干活时桌宠也在「上班」，不自己开始待机动作（菜单手动触发的照常）。
      if (claudeWorking()) {
        lastActivityAt = now;
        scheduleIdleTick(now);
        return;
      }
      // 移动鼠标时只记录时间，等到原来的定时器到期再按最新活动时间计算下一步。
      if (now >= lastActivityAt + idleDelayMs) {
        startIdle(pickLongIdle(now), now);
      } else if (now >= nextShortIdleAt()) {
        shortIdleAttemptedForAt = lastActivityAt;
        shortIdleDelayMs = randomShortIdleDelay();
        if (Math.random() < shortIdleTriggerChance) {
          startIdle(pickShortIdle(character), now);
        } else {
          scheduleIdleTick(now);
          return;
        }
      } else {
        scheduleIdleTick(now);
        return;
      }
    }
    render();
    scheduleIdleTick(now);
  }

  function isManualIdle(): boolean {
    return activeIdle?.manual === true || pendingIdle?.manual === true;
  }

  // deliberate：按下按键或左键点按桌宠。手动触发的待机只会被这类操作打断。
  function recordActivity(deliberate = false): void {
    if (!inputEnabled) return;
    lastUserActivityAt = performance.now();
    if (!document.hidden && lan.markSeen(lastUserActivityAt)) tidyLanNotes();
    if (deliberate && visit) {
      cutVisit(visit, performance.now() - visit.startedAt);
      scheduleMotion();
    }
    if (!deliberate && isManualIdle()) {
      lastActivityAt = performance.now();
      return;
    }
    wakeFromIdle();
  }

  function endVisit(now: number): void {
    if (!visit) return;
    const text = visitLabel(visit);
    if (visitNote) lan.pin(visitNote);
    visitNote = null;
    visit = null;
    lastShortIdleEndedAt = now;
    if (status.textContent === text) status.textContent = '';
    updateSceneLabel();
    scheduleIdleTick(now);
  }

  /** 开始演 TA 的捣乱；现在演不了时返回 false。 */
  function startVisit(guest: Character, prank: Prank, note?: LanNote): boolean {
    if (visit || exitStartedAt !== null || characterSwitch || selectedCharacter !== character || reducedMotion.matches) return false;
    const now = performance.now();
    endEntrance(now);
    stopHeadRub();
    stopCheekPinch(true);
    finishKeyTap(false);
    resetPointer();
    canvas.classList.remove('head-rub-hover');
    pendingIdle = null;
    activeIdle = null;
    idleExit = null;
    lastActivityAt = now;
    visit = { host: character, guest, prank, startedAt: now, text: note?.text };
    visitNote = note ?? null;
    projectionLayer.replaceChildren();
    updateSceneLabel();
    status.textContent = visitLabel(visit);
    scheduleMotion();
    return true;
  }

  /** 配对的另一台电脑发来的动作。 */
  function receiveLan(incoming: LanIncoming): void {
    if (exitStartedAt !== null) return;
    const now = performance.now();
    if (incoming.kind === 'note') incoming = { ...incoming, text: noteFace(incoming.text) };
    if (incoming.kind === 'rub') {
      lan.peerRubbed(incoming.from, now);
      if (headRubGesture) lan.tryCuddle(character, now);
    } else if (document.hidden || reducedMotion.matches || lanQueue.length >= lanQueueMax) {
      // 演不了就直接给结果；写了字的便利贴一定要留下。
      if (incoming.kind === 'note') {
        lan.pin(incoming);
        status.textContent = `${incoming.from}贴来便利贴：${incoming.text}`;
      } else if (reducedMotion.matches) lan.say(prankText(incoming.prank), now);
    } else {
      lanQueue.push(incoming);
      playLanQueue();
    }
    redrawLan();
  }

  // 正在换角色或已经有人在捣乱时，等一会儿再演下一个。
  function playLanQueue(): void {
    window.clearTimeout(lanQueueTimer);
    lanQueueTimer = undefined;
    const next = lanQueue[0];
    if (!next || exitStartedAt !== null) return;
    if (document.hidden || reducedMotion.matches) {
      for (const waiting of lanQueue.splice(0)) if (waiting.kind === 'note') lan.pin(waiting);
      redrawLan();
      return;
    }
    const started = next.kind === 'note' ? startVisit(next.from, 'note', next) : startVisit(next.from, next.prank);
    if (started) lanQueue.shift();
    if (lanQueue.length > 0) lanQueueTimer = window.setTimeout(playLanQueue, 400);
  }

  function showLanSent(sent: LanSent): void {
    const text = sentText(sent);
    lan.say(text, performance.now());
    status.textContent = text;
    redrawLan();
  }

  function redrawLan(): void {
    if (!reducedMotion.matches) {
      scheduleMotion();
      return;
    }
    // 减少动态效果时不跑逐帧动画，到期时重绘一次收掉。
    render();
    window.clearTimeout(lanRedrawTimer);
    lanRedrawTimer = window.setTimeout(render, 4_000);
  }

  // 便利贴看过一会儿就自己飘落；没到时间就等到那一刻再看。
  function tidyLanNotes(): void {
    window.clearTimeout(lanNoteTimer);
    lanNoteTimer = undefined;
    const now = performance.now();
    const remaining = lan.noteRemaining(now);
    if (remaining === null) return;
    if (remaining > 0) {
      lanNoteTimer = window.setTimeout(tidyLanNotes, remaining);
      return;
    }
    keepNote(lan.dropNote(now));
    redrawLan();
  }

  // 便利贴本来就在小本本里，揭下来只是记成看过。
  function keepNote(note: LanNote | undefined): void {
    if (!note?.id) return;
    void tauri?.core.invoke('read_memos', { ids: [note.id] }).catch((error: unknown) => console.error('标记便利贴失败', error));
  }

  function removeNote(id: string): void {
    lan.unpin(id);
    if (visitNote?.id === id) visitNote = null;
    const waiting = lanQueue.filter((incoming) => incoming.kind !== 'note' || incoming.id !== id);
    lanQueue.splice(0, lanQueue.length, ...waiting);
    redrawLan();
  }

  function sendLanRub(): void {
    lanRubTimer = window.setTimeout(sendLanRub, lanRubEveryMs);
    void tauri?.core.invoke('send_lan_rub').catch((error: unknown) => console.error('发送爱心失败', error));
    if (lan.tryCuddle(character, performance.now())) redrawLan();
  }

  function playIdle(kind: IdleKind): void {
    if (exitStartedAt !== null || characterSwitch || visit || !isIdleAvailable(kind, character)) return;
    const now = performance.now();
    endEntrance(now);
    stopHeadRub();
    stopCheekPinch(true);
    finishKeyTap(false);
    resetPointer();
    canvas.classList.remove('head-rub-hover');
    if (activeIdle?.kind === kind) {
      activeIdle.manual = true;
      lastActivityAt = now;
      return;
    }
    const next = { kind, manual: true };
    if (activeIdle) beginIdleExit(now, next);
    else if (idleExit || document.hidden) pendingIdle = next;
    else startIdle(kind, now, true);
    scheduleIdleTick(now);
    scheduleMotion();
  }

  function wakeFromIdle(): void {
    const now = performance.now();
    lastActivityAt = now;
    pendingIdle = null;
    if (activeIdle !== null) {
      beginIdleExit(now);
      scheduleIdleTick(now);
      scheduleMotion();
      return;
    }
    if (!idleExit && idleTimer !== undefined && idleTimerAt > now + nextIdleWaitMs(now)) {
      scheduleIdleTick(now);
    }
  }

  function selectCharacter(next: Character): void {
    if (selectedCharacter === next) return;
    endEntrance();
    if (visit) cutVisit(visit, performance.now() - visit.startedAt);
    wakeFromIdle();
    if (stopHeadRub()) scheduleMotion();
    if (stopCheekPinch(true)) scheduleMotion();
    finishKeyTap(false);
    canvas.classList.remove('head-rub-hover');
    selectedCharacter = next;
    projectionLayer.replaceChildren();
    render();
    if (characterSwitch) scheduleMotion();
  }

  function resizeCanvas(): void {
    const box = canvas.getBoundingClientRect();
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(box.width * scale));
    const height = Math.max(1, Math.round(box.height * scale));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    render();
  }

  function keyForMousePaw(mouseActive: boolean): KeyMotion | null {
    let target: KeyMotion | null = null;
    // 右爪在画面左侧。交给鼠标后，按键剩余的回弹不再抢回这只爪。
    for (const motion of motions.values()) {
      if (keyPosition(motion.key, workstation.devicesFacePet).hand !== 'left') continue;
      const finishingRelease = !mouseActive && left.target === motion.key;
      if (motion.holds > 0 || motion.completingTap || motion.progress > keyReleaseForMouse || finishingRelease) {
        target = motion;
      }
    }
    return target;
  }

  function updateScene(seconds: number, immediate = false): boolean {
    const { devicesFacePet } = workstation;
    const mouseActive = mouseIdleTimer !== undefined;
    let leftTarget = keyTarget(keyForMousePaw(mouseActive), devicesFacePet);
    let rightTarget: KeyMotion | null = null;
    let activeKey: KeyPlacement | undefined;
    depths.clear();
    for (const [key, motion] of motions) {
      // 顺序按最近一次按下更新。每只爪优先照顾自己这侧最后按的键。
      if (keyPosition(key, devicesFacePet).hand === 'right') rightTarget = motion;
      if (!motion.ambient && (motion.holds > 0 || motion.completingTap)) activeKey = key;
      const depth = pressDepthAt(motion.progress);
      if (depth > 0) depths.set(key, depth);
    }
    // 松键回弹时保持原朝向，避免在连续敲键之间闪回左侧。
    if (activeKey || motions.size === 0) gazeKey = activeKey;

    let mouseMoving = false;
    if (!leftTarget && (mouseActive || left.target === 'mouse')) {
      const goal = mouseActive ? 1 : 0;
      const swing = approach(left.pose?.swing ?? 0, goal, immediate ? 1 : 1 - Math.exp(-18 * seconds), 0.004);
      mouseMoving = swing !== goal;
      if (swing > 0) {
        leftTarget = { id: 'mouse', pose: { aim: mouseGripPoint(mouse), swing, pressDepth: 0, mouseGrip: 1 } };
      }
    }
    const leftMoving = updateHand(left, leftTarget, seconds);
    const rightMoving = updateHand(right, keyTarget(rightTarget, devicesFacePet), seconds);
    const rubX = headRubGesture?.offset.x ?? 0;
    const rubY = headRubGesture?.offset.y ?? 0;
    const rubAmount = headRubGesture ? 1 : 0;
    const rubBlend = immediate ? 1 : 1 - Math.exp(-(headRubGesture ? 24 : 16) * seconds);
    headRub.x = approach(headRub.x, rubX, rubBlend, 0.1);
    headRub.y = approach(headRub.y, rubY, rubBlend, 0.1);
    headRub.amount = approach(headRub.amount, rubAmount, rubBlend, 0.006);
    const headMoving = headRub.x !== rubX || headRub.y !== rubY || headRub.amount !== rubAmount;
    const pinchX = cheekPinchGesture?.offset.x ?? 0;
    const pinchY = cheekPinchGesture?.offset.y ?? 0;
    const pinchAmount = cheekPinchGesture ? 1 : 0;
    if (cheekPinchGesture) cheekPinch.returning = false;
    const pinchDragBlend = immediate ? 1 : 1 - Math.exp(-(cheekPinchGesture ? 24 : 20) * seconds);
    cheekPinch.x = approach(cheekPinch.x, pinchX, pinchDragBlend, 0.1);
    cheekPinch.y = approach(cheekPinch.y, pinchY, pinchDragBlend, 0.1);
    // 松手时先让脸颊顺着回弹落回第 0 帧，再平滑收回待机姿态。
    const settledToRest = cheekPinchGesture !== null || Math.hypot(cheekPinch.x, cheekPinch.y) < 10;
    const pinchAmountBlend = immediate ? 1 : 1 - Math.exp(-(cheekPinchGesture ? 14 : 13) * seconds);
    if (settledToRest) cheekPinch.amount = approach(cheekPinch.amount, pinchAmount, pinchAmountBlend, 0.005);
    if (cheekPinch.amount === 0) cheekPinch.returning = false;
    const pinchMoving = cheekPinch.x !== pinchX || cheekPinch.y !== pinchY || cheekPinch.amount !== pinchAmount;
    render();
    return leftMoving || rightMoving || mouseMoving || headMoving || pinchMoving;
  }

  function isIdleEntering(time: number): boolean {
    return !document.hidden && activeIdle !== null && time - activeIdle.startedAt < idleEnterDuration(activeIdle.kind);
  }

  function animate(time: number): void {
    frameId = null;
    const seconds = previousTime === 0 ? 1 / 60 : Math.min((time - previousTime) / 1_000, 0.05);
    previousTime = time;
    let keysMoving = false;

    for (const [key, motion] of motions) {
      const held = motion.holds > 0 ? 1 : 0;
      // 即使在首帧前松手，短敲也会先碰一次键帽，再开始回弹。
      const target = motion.completingTap ? 1 : held;
      const speed = target > motion.progress ? 19 : 17;
      motion.progress += (target - motion.progress) * (1 - Math.exp(-speed * seconds));
      if (motion.completingTap && motion.progress >= minTapProgress) motion.completingTap = false;
      if (!motion.completingTap && Math.abs(held - motion.progress) < 0.005) motion.progress = held;
      if (motion.progress === 0 && !motion.completingTap && !held) motions.delete(key);
      keysMoving ||= motion.completingTap || motion.progress !== held;
    }

    const handsMoving = updateScene(seconds);
    if (keysMoving || handsMoving || sweat || idleExit || isIdleEntering(time) || pendingIdle || characterSwitch || visit || (!document.hidden && (lan.animating(time) || (dueSince !== null && time - dueSince.at < signSwingMs))) || entranceStartedAt !== null || (exitStartedAt !== null && performance.now() - exitStartedAt < exitMs)) {
      frameId = requestAnimationFrame(animate);
    }
    else {
      previousTime = 0;
      if (claudeAnimating(time)) {
        // 只剩气泡和表情在动时降到约 30 帧，Claude 干活动辄几十分钟，省点电。
        window.clearTimeout(claudeFrameTimer);
        claudeFrameTimer = window.setTimeout(scheduleMotion, claudeFrameMs - 8);
        if (idleTimer !== undefined) return;
      }
      if (!activeIdle && !idleExit && !pendingIdle) scheduleIdleTick(performance.now());
    }
  }

  function finishMotion(): void {
    if (frameId !== null) cancelAnimationFrame(frameId);
    frameId = null;
    previousTime = 0;
    if (reducedMotion.matches) endEntrance();
    for (const [key, motion] of motions) {
      motion.completingTap = false;
      motion.progress = motion.holds > 0 ? 1 : 0;
      if (motion.progress === 0) motions.delete(key);
    }
    updateScene(changeKeySeconds, true);
    if (!reducedMotion.matches && (sweat || idleExit || pendingIdle || isIdleEntering(performance.now()) || characterSwitch || visit || entranceStartedAt !== null || exitStartedAt !== null)) scheduleMotion();
  }

  function scheduleMotion(): void {
    if (reducedMotion.matches) finishMotion();
    else if (frameId === null) frameId = requestAnimationFrame(animate);
  }

  function updateInput(motion: KeyMotion): void {
    status.textContent = `${character}${motion.holds > 0 ? '按下' : '松开'} ${motion.key.label} 键`;
    scheduleMotion();
  }

  function clearSweat(): void {
    window.clearTimeout(sweatIdleTimer);
    sweatIdleTimer = undefined;
    sweat = null;
  }

  function recordKeyPress(): void {
    const now = performance.now();
    if (now - lastKeyPressAt > rapidKeyGapMs) typingStartedAt = now;
    lastKeyPressAt = now;
    if (now - typingStartedAt <= sweatDelayMs) return;

    sweat = { startedAt: sweat?.startedAt ?? now, lastPressAt: now };
    window.clearTimeout(sweatIdleTimer);
    sweatIdleTimer = window.setTimeout(() => {
      clearSweat();
      scheduleMotion();
    }, rapidKeyGapMs + sweatFadeMs);
  }

  function isClaudeSource(source: string): boolean {
    return source.startsWith('claude:');
  }

  function hold(source: string, key: KeyPlacement, fromKeyboard = false, ambient = false): void {
    if (inputs.has(source)) return;
    const quiet = isClaudeSource(source);
    if (!quiet) lastUserKeyAt = performance.now();
    if (fromKeyboard) recordKeyPress();
    const motion = motions.get(key) ?? { key, holds: 0, progress: 0, completingTap: false };
    inputs.set(source, motion);
    if (!ambient) motion.ambient = false;
    if (motion.holds++ > 0) {
      if (fromKeyboard) scheduleMotion();
      return;
    }
    motion.completingTap = true;
    motion.ambient = ambient;
    motions.delete(key);
    motions.set(key, motion);
    // Claude 代敲的键不投影、不播报，也不计入今日统计。
    if (quiet) {
      scheduleMotion();
      return;
    }
    if (projectionEnabled && !fishingFrameVisible && !characterSwitch && entranceStartedAt === null) {
      showKeyProjection(projectionLayer, key, character, workstation.devicesFacePet);
    }
    updateInput(motion);
  }

  function release(source: string): void {
    const motion = inputs.get(source);
    if (!motion) return;
    inputs.delete(source);
    if (--motion.holds > 0) return;
    if (isClaudeSource(source)) scheduleMotion();
    else updateInput(motion);
  }

  /** 正在干活或等你确认；气泡收起后的安静等待不算，桌宠可以照常发呆。 */
  function claudeWorking(): boolean {
    return claude.status.state === 'busy' || claude.status.state === 'attention';
  }

  function claudeFaceAt(now: number): WorkFace | null {
    claude.sync(now);
    return claudeActor.update(claude.mood(now), now, reducedMotion.matches, now - lastUserKeyAt < claudeUserQuietMs);
  }

  function claudeAnimating(now: number): boolean {
    return !document.hidden && !reducedMotion.matches && (claude.animating(now) || !claudeActor.settled());
  }

  function redrawClaude(): void {
    if (reducedMotion.matches) render();
    else scheduleMotion();
  }

  function claudeHandsFree(now: number): boolean {
    if (claude.mode(now) !== 'busy' || document.hidden || reducedMotion.matches) return false;
    if (activeIdle || idleExit || pendingIdle || characterSwitch || visit || entranceStartedAt !== null || exitStartedAt !== null) return false;
    if (headRubGesture || cheekPinchGesture || cheekPinch.amount > 0 || pendingKeyTap || mouseIdleTimer !== undefined) return false;
    if (now - lastUserKeyAt < claudeUserQuietMs) return false;
    for (const source of inputs.keys()) if (!isClaudeSource(source)) return false;
    return true;
  }

  function keepClaudeSweat(now: number, untilMs: number): void {
    sweat = { startedAt: sweat?.startedAt ?? now, lastPressAt: now + untilMs };
    window.clearTimeout(sweatIdleTimer);
    sweatIdleTimer = window.setTimeout(() => {
      clearSweat();
      scheduleMotion();
    }, untilMs + rapidKeyGapMs + sweatFadeMs);
  }

  function claudeTypeTick(): void {
    claudeTypingTimer = undefined;
    if (claude.status.state !== 'busy') return;
    const now = performance.now();
    let wait = 200;
    if (claudeHandsFree(now)) {
      if (now >= claudeBreakAt && now - lastUserActivityAt >= claudeBreakQuietMs) {
        // 干了好一会儿，趁你不在歇口气；动作演完接着干。
        claudeBreakAt = now + claudeBreakEveryMs * (0.8 + Math.random() * 0.6);
        startIdle(claudeBreaks[Math.floor(Math.random() * claudeBreaks.length)], now);
        scheduleIdleTick(now);
        scheduleMotion();
      } else {
        const tap = claudeRhythm.next(claude.activity);
        const key = tap.code === undefined ? undefined : keyForCode(tap.code);
        wait = tap.waitMs;
        if (key) {
          const source = `claude:${claudeTapSeq++}`;
          hold(source, key, false, !tap.glance);
          window.setTimeout(() => release(source), tap.holdMs);
          const typing = claude.activity === 'editing' || claude.activity === 'team';
          if (typing && claudeBusySince !== null && now - claudeBusySince > claudeSweatAfterMs) keepClaudeSweat(now, wait);
        }
      }
    }
    claudeTypingTimer = window.setTimeout(claudeTypeTick, wait);
  }

  function updateClaudeTyping(): void {
    if (claude.status.state === 'busy') {
      claudeTypingTimer ??= window.setTimeout(claudeTypeTick, 200);
    } else {
      window.clearTimeout(claudeTypingTimer);
      claudeTypingTimer = undefined;
    }
  }

  function applyClaudeStatus(next: ClaudeStatus): void {
    const now = performance.now();
    const wasWorking = claudeWorking();
    const wasAsking = claude.status.state === 'attention';
    claude.setStatus(next, now);
    const asking = next.state === 'attention';
    if (claudeWorking() && (!wasWorking || (asking && !wasAsking))) {
      // 随机待机让位；手动选的待机照常演完，气泡叠在上面。
      if (activeIdle && !activeIdle.manual) wakeFromIdle();
      else if (pendingIdle && !pendingIdle.manual) pendingIdle = null;
    }
    if (next.state === 'idle') {
      claudeBusySince = null;
      claudeBreakAt = Infinity;
    } else if (claudeBusySince === null) {
      claudeBusySince = now;
      claudeBreakAt = now + claudeBreakEveryMs;
    }
    if (asking && !wasAsking) status.textContent = `Claude 在等你${next.cwdName ? `（${next.cwdName}）` : ''}`;
    updateClaudeTyping();
    redrawClaude();
  }

  function notifyClaudeDone(done: ClaudeDone): void {
    const now = performance.now();
    claude.notifyDone(done, now);
    const project = done.cwdName ? `（${done.cwdName}）` : '';
    status.textContent = done.ok ? `Claude 完成了任务${project}` : `Claude 的任务出错了${project}`;
    window.clearTimeout(claudeDoneTimer);
    // 减少动态效果时不跑逐帧动画，靠定时器在到期时重绘一次。
    claudeDoneTimer = window.setTimeout(redrawClaude, (claude.doneEndsIn(now) ?? 0) + 30);
    redrawClaude();
  }

  function updateBackdrop(): void {
    const next = sceneChoice === 'off' ? null
      : sceneChoice !== 'auto' ? sceneChoice
      : detectedScene.known ? detectedScene.scene
      : sceneFromTimeZone();
    window.clearTimeout(dayPartTimer);
    dayPartTimer = undefined;
    if (next) {
      // 天色按本地时间变化；没有动画时也要在换天色时重画一次。
      dayPartTimer = window.setTimeout(updateBackdrop, msUntilDayPartChange(new Date()) + 1_000);
    }
    backdrop = next;
    render();
  }

  function setCountdowns(next: Countdown[]): void {
    countdowns = next;
    refreshCountdown();
  }

  // 字变了才重画：一小时内每秒一次，再远就每分钟、每天一次。
  function refreshCountdown(): void {
    window.clearTimeout(countdownTimer);
    countdownTimer = undefined;
    const countdown = countdowns[0];
    const now = Date.now();
    if (!countdown || !isDue(countdown, now)) {
      dueSince = null;
      if (countdown && !document.hidden) {
        countdownTimer = window.setTimeout(refreshCountdown, untilNextText(countdown, now) + 5);
      }
    } else if (dueSince?.id !== countdown.id) {
      dueSince = { id: countdown.id, at: performance.now() };
      status.textContent = `时间到：${countdown.label}`;
      if (!reducedMotion.matches) scheduleMotion();
    }
    render();
  }

  // 到点了点一下就收掉；还没到就打开倒计时的窗口。
  function clickCountdown(countdown: Countdown): void {
    const due = isDue(countdown, Date.now());
    if (!tauri) {
      if (due) setCountdowns(countdowns.filter(({ id }) => id !== countdown.id));
      return;
    }
    const done = due ? tauri.core.invoke('remove_countdown', { id: countdown.id }) : tauri.core.invoke('open_countdowns');
    void done.catch((error: unknown) => console.error('倒计时操作失败', error));
  }

  function setStatsSign(visible: boolean): void {
    statsSignVisible = visible;
    try {
      if (visible) localStorage.setItem(statsSignKey, 'on');
      else localStorage.removeItem(statsSignKey);
    } catch {
      // 存不下只影响下次启动。
    }
    render();
  }

  function currentHoliday(): Holiday | null {
    if (holidayOverride === 'none') return null;
    return holidayOverride ?? holidayAt(new Date());
  }

  function preserveBrowserShortcut(event: KeyboardEvent): boolean {
    return event.code === 'Tab' || event.code === 'Escape' || event.metaKey || event.ctrlKey || event.altKey;
  }

  // WebKit 在 macOS 上只在锁定大写时发 keydown、解除时发 keyup，不对应按键的按下和松开。
  // 两者都当作一次轻敲，否则爪子会停在 Caps 键上，直到再次切换或失焦。
  function isCapsLockToggle(event: KeyboardEvent): boolean {
    return event.code === 'CapsLock' && navigator.platform.startsWith('Mac');
  }

  function handleKeyDown(event: KeyboardEvent): void {
    if (!inputEnabled || exitStartedAt !== null) return;
    recordActivity(true);
    if (event.target instanceof Element && header.contains(event.target)
      && (event.code === 'Space' || event.code === 'Enter' || event.code.startsWith('Arrow'))) return;
    const key = keyForCode(event.code);
    if (!key) return;
    if (!preserveBrowserShortcut(event)) event.preventDefault();
    if (event.repeat) return;
    const source = `key:${event.code}`;
    recordKey();
    hold(source, key, true);
    if (isCapsLockToggle(event)) release(source);
  }

  window.addEventListener('keydown', handleKeyDown);

  window.addEventListener('keyup', (event) => {
    if (isCapsLockToggle(event)) {
      handleKeyDown(event);
      return;
    }
    if (!inputEnabled || exitStartedAt !== null) return;
    recordActivity();
    const source = `key:${event.code}`;
    if (!inputs.has(source)) return;
    if (!preserveBrowserShortcut(event)) event.preventDefault();
    release(source);
  });

  function resetPointer(): void {
    pointer = null;
    window.clearTimeout(mouseIdleTimer);
    mouseIdleTimer = undefined;
  }

  function moveMouse(deltaX: number, deltaY: number): void {
    // 手动待机时不让爪子去够鼠标，否则会边表演边握鼠标。
    if (headRubGesture || cheekPinchGesture || isManualIdle()) return;
    if (!keyForMousePaw(true)) {
      // 换算桌面上的相对位移，在键盘左侧给鼠标留一小块活动范围。
      const dx = deltaX * scene.width / Math.max(1, canvas.clientWidth) * 0.18;
      const dy = deltaY * scene.height / Math.max(1, canvas.clientHeight) * 0.18;
      mouse.x = Math.max(mouseHome.x - 10, Math.min(mouseHome.x + 10, mouse.x + dx));
      mouse.y = Math.max(mouseHome.y - 12, Math.min(mouseHome.y + 12, mouse.y + dy));
    }
    window.clearTimeout(mouseIdleTimer);
    mouseIdleTimer = window.setTimeout(() => {
      mouseIdleTimer = undefined;
      scheduleMotion();
    }, mouseIdleDelayMs);
    scheduleMotion();
  }

  window.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || !inputEnabled) return;
    recordActivity();
    if (cheekPinchGesture?.pointerId === event.pointerId) {
      if ((event.buttons & 1) === 0) {
        if (stopCheekPinch()) scheduleMotion();
        return;
      }
      if (!canvas.hasPointerCapture(event.pointerId)) canvas.setPointerCapture(event.pointerId);
      const point = scenePoint(event);
      const dx = point.x - cheekPinchGesture.start.x;
      const dy = point.y - cheekPinchGesture.start.y;
      const scale = Math.max(1, Math.hypot(dx, dy) / headRubRadius);
      cheekPinchGesture.offset = { x: dx / scale, y: dy / scale };
      scheduleMotion();
      return;
    }
    if (headRubGesture?.pointerId === event.pointerId) {
      if ((event.buttons & 1) === 0) {
        if (stopHeadRub()) scheduleMotion();
        return;
      }
      if (!canvas.hasPointerCapture(event.pointerId)) canvas.setPointerCapture(event.pointerId);
      const point = scenePoint(event);
      const dx = point.x - headRubGesture.start.x;
      const dy = point.y - headRubGesture.start.y;
      // 保留鼠标移动方向，限制拖出头部后颈部的摆幅。
      const scale = Math.max(1, Math.hypot(dx, dy) / headRubRadius);
      headRubGesture.offset = { x: dx / scale, y: dy / scale };
      scheduleMotion();
      return;
    }
    if (pendingKeyTap?.pointerId === event.pointerId) {
      if ((event.buttons & 1) === 0) {
        finishKeyTap(false);
      } else if (movedPastTap(event, pendingKeyTap.start)) {
        finishKeyTap(false);
        void petWindow?.startDragging();
      }
      return;
    }
    if (!petWindow && event.target === canvas) {
      const hovered = scenePoint(event);
      canvas.classList.toggle('head-rub-hover', isOnHead(hovered) || isOnCheek(hovered));
    }
    if (nativeMouse) return;
    const next = { x: event.clientX, y: event.clientY };
    if (pointer && next.x === pointer.x && next.y === pointer.y) return;
    moveMouse(pointer ? next.x - pointer.x : 0, pointer ? next.y - pointer.y : 0);
    pointer = next;
  });

  document.documentElement.addEventListener('pointerleave', (event) => {
    if (event.pointerType !== 'mouse') return;
    recordActivity();
    if (nativeMouse || !pointer) return;
    resetPointer();
    scheduleMotion();
  });

  function scenePoint(event: PointerEvent): MousePosition {
    const box = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - box.left) * scene.width / box.width,
      y: (event.clientY - box.top) * scene.height / box.height,
    };
  }

  function hitTestHead(path: Path2D | undefined, point: MousePosition): boolean {
    if (!headHitArea || !path) return false;
    ctx.save();
    ctx.setTransform(headHitArea.transform);
    const hit = ctx.isPointInPath(path, point.x * canvas.width / scene.width, point.y * canvas.height / scene.height);
    ctx.restore();
    return hit;
  }

  function isOnHead(point: MousePosition): boolean {
    return hitTestHead(headHitArea?.path, point);
  }

  function isOnCheek(point: MousePosition): boolean {
    return hitTestHead(headHitArea?.cheek, point);
  }

  function stopHeadRub(): boolean {
    if (!headRubGesture) return false;
    const { pointerId } = headRubGesture;
    headRubGesture = null;
    window.clearTimeout(lanRubTimer);
    lanRubTimer = undefined;
    if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
    canvas.classList.remove('head-rubbing');
    status.textContent = '';
    return true;
  }

  function stopCheekPinch(immediate = false): boolean {
    const hadGesture = cheekPinchGesture !== null;
    if (cheekPinchGesture) {
      const { pointerId } = cheekPinchGesture;
      cheekPinchGesture = null;
      if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
      canvas.classList.remove('head-rubbing');
      if (status.textContent === `正在捏${character}的脸`) status.textContent = '';
    }
    if (immediate) {
      const wasActive = cheekPinch.amount > 0;
      cheekPinch.x = 0;
      cheekPinch.y = 0;
      cheekPinch.amount = 0;
      cheekPinch.returning = false;
      if (wasActive || hadGesture) updateSceneLabel();
      return wasActive || hadGesture;
    }
    if (hadGesture) {
      cheekPinch.returning = true;
      updateSceneLabel();
    }
    return hadGesture;
  }

  function movedPastTap(event: MouseEvent, start: MousePosition): boolean {
    return Math.hypot(event.clientX - start.x, event.clientY - start.y) >= windowDragThreshold;
  }

  function finishKeyTap(tapped: boolean): void {
    if (!pendingKeyTap) return;
    const { pointerId, key } = pendingKeyTap;
    pendingKeyTap = null;
    if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
    if (tapped) {
      const source = `pointer:${pointerId}`;
      hold(source, key);
      release(source);
    }
  }

  if (!petWindow) canvas.addEventListener('pointerleave', () => canvas.classList.remove('head-rub-hover'));

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || (event.ctrlKey && navigator.platform.startsWith('Mac')) || exitStartedAt !== null) return;
    const pressed = scenePoint(event);
    const peeled = !visit && entranceStartedAt === null ? lan.peel(pressed.x, pressed.y) : undefined;
    if (peeled) {
      keepNote(peeled);
      lan.say('收进小本本啦', performance.now());
      render();
      redrawLan();
      return;
    }
    const countdown = countdowns[0];
    if (countdown && entranceStartedAt === null
      && onCountdownSign(pressed.x, pressed.y, statsSignVisible, isDue(countdown, Date.now()))) {
      clickCountdown(countdown);
      return;
    }
    if (!inputEnabled) {
      if (event.isPrimary) void petWindow?.startDragging();
      return;
    }
    if (isManualIdle()) recordActivity(true);
    const point = scenePoint(event);
    // 点一下桌宠就收起完成气泡；点在气泡上只收起，不拖动也不敲键。
    const onBubble = claude.hitTest(point.x, point.y, performance.now());
    if (claude.dismissDone(performance.now())) {
      redrawClaude();
      if (onBubble) return;
    }
    if (statsSignVisible && onStatsCard(point.x, point.y)) {
      // 点挂牌收起；想再看从菜单「今日统计牌」打开。
      setStatsSign(false);
      return;
    }
    const key = fishingFrameVisible || characterSwitch || entranceStartedAt !== null
      ? undefined : keyAtPoint(point.x, point.y, workstation.devicesFacePet);
    if (!key) {
      if (event.isPrimary && event.pointerType === 'mouse' && !activeIdle && !idleExit && isOnCheek(point)) {
        canvas.setPointerCapture(event.pointerId);
        cheekPinchGesture = { pointerId: event.pointerId, start: point, offset: { x: 0, y: 0 } };
        cheekPinch.returning = false;
        resetPointer();
        canvas.classList.remove('head-rub-hover');
        canvas.classList.add('head-rubbing');
        status.textContent = `正在捏${character}的脸`;
        updateSceneLabel();
        scheduleMotion();
      } else if (event.isPrimary && event.pointerType === 'mouse' && isOnHead(point)) {
        canvas.setPointerCapture(event.pointerId);
        headRubGesture = { pointerId: event.pointerId, start: point, offset: { x: 0, y: 0 } };
        resetPointer();
        canvas.classList.remove('head-rub-hover');
        canvas.classList.add('head-rubbing');
        status.textContent = `正在揉${character}的头`;
        // 只是轻轻点一下不算揉。
        window.clearTimeout(lanRubTimer);
        lanRubTimer = window.setTimeout(sendLanRub, 400);
        scheduleMotion();
      } else if (petWindow && event.isPrimary) void petWindow.startDragging();
      return;
    }
    canvas.setPointerCapture(event.pointerId);
    if (petWindow && event.isPrimary && event.pointerType === 'mouse') {
      pendingKeyTap = { pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY }, key };
    } else {
      hold(`pointer:${event.pointerId}`, key);
    }
  });
  const endPointer = (event: PointerEvent) => {
    if (cheekPinchGesture?.pointerId === event.pointerId && stopCheekPinch()) scheduleMotion();
    if (headRubGesture?.pointerId === event.pointerId && stopHeadRub()) scheduleMotion();
    if (pendingKeyTap?.pointerId === event.pointerId) {
      finishKeyTap(event.type === 'pointerup' && event.button === 0 && !movedPastTap(event, pendingKeyTap.start));
    }
    release(`pointer:${event.pointerId}`);
  };
  window.addEventListener('pointerup', endPointer);
  window.addEventListener('pointercancel', endPointer);
  window.addEventListener('pointerdown', () => recordActivity());
  window.addEventListener('pointerup', () => recordActivity());
  window.addEventListener('wheel', () => recordActivity(), { passive: true });
  canvas.addEventListener('lostpointercapture', (event) => {
    const isGesture = cheekPinchGesture?.pointerId === event.pointerId || headRubGesture?.pointerId === event.pointerId || pendingKeyTap?.pointerId === event.pointerId;
    if (!isGesture || (event.buttons & 1) === 0) endPointer(event);
  });
  window.addEventListener('mouseup', (event) => {
    if (event.button !== 0) return;
    if (stopCheekPinch()) scheduleMotion();
    if (stopHeadRub()) scheduleMotion();
    if (pendingKeyTap) finishKeyTap(!movedPastTap(event, pendingKeyTap.start));
  });

  function resetInput(cancelGestures = true): void {
    // 失焦清空所有输入来源，防止系统把 keyup 送给其他窗口时留下压住的键。
    inputs.clear();
    motions.clear();
    typingStartedAt = -Infinity;
    lastKeyPressAt = -Infinity;
    clearSweat();
    if (cancelGestures) {
      stopCheekPinch();
      stopHeadRub();
      finishKeyTap(false);
    }
    canvas.classList.remove('head-rub-hover');
    resetPointer();
    if (headRubGesture || cheekPinchGesture || cheekPinch.amount > 0) {
      scheduleMotion();
    } else {
      if (activeIdle === null) status.textContent = '';
      finishMotion();
    }
  }

  window.addEventListener('blur', () => resetInput());
  if (petWindow) {
    void petWindow.listen<boolean>('pet-input-enabled', ({ payload }) => {
      if (inputEnabled === payload) return;
      inputEnabled = payload;
      resetInput();
      projectionLayer.replaceChildren();
    });
    void petWindow.listen<PetPreferences>('pet-preferences', ({ payload }) => {
      setSceneOpacity(payload.opacity);
      if (workstation.devicesFacePet !== payload.devicesFacePet) {
        workstation.devicesFacePet = payload.devicesFacePet;
        finishKeyTap(false);
        projectionLayer.replaceChildren();
        if (left.target === 'mouse') left.from = null;
        else updateHand(left, null, 0);
        updateHand(right, null, 0);
        scheduleMotion();
      }
      setProjectionEnabled(payload.keyProjection);
      if (payload.scene && payload.scene !== sceneChoice) {
        sceneChoice = payload.scene;
        updateBackdrop();
      }
      selectCharacter(payload.character);
    });
    void petWindow.listen<PetAction>('pet-input', ({ payload }) => {
      if (payload.kind === 'reset') nativeMouse = false;
      if (!inputEnabled || document.hidden || exitStartedAt !== null) return;
      if (payload.kind !== 'reset') recordActivity('down' in payload && payload.down);
      if (payload.kind === 'mouse') {
        nativeMouse = true;
        moveMouse(payload.dx, payload.dy);
      } else if (payload.kind === 'reset') {
        resetInput();
      } else if (payload.kind === 'key' || payload.kind === 'backgroundKey') {
        const source = `background:${payload.code}`;
        if (!payload.down) {
          // 松开前可能已经把焦点切回桌宠。
          release(source);
        } else if (payload.kind === 'backgroundKey' || !document.hasFocus()) {
          const key = keyForCode(payload.code);
          if (key) {
            if (!inputs.has(source)) recordKey();
            hold(source, key, true);
          }
        }
      }
    });
    void petWindow.listen<IdleKind>('pet-play-idle', ({ payload }) => playIdle(payload));
    void petWindow.listen<{ scene: SceneId | null; known: boolean }>('pet-scene-detected', ({ payload }) => {
      detectedScene = payload;
      updateBackdrop();
    });
    void petWindow.listen<ClaudeStatus>('claude-status', ({ payload }) => applyClaudeStatus(payload));
    void petWindow.listen<ClaudeDone>('claude-done', ({ payload }) => notifyClaudeDone(payload));
    void tauri!.core.invoke<ClaudeStatus>('get_claude_status').then(applyClaudeStatus, (error: unknown) => {
      console.error('读取 Claude 状态失败', error);
    });
    void petWindow.listen<Countdown[]>('countdowns-changed', ({ payload }) => setCountdowns(payload));
    void petWindow.listen<Countdown>('countdown-due', ({ payload }) => {
      if (payload.chime) playChime();
      refreshCountdown();
    });
    void tauri!.core.invoke<Countdown[]>('get_countdowns').then(setCountdowns, (error: unknown) => {
      console.error('读取倒计时失败', error);
    });
    void petWindow.listen('pet-stats', () => setStatsSign(!statsSignVisible));
    void petWindow.listen<LanIncoming>('lan-incoming', ({ payload }) => receiveLan(payload));
    void petWindow.listen<LanSent>('lan-sent', ({ payload }) => showLanSent(payload));
    void petWindow.listen<string>('memo-gone', ({ payload }) => removeNote(payload));
    void petWindow.listen('pet-exit', () => {
      if (exitStartedAt !== null) return;
      endEntrance();
      wakeFromIdle();
      stopCheekPinch(true);
      resetInput();
      projectionLayer.replaceChildren();
      visit = null;
      exitStartedAt = performance.now();
      updateSceneLabel();
      scheduleMotion();
    });
    window.addEventListener('focus', () => resetInput(false));
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      endEntrance();
      stopCheekPinch(true);
      resetInput();
      projectionLayer.replaceChildren();
    } else {
      redrawClaude();
    }
    refreshCountdown();
    updateIdleScene();
  });
  reducedMotion.addEventListener('change', () => {
    projectionLayer.replaceChildren();
    finishMotion();
    if (activeIdle !== null || pendingIdle) updateIdleScene();
  });
  new ResizeObserver(resizeCanvas).observe(canvas);
  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('pagehide', flushStats);
  redrawWhenExitLoads(render);
  updateSceneLabel();
  resizeCanvas();
  updateBackdrop();
  // 番茄钟和单机串门已移除，清掉旧版本留下的记录。
  localStorage.removeItem('yierbubu.focus');
  localStorage.removeItem('yierbubu.visits');
  if (entranceStartedAt !== null) scheduleMotion();
  updateIdleScene();
}
