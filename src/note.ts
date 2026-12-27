import './note.css';
import { tauri } from './desktopApi';

// 与 Rust 端的 NOTE_MAX_CHARS 一致，按字算，表情也只算它实际的码点数。
const maxChars = 40;
const form = document.querySelector<HTMLFormElement>('#note-form')!;
const input = document.querySelector<HTMLTextAreaElement>('#note-text')!;
const send = document.querySelector<HTMLButtonElement>('#note-send')!;
const status = document.querySelector<HTMLParagraphElement>('#note-status')!;
let sending = false;

type Outcome = 'shown' | 'quiet' | 'offline' | 'lost';
const failures: Record<Exclude<Outcome, 'shown'>, string> = {
  quiet: 'TA 开着勿扰，或者把桌宠藏起来了。',
  offline: 'TA 现在不在线。',
  lost: '没送到，再试一次？',
};

function show(message: string, error = false): void {
  status.textContent = message;
  status.classList.toggle('error', error);
}

function refresh(): void {
  const length = [...input.value.trim()].length;
  send.disabled = sending || length === 0 || length > maxChars;
  show(length > maxChars ? `多了 ${length - maxChars} 个字` : `${length} / ${maxChars}`, length > maxChars);
}

function close(): void {
  void tauri?.core.invoke('close_lan_note');
}

async function submit(): Promise<void> {
  refresh();
  if (send.disabled) return;
  if (!tauri) {
    show('请从桌宠菜单打开。', true);
    return;
  }
  sending = true;
  send.disabled = true;
  show('正在贴…');
  try {
    const outcome = await tauri.core.invoke<Outcome>('send_lan_note', { text: input.value });
    if (outcome === 'shown') {
      show('贴上啦！');
      window.setTimeout(close, 700);
      return;
    }
    // 没送到时留着字，方便再发。
    show(failures[outcome], true);
  } catch (error) {
    show(typeof error === 'string' ? error : '没发出去，请重试。', true);
  }
  sending = false;
  send.disabled = false;
}

input.addEventListener('input', refresh);
input.addEventListener('keydown', (event) => {
  // 输入法选词时的回车不算发送。
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  void submit();
});
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !event.isComposing) close();
});
document.querySelector('.presets')!.addEventListener('click', (event) => {
  if (!(event.target instanceof HTMLButtonElement)) return;
  input.value = event.target.textContent ?? '';
  input.focus();
  refresh();
});
form.addEventListener('submit', (event) => {
  event.preventDefault();
  void submit();
});
refresh();
input.focus();
