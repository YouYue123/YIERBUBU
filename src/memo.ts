// 小本本：两个人共用的便利贴。内容和同步都在桌宠进程里，这里只管显示和写。

import './panel.css';
import './memo.css';
import { tauri, type Memo, type MemoBook } from './desktopApi';

// 与 Rust 端的 MEMO_MAX_CHARS 一致，按码点算。
const maxChars = 120;
const undoMs = 8_000;

function element<T extends Element>(selector: string): T {
  return document.querySelector<T>(selector)!;
}
const list = element<HTMLUListElement>('#memos');
const empty = element<HTMLParagraphElement>('#empty');
const bookStatus = element<HTMLParagraphElement>('#book-status');
const filters = element<HTMLDivElement>('#filters');
const form = element<HTMLFormElement>('#memo-form');
const recipient = element<HTMLFieldSetElement>('#recipient');
const presets = element<HTMLDivElement>('.presets');
const input = element<HTMLTextAreaElement>('#memo-text');
const send = element<HTMLButtonElement>('#memo-send');
const status = element<HTMLParagraphElement>('#memo-status');
const undoBar = element<HTMLDivElement>('#undo-bar');
const undoText = element<HTMLSpanElement>('#undo-text');
const undoButton = element<HTMLButtonElement>('#undo');

type Filter = 'all' | 'me' | 'ta';
let book: MemoBook = { memos: [], paired: false, online: false, outdated: false };
let filter: Filter = 'all';
let shown = '';
let sending = false;
let undoId: string | null = null;
let undoTimer: number | undefined;
/** 这次打开时还没看过的，关掉之前一直标着「新」。 */
const fresh = new Set<string>();

const call: <T>(command: string, args?: Record<string, unknown>) => Promise<T> = tauri
  ? tauri.core.invoke
  : previewBackend();

function show(message: string, error = false): void {
  status.textContent = message;
  status.classList.toggle('error', error);
}

function forSelf(): boolean {
  return !book.paired || new FormData(form).get('to') === 'me';
}

function refreshForm(): void {
  const length = [...input.value.trim()].length;
  send.disabled = sending || length === 0 || length > maxChars;
  send.textContent = forSelf() ? '记下来' : '贴过去';
  presets.hidden = forSelf();
  show(length > maxChars ? `多了 ${length - maxChars} 个字` : `${length} / ${maxChars}`, length > maxChars);
}

function when(at: number): string {
  const now = new Date();
  // 两台电脑的钟可能差一点，别显示成将来。
  const date = new Date(Math.min(at, now.getTime()));
  const time = date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (date >= midnight) return `今天 ${time}`;
  midnight.setDate(midnight.getDate() - 1);
  if (date >= midnight) return `昨天 ${time}`;
  const day = `${date.getMonth() + 1}月${date.getDate()}日`;
  return date.getFullYear() === now.getFullYear() ? `${day} ${time}` : `${date.getFullYear()}年${day}`;
}

function route(memo: Memo): string {
  const [writer, other] = memo.mine ? ['我', 'TA'] : ['TA', '我'];
  return `${writer} → ${memo.forSelf ? '自己' : other}`;
}

function note(memo: Memo): string {
  if (memo.waiting) return book.outdated ? '等 TA 更新桌宠' : book.online ? '正在送…' : '等 TA 上线';
  return book.paired && !memo.shared ? '只在这台电脑' : '';
}

function span(className: string, text: string): HTMLSpanElement {
  const node = document.createElement('span');
  node.className = className;
  node.textContent = text;
  return node;
}

function card(memo: Memo): HTMLLIElement {
  const item = document.createElement('li');
  item.className = memo.mine ? 'mine' : 'theirs';
  const face = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  face.setAttribute('class', 'face');
  face.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#face-${memo.character}`);
  face.append(use);

  const head = document.createElement('div');
  head.className = 'card-head';
  head.append(face, span('route', route(memo)));
  if (fresh.has(memo.id)) head.append(span('new', '新'));
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'delete';
  remove.dataset.id = memo.id;
  remove.textContent = '删除';
  remove.setAttribute('aria-label', `删除「${memo.text.slice(0, 20)}」`);
  head.append(remove);

  const text = document.createElement('p');
  text.className = 'text';
  text.textContent = memo.text;

  const foot = document.createElement('div');
  foot.className = 'card-foot';
  foot.append(span('when', when(memo.at)), span('note', note(memo)));
  item.append(head, text, foot);
  return item;
}

function render(): void {
  recipient.hidden = !book.paired;
  const partner = book.paired || book.memos.some((memo) => !memo.mine);
  filters.hidden = !partner;
  if (!partner) filter = 'all';
  for (const button of filters.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
  }
  const connection = !book.paired ? '还没和 TA 配对，先写给自己。'
    : book.outdated ? 'TA 的桌宠版本太旧，更新后才收得到。'
      : book.online ? 'TA 在线，两边的本子一样。' : 'TA 不在线，等连上了自动送过去。';
  if (bookStatus.textContent !== connection) bookStatus.textContent = connection;

  const toMe = (memo: Memo) => memo.mine === memo.forSelf;
  const memos = book.memos
    .filter((memo) => filter === 'all' || toMe(memo) === (filter === 'me'))
    .sort((a, b) => b.at - a.at);
  empty.hidden = memos.length > 0;
  empty.textContent = filter === 'all' ? '还没有便利贴，写第一张吧。' : '这里还没有便利贴。';
  // 没变就不重画，免得丢了焦点和选中的字。
  const next = JSON.stringify([memos, book.online, book.outdated, book.paired, [...fresh], new Date().toDateString()]);
  if (next === shown) return;
  shown = next;
  const focused = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.id : undefined;
  list.replaceChildren(...memos.map(card));
  if (focused) list.querySelector<HTMLElement>(`[data-id="${CSS.escape(focused)}"]`)?.focus();
}

