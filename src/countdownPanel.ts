// 倒计时窗口：定时间、写为了什么、看还剩多久。计时和存盘在桌宠进程里。

import './panel.css';
import './countdown.css';
import { isDue, timeLeft, untilNextText } from './countdown';
import { tauri, type Countdown } from './desktopApi';

function element<T extends Element>(selector: string): T {
  return document.querySelector<T>(selector)!;
}
const list = element<HTMLUListElement>('#countdowns');
const empty = element<HTMLParagraphElement>('#empty');
const form = element<HTMLFormElement>('#countdown-form');
const label = element<HTMLInputElement>('#label');
const after = element<HTMLDivElement>('#after');
const until = element<HTMLDivElement>('#until');
const hours = element<HTMLInputElement>('#hours');
const minutes = element<HTMLInputElement>('#minutes');
const dateInput = element<HTMLInputElement>('#date');
const timeInput = element<HTMLInputElement>('#time');
const chime = element<HTMLInputElement>('#chime');
const add = element<HTMLButtonElement>('#add');
const status = element<HTMLParagraphElement>('#form-status');

let countdowns: Countdown[] = [];
let timer: number | undefined;
let adding = false;

const call: <T>(command: string, args?: Record<string, unknown>) => Promise<T> = tauri
  ? tauri.core.invoke
  : previewBackend();

function show(message: string, error = false): void {
  status.textContent = message;
  status.classList.toggle('error', error);
}

function describe(at: number): string {
  const date = new Date(at);
  const now = new Date();
  const day = date.toDateString() === now.toDateString() ? '今天'
    : `${date.getFullYear() === now.getFullYear() ? '' : `${date.getFullYear()}年`}${date.getMonth() + 1}月${date.getDate()}日`;
  return `${day} ${date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`;
}

function untilMode(): boolean {
  return new FormData(form).get('mode') === 'until';
}

/** 表单里定的时刻；没填对时返回要提示的话。 */
function chosenTime(now: number): number | string {
  if (untilMode()) {
    if (!dateInput.value) return '选个日期。';
    const at = new Date(`${dateInput.value}T${timeInput.value || '00:00'}`).getTime();
    if (!Number.isFinite(at)) return '日期不对。';
    return at > now ? at : '这个时间已经过了。';
  }
  const [h, m] = [hours, minutes].map((input) => input.value === '' && !input.validity.badInput ? 0 : Number(input.value || NaN));
  if (![h, m].every((value) => Number.isInteger(value) && value >= 0 && value <= 999)) return '时长要填 0 到 999 的整数。';
  return h + m > 0 ? now + (h * 60 + m) * 60_000 : '定个时长。';
}

function refreshForm(): void {
  after.hidden = untilMode();
  until.hidden = !untilMode();
  const at = chosenTime(Date.now());
  add.disabled = adding || typeof at === 'string';
  if (typeof at === 'string') show(at);
  else show(`${describe(at)} 到点`);
}

function span(className: string, text: string): HTMLSpanElement {
  const node = document.createElement('span');
  node.className = className;
  node.textContent = text;
  return node;
}

function row(countdown: Countdown): HTMLLIElement {
  const item = document.createElement('li');
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'remove';
  remove.dataset.id = countdown.id;
  item.append(
    span('name', countdown.label), span('left', ''),
    span('at', `${describe(countdown.at)}${countdown.chime ? ' · 响铃' : ''}`), remove,
  );
  return item;
}

function setCountdowns(next: Countdown[]): void {
  countdowns = next;
  const focused = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.id : undefined;
  list.replaceChildren(...countdowns.map(row));
  if (focused) (list.querySelector<HTMLElement>(`[data-id="${CSS.escape(focused)}"]`) ?? label).focus();
  empty.hidden = countdowns.length > 0;
  tick();
}

