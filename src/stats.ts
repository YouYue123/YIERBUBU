// 每日统计：只记按键次数，不记录按了哪个键。
// 存在 localStorage（桌宠和设置窗口同源共享），保留最近 30 天。

export interface DayStats {
  keys: number;
}

interface StatsFile {
  days: Record<string, DayStats>;
}

export const statsStorageKey = 'yierbubu.stats';
const keepDays = 30;
const flushDelayMs = 5_000;

let pendingKeys = 0;
let flushTimer: number | undefined;

export function dayKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function emptyDay(): DayStats {
  return { keys: 0 };
}

function load(): StatsFile {
  try {
    const saved = JSON.parse(localStorage.getItem(statsStorageKey) ?? 'null');
    if (saved && typeof saved.days === 'object' && saved.days) return saved as StatsFile;
  } catch {
    // 损坏的记录从头开始。
  }
  return { days: {} };
}

function update(change: (today: DayStats) => void): void {
  const file = load();
  const key = dayKey(new Date());
  const today = { ...emptyDay(), ...file.days[key] };
  change(today);
  file.days[key] = today;
  const keys = Object.keys(file.days).sort();
  for (const old of keys.slice(0, Math.max(0, keys.length - keepDays))) delete file.days[old];
  try {
    localStorage.setItem(statsStorageKey, JSON.stringify(file));
  } catch {
    // 存不下就算了，不影响桌宠。
  }
}

export function flushStats(): void {
  window.clearTimeout(flushTimer);
  flushTimer = undefined;
  if (pendingKeys === 0) return;
  const count = pendingKeys;
  pendingKeys = 0;
  update((today) => {
    today.keys += count;
  });
}

/** 每次按下计一次；攒几秒再写入，避免每个按键都写存储。 */
export function recordKey(): void {
  pendingKeys++;
  if (flushTimer === undefined) flushTimer = window.setTimeout(flushStats, flushDelayMs);
}

/** 最近 n 天（含今天），从早到晚。今天包含尚未写入的按键。 */
export function recentDays(count: number): { date: Date; stats: DayStats }[] {
  const file = load();
  const now = new Date();
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (count - 1 - index));
    const stats = { ...emptyDay(), ...file.days[dayKey(date)] };
    if (index === count - 1) stats.keys += pendingKeys;
    return { date, stats };
  });
}

export function todayStats(): DayStats {
  return recentDays(1)[0].stats;
}