async function load(): Promise<void> {
  try {
    const wasPaired = book.paired;
    book = await call<MemoBook>('get_memo_book');
    const seeing = !document.hidden && document.hasFocus();
    const unread = book.memos.filter((memo) => memo.unread).map((memo) => memo.id);
    for (const id of unread) fresh.add(id);
    render();
    if (wasPaired !== book.paired) refreshForm();
    if (seeing && unread.length > 0) await call('read_memos', { ids: unread });
  } catch (error) {
    console.error('读取小本本失败', error);
    bookStatus.textContent = '打不开小本本，请重试。';
  }
}

async function submit(): Promise<void> {
  refreshForm();
  if (send.disabled) return;
  sending = true;
  send.disabled = true;
  let failure = '';
  try {
    await call('write_memo', { text: input.value, forSelf: forSelf() });
    input.value = '';
    // 写完要看得到刚写的那张。
    filter = 'all';
    await load();
    element('main').scrollTop = 0;
  } catch (error) {
    failure = typeof error === 'string' ? error : '没写上，请重试。';
  }
  sending = false;
  refreshForm();
  if (failure) show(failure, true);
  input.focus();
}

function offerUndo(id: string | null, message = ''): void {
  window.clearTimeout(undoTimer);
  undoId = id;
  undoText.textContent = message;
  undoButton.hidden = id === null;
  undoBar.classList.toggle('shown', message !== '');
  if (message) undoTimer = window.setTimeout(() => {
    if (document.activeElement === undoButton) input.focus();
    offerUndo(null);
  }, undoMs);
}

async function remove(id: string): Promise<void> {
  const shared = book.memos.find((memo) => memo.id === id)?.shared;
  try {
    await call('delete_memo', { id });
    const reachable = book.online && !book.outdated;
    offerUndo(id, !shared ? '删掉了' : reachable ? '两边都删掉了' : '删掉了，连上后 TA 那边也会删');
    undoButton.focus();
  } catch (error) {
    offerUndo(null, typeof error === 'string' ? error : '没删掉，请重试。');
  }
  await load();
}

async function undo(): Promise<void> {
  if (!undoId) return;
  const id = undoId;
  offerUndo(null);
  input.focus();
  try {
    await call('undo_delete_memo', { id });
  } catch (error) {
    offerUndo(null, typeof error === 'string' ? error : '没恢复成，请重试。');
  }
  await load();
}

input.addEventListener('input', refreshForm);
input.addEventListener('keydown', (event) => {
  // 输入法选词时的回车不算发送。
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  void submit();
});
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !event.isComposing) void call('close_memo_book');
});
presets.addEventListener('click', (event) => {
  if (!(event.target instanceof HTMLButtonElement)) return;
  input.value = event.target.textContent ?? '';
  input.focus();
  refreshForm();
});
recipient.addEventListener('change', refreshForm);
form.addEventListener('submit', (event) => {
  event.preventDefault();
  void submit();
});
filters.addEventListener('click', (event) => {
  if (!(event.target instanceof HTMLButtonElement)) return;
  filter = event.target.dataset.filter as Filter;
  render();
});
list.addEventListener('click', (event) => {
  const button = event.target instanceof HTMLButtonElement ? event.target : null;
  if (button?.dataset.id) void remove(button.dataset.id);
});
undoButton.addEventListener('click', () => void undo());

void tauri?.window.getCurrentWindow().listen('memos-changed', () => void load());
window.addEventListener('focus', () => void load());
refreshForm();
void load();
input.focus();

/** 浏览器预览没有桌宠进程，用几张假的便利贴；关掉页面就没了。 */
function previewBackend(): <T>(command: string, args?: Record<string, unknown>) => Promise<T> {
  const minute = 60_000;
  const sample = (minutes: number, mine: boolean, self: boolean, text: string, more: Partial<Memo> = {}): Memo => ({
    id: `sample-${minutes}`, mine, forSelf: self, character: mine ? '一二' : '布布', text,
    at: Date.now() - minutes * minute, unread: false, waiting: false, shared: true, ...more,
  });
  const preview: MemoBook = {
    paired: true, online: false, outdated: false,
    memos: [
      sample(2, true, false, '回来的时候带把伞，外面下雨了', { waiting: true }),
      sample(35, false, false, '今天早点回家好不好呀，我买了你最爱吃的草莓蛋糕和奶茶 🍰', { unread: true }),
      sample(1_500, true, true, '超市：\n牛奶\n鸡蛋\n洗衣液'),
      sample(4_000, false, true, '周五交水费'),
      sample(600_000, true, true, '配对前写的', { shared: false }),
    ],
  };
  const deleted = new Map<string, Memo>();
  return async <T>(command: string, args: Record<string, unknown> = {}) => {
    const id = args.id as string;
    if (command === 'write_memo') {
      preview.memos.push(sample(0, true, args.forSelf as boolean, (args.text as string).trim(), {
        id: crypto.randomUUID(), waiting: true,
      }));
    } else if (command === 'delete_memo') {
      const memo = preview.memos.find((other) => other.id === id);
      if (memo) deleted.set(id, memo);
      preview.memos = preview.memos.filter((other) => other.id !== id);
    } else if (command === 'undo_delete_memo') {
      preview.memos.push(...[deleted.get(id)].filter((memo) => memo !== undefined));
    } else if (command === 'read_memos') {
      for (const memo of preview.memos) if ((args.ids as string[]).includes(memo.id)) memo.unread = false;
    }
    return structuredClone(preview) as T;
  };
}