// 只改剩余时间的字，不重建列表，免得丢焦点。
function tick(): void {
  window.clearTimeout(timer);
  const now = Date.now();
  let next = Infinity;
  countdowns.forEach((countdown, index) => {
    const item = list.children[index];
    const due = isDue(countdown, now);
    item.classList.toggle('due', due);
    item.querySelector('.left')!.textContent = timeLeft(countdown, now)
      .map(([value, unit]) => unit ? `${value} ${unit}` : value).join(' ');
    const remove = item.querySelector<HTMLButtonElement>('.remove')!;
    remove.textContent = due ? '知道了' : '删除';
    remove.setAttribute('aria-label', `${remove.textContent}：${countdown.label}`);
    next = Math.min(next, untilNextText(countdown, now));
  });
  if (!document.hidden && Number.isFinite(next)) timer = window.setTimeout(tick, next + 5);
}

async function load(): Promise<void> {
  try {
    setCountdowns(await call<Countdown[]>('get_countdowns'));
  } catch (error) {
    console.error('读取倒计时失败', error);
    show('打不开倒计时，请重试。', true);
  }
}

async function submit(): Promise<void> {
  refreshForm();
  if (add.disabled) return;
  const at = chosenTime(Date.now());
  if (typeof at === 'string') return;
  adding = true;
  add.disabled = true;
  let failure = '';
  try {
    await call('add_countdown', { label: label.value, at, chime: chime.checked });
    label.value = '';
    await load();
  } catch (error) {
    failure = typeof error === 'string' ? error : '没加上，请重试。';
  }
  adding = false;
  refreshForm();
  show(failure || '开始倒数啦！', failure !== '');
  label.focus();
}

async function remove(id: string): Promise<void> {
  try {
    await call('remove_countdown', { id });
  } catch (error) {
    show(typeof error === 'string' ? error : '没删掉，请重试。', true);
  }
  await load();
}

form.addEventListener('input', refreshForm);
form.addEventListener('keydown', (event) => {
  // 输入法选词时的回车不算提交。
  if (event.key === 'Enter' && (event.isComposing || event.keyCode === 229)) event.preventDefault();
});
form.addEventListener('submit', (event) => {
  event.preventDefault();
  void submit();
});
element('.presets').addEventListener('click', (event) => {
  const preset = event.target instanceof HTMLElement ? event.target.dataset.minutes : undefined;
  if (!preset) return;
  hours.value = String(Math.floor(Number(preset) / 60));
  minutes.value = String(Number(preset) % 60);
  refreshForm();
});
list.addEventListener('click', (event) => {
  const id = event.target instanceof HTMLElement ? event.target.dataset.id : undefined;
  if (id) void remove(id);
});
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !event.isComposing) void call('close_countdowns');
});
document.addEventListener('visibilitychange', tick);
window.addEventListener('focus', refreshForm);
void tauri?.window.getCurrentWindow().listen<Countdown[]>('countdowns-changed', ({ payload }) => setCountdowns(payload));

const tomorrow = new Date();
tomorrow.setDate(tomorrow.getDate() + 1);
dateInput.value = [
  tomorrow.getFullYear(), String(tomorrow.getMonth() + 1).padStart(2, '0'), String(tomorrow.getDate()).padStart(2, '0'),
].join('-');
refreshForm();
void load();
label.focus();

/** 浏览器预览没有桌宠进程，用几个假的倒计时；关掉页面就没了。 */
function previewBackend(): <T>(command: string, args?: Record<string, unknown>) => Promise<T> {
  const sample = (text: string, seconds: number): Countdown => ({
    id: crypto.randomUUID(), label: text, at: Date.now() + seconds * 1_000, chime: true,
  });
  let preview = [sample('泡茶', -5), sample('煮面', 200), sample('下班去接 TA', 12_000), sample('在一起三周年', 2_900_000)];
  return async <T>(command: string, args: Record<string, unknown> = {}) => {
    if (command === 'add_countdown') {
      preview.push({ ...sample((args.label as string).trim() || '倒计时', 0), at: args.at as number, chime: args.chime as boolean });
      preview.sort((a, b) => a.at - b.at);
    } else if (command === 'remove_countdown') preview = preview.filter(({ id }) => id !== args.id);
    return structuredClone(preview) as T;
  };
}
