// 倒计时的文字和铃声，桌宠挂牌和倒计时窗口共用。

import type { Countdown } from './desktopApi';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

type Timed = Pick<Countdown, 'at'>;
/** 数字和跟在后面的小字。 */
export type TimePart = readonly [value: string, unit: string];

export function isDue({ at }: Timed, now: number): boolean {
  return at <= now;
}

function midnightAfter(time: number, days: number): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime();
}

/** 一天以上按日历算天数，一小时以上算到分，再近就读秒。 */
export function timeLeft({ at }: Timed, now: number): TimePart[] {
  const left = at - now;
  if (left <= 0) return [['到啦！', '']];
  // 夏令时那天不是 24 小时，四舍五入就对了。
  if (left >= day) return [[String(Math.round((midnightAfter(at, 0) - midnightAfter(now, 0)) / day)), '天']];
  if (left >= hour) {
    const minutes = Math.ceil(left / minute);
    return [[String(Math.floor(minutes / 60)), '时'], [String(minutes % 60).padStart(2, '0'), '分']];
  }
  const seconds = Math.ceil(left / 1_000);
  return [[`${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`, '']];
}

/** 多久以后 timeLeft 的字会变。 */
export function untilNextText({ at }: Timed, now: number): number {
  const left = at - now;
  if (left <= 0) return Infinity;
  if (left >= day) return Math.min(midnightAfter(now, 1) - now, left - day + 1);
  if (left >= hour) return Math.min(left % minute || minute, left - hour + 1);
  return left % 1_000 || 1_000;
}

/** 「叮咚叮」，用合成音，不带声音文件。 */
export function playChime(): void {
  try {
    const audio = new AudioContext();
    const start = audio.currentTime + 0.05;
    [659.25, 523.25, 783.99].forEach((frequency, index) => {
      for (const [multiple, volume] of [[1, 0.22], [2, 0.06]] as const) {
        const tone = audio.createOscillator();
        const gain = audio.createGain();
        const at = start + index * 0.26;
        tone.frequency.value = frequency * multiple;
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(volume, at + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0005, at + 1.1);
        tone.connect(gain).connect(audio.destination);
        tone.start(at);
        tone.stop(at + 1.15);
      }
    });
    window.setTimeout(() => void audio.close(), 2_200);
  } catch (error) {
    // 没有声音时挂牌照样会摇。
    console.error('铃声没响', error);
  }
}
