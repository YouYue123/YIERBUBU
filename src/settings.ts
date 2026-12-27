import './settings.css';
import type { SceneChoice } from './scene';
import { recentDays, statsStorageKey } from './stats';
import { tauri, type ClaudeBridgeInfo, type LanInfo, type MacosInputStatus, type PetPreferences, type PetSettings, type PreferenceChange } from './desktopApi';

const form = document.querySelector<HTMLFormElement>('#settings')!;
const fields = document.querySelector<HTMLFieldSetElement>('#settings-fields')!;
const status = document.querySelector<HTMLParagraphElement>('#settings-status')!;
const ranges = (['scale', 'opacity'] as const).map((kind) => ({
  kind,
  input: document.querySelector<HTMLInputElement>(`#pet-${kind}`)!,
  output: document.querySelector<HTMLOutputElement>(`#${kind}-value`)!,
}));
const deviceDirection = document.querySelector<HTMLSelectElement>('#device-direction')!;
const sceneChoice = document.querySelector<HTMLSelectElement>('#pet-scene')!;
const gameMode = document.querySelector<HTMLElement>('#game-mode')!;
const gameModeAction = document.querySelector<HTMLButtonElement>('#game-mode-action')!;
const gameModeActive = document.querySelector<HTMLSpanElement>('#game-mode-active')!;
const gameModeStatus = document.querySelector<HTMLParagraphElement>('#game-mode-status')!;
const gameModeDialog = document.querySelector<HTMLDialogElement>('#game-mode-dialog')!;
const macosInput = document.querySelector<HTMLDivElement>('#macos-input')!;
const macosInputAction = document.querySelector<HTMLButtonElement>('#macos-input-action')!;
const macosInputStatus = document.querySelector<HTMLParagraphElement>('#macos-input-status')!;
const macosOverFullscreen = document.querySelector<HTMLDivElement>('#macos-over-fullscreen')!;
const macosInputLabels: Record<MacosInputStatus, { action?: string; detail: string }> = {
  running: { action: '暂停', detail: '桌宠可在后台响应键鼠。' },
  paused: { action: '恢复', detail: '全局键鼠同步已暂停。' },
  needsPermission: {
    action: '请求授权',
    detail: '请在系统设置的「隐私与安全性 → 输入监控」中允许 YIERBUBU。若系统提示，请重新打开应用。',
  },
  unavailable: { action: '重试', detail: '暂时无法开启键鼠同步，请重试或重新打开应用。' },
  unsupported: { detail: '全局键鼠同步需要 macOS 10.15 或更高版本。' },
};
let macosInputState: MacosInputStatus | undefined;
let macosInputUpdating = false;
let macosInputRefreshPending = false;
let saving = Promise.resolve();

function displayPercentage(input: HTMLInputElement, output: HTMLOutputElement): void {
  const label = `${input.value}%`;
  output.value = label;
  input.setAttribute('aria-valuetext', label);
}

function displayPreferences(preferences: PetPreferences, autostart: boolean, overFullscreen?: boolean): void {
  for (const { kind, input, output } of ranges) {
    input.value = String(preferences[kind]);
    displayPercentage(input, output);
  }
  deviceDirection.value = String(preferences.devicesFacePet);
  sceneChoice.value = preferences.scene ?? 'auto';
  macosOverFullscreen.hidden = overFullscreen === undefined;
  for (const input of form.querySelectorAll<HTMLInputElement>('input[type="radio"], input[type="checkbox"]')) {
    if (!input.name) continue;
    if (input.name === 'autostart' || input.name === 'overFullscreen') {
      input.checked = (input.name === 'autostart' ? autostart : overFullscreen) === true;
      continue;
    }
    const value = preferences[input.name as keyof PetPreferences];
    input.checked = input.type === 'radio' ? input.value === String(value) : value === true;
  }
}

function showError(message: string, error?: unknown): void {
  if (error) console.error(message, error);
  status.textContent = message;
  status.hidden = false;
}

async function loadSettings(): Promise<void> {
  if (!tauri) {
    showError('请从桌宠打开设置。');
    return;
  }
  try {
    const { preferences, autostart, gameMode: gameModeEnabled, macosInput, overFullscreen } =
      await tauri.core.invoke<PetSettings>('get_pet_settings');
    displayPreferences(preferences, autostart, overFullscreen);
    displayMacosInput(macosInput);
    gameMode.hidden = gameModeEnabled === undefined;
    gameModeAction.hidden = gameModeEnabled === true;
    gameModeActive.hidden = gameModeEnabled !== true;
    fields.disabled = false;
  } catch (error) {
    showError('读取设置失败。', error);
  }
}

gameModeAction.addEventListener('click', () => {
  gameModeStatus.textContent = '';
  gameModeDialog.showModal();
});

gameModeDialog.addEventListener('submit', async (event) => {
  if (!tauri || event.submitter?.getAttribute('value') !== 'restart') return;
  event.preventDefault();
  fields.disabled = true;
  gameModeDialog.close();
  gameModeStatus.textContent = '正在请求 Windows 管理员权限…';
  try {
    await saving;
    await tauri.core.invoke('restart_in_game_mode');
  } catch (error) {
    gameModeStatus.textContent = typeof error === 'string' ? error : '无法重启 YIERBUBU，请重试。';
    fields.disabled = false;
    gameModeAction.focus();
  }
});

function displayMacosInput(state: MacosInputStatus | undefined): void {
  macosInputState = state;
  macosInput.hidden = state === undefined;
  if (state === undefined) return;
  const { action, detail } = macosInputLabels[state];
  macosInputAction.hidden = action === undefined;
  macosInputAction.textContent = action ?? '';
  macosInputStatus.textContent = detail;
}

async function updateMacosInput(enabled?: boolean): Promise<void> {
  if (!tauri || macosInputState === undefined) return;
  const refreshing = enabled === undefined;
  if (macosInputUpdating) {
    if (refreshing) macosInputRefreshPending = true;
    return;
  }
  macosInputUpdating = true;
  macosInputAction.disabled = true;
  try {
    if (refreshing) {
      const settings = await tauri.core.invoke<PetSettings>('get_pet_settings');
      displayMacosInput(settings.macosInput);
    } else {
      displayMacosInput(await tauri.core.invoke<MacosInputStatus>('set_macos_input', { enabled }));
      status.hidden = true;
    }
  } catch (error) {
    showError(refreshing ? '读取键鼠同步状态失败。' : '更新键鼠同步状态失败。', error);
  } finally {
    macosInputUpdating = false;
    macosInputAction.disabled = false;
    if (macosInputRefreshPending) {
      macosInputRefreshPending = false;
      void updateMacosInput();
    }
  }
}

window.addEventListener('focus', () => {
  void updateMacosInput();
});

macosInputAction.addEventListener('click', () => {
  void updateMacosInput(macosInputState !== 'running');
});

function preferenceFor(input: EventTarget | null): PreferenceChange | undefined {
  if (input === deviceDirection) return { kind: 'devicesFacePet', value: deviceDirection.value === 'true' };
  if (input === sceneChoice) return { kind: 'scene', value: sceneChoice.value as SceneChoice };
  if (!(input instanceof HTMLInputElement)) return;
  switch (input.name) {
    case 'character':
      return { kind: 'character', value: input.value === '布布' ? '布布' : '一二' };
    case 'alwaysOnTop':
      return { kind: 'alwaysOnTop', value: input.checked };
    case 'keyProjection':
      return { kind: 'keyProjection', value: input.checked };
    case 'autostart':
    case 'overFullscreen':
      return { kind: input.name, value: input.checked };
  }
}

async function savePreference(change: PreferenceChange): Promise<void> {
  try {
    await tauri?.core.invoke('set_pet_preference', { change });
    status.hidden = true;
  } catch (error) {
    showError('保存设置失败。', error);
  }
}

for (const { kind, input, output } of ranges) {
  let pending: number | undefined;
  let queued = false;
  input.addEventListener('input', () => {
    displayPercentage(input, output);
    pending = input.valueAsNumber;
    if (queued) return;
    queued = true;
    saving = saving.then(async () => {
      // 拖动快于设置更新时，跳过中间值，保留最后一次选择。
      while (pending !== undefined) {
        const value = pending;
        pending = undefined;
        await savePreference({ kind, value });
      }
      queued = false;
    });
  });
}

// 串门开关只存本机，桌宠每次准备串门时读取。
const visitsKey = 'yierbubu.visits';
const visitsToggle = document.querySelector<HTMLInputElement>('#pet-visits')!;
visitsToggle.checked = localStorage.getItem(visitsKey) !== 'off';
visitsToggle.addEventListener('change', () => localStorage.setItem(visitsKey, visitsToggle.checked ? 'on' : 'off'));

form.addEventListener('submit', (event) => event.preventDefault());
form.addEventListener('change', (event) => {
  const change = preferenceFor(event.target);
  if (!change) return;
  saving = saving.then(() => savePreference(change));
});

void loadSettings();

// 今日统计：读取桌宠写入的本机统计，设置窗口打开期间定时刷新。
const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const keyChart = document.querySelector<HTMLDivElement>('#key-chart')!;

function renderStats(): void {
  const days = recentDays(7);
  const today = days[days.length - 1].stats;
  document.querySelector('#stat-keys')!.textContent = today.keys.toLocaleString('en-US');
  const total = days.reduce((sum, { stats }) => sum + stats.keys, 0);
  document.querySelector('#stat-average')!.textContent = Math.round(total / days.length).toLocaleString('en-US');

  const max = Math.max(1, ...days.map(({ stats }) => stats.keys));
  document.querySelector('#stat-best')!.textContent = Math.max(...days.map(({ stats }) => stats.keys)).toLocaleString('en-US');
  const maxIndex = days.findIndex(({ stats }) => stats.keys === max);
  keyChart.replaceChildren(...days.map(({ date, stats }, index) => {
    const isToday = index === days.length - 1;
    const label = `${date.getMonth() + 1}月${date.getDate()}日：敲键 ${stats.keys.toLocaleString('en-US')} 下`;
    const bar = document.createElement('div');
    bar.className = isToday ? 'bar today' : 'bar';
    bar.setAttribute('role', 'listitem');
    bar.setAttribute('aria-label', label);
    bar.title = label;
    const value = document.createElement('span');
    value.className = 'bar-value';
    // 只标今天和最高的一天，其余悬停看。
    if (stats.keys > 0 && (isToday || index === maxIndex)) value.textContent = stats.keys.toLocaleString('en-US');
    const fill = document.createElement('span');
    fill.className = 'bar-fill';
    fill.style.height = `${(stats.keys / max) * 82}%`;
    bar.append(value, fill);
    return bar;
  }));
  let dayRow = keyChart.nextElementSibling;
  if (!dayRow?.classList.contains('bar-days')) {
    dayRow = document.createElement('div');
    dayRow.className = 'bar-days';
    dayRow.setAttribute('aria-hidden', 'true');
    keyChart.after(dayRow);
  }
  dayRow.replaceChildren(...days.map(({ date }, index) => {
    const cell = document.createElement('span');
    cell.textContent = index === days.length - 1 ? '今天' : weekdays[date.getDay()];
    return cell;
  }));
}

renderStats();
window.addEventListener('storage', (event) => {
  if (event.key === statsStorageKey) renderStats();
});
window.setInterval(() => {
  if (!document.hidden) renderStats();
}, 5_000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) renderStats();
});

const claudeEnabled = document.querySelector<HTMLInputElement>('#claude-enabled')!;
const claudeHooksAction = document.querySelector<HTMLButtonElement>('#claude-hooks-action')!;
const claudeHooksStatus = document.querySelector<HTMLParagraphElement>('#claude-hooks-status')!;
const claudeHooksDialog = document.querySelector<HTMLDialogElement>('#claude-hooks-dialog')!;
const claudeHooksTitle = document.querySelector<HTMLHeadingElement>('#claude-hooks-title')!;
const claudeHooksDescription = document.querySelector<HTMLParagraphElement>('#claude-hooks-description')!;
const claudeHooksConfirm = document.querySelector<HTMLButtonElement>('#claude-hooks-confirm')!;
let claudeInfo: ClaudeBridgeInfo | undefined;

function describeClaude(info: ClaudeBridgeInfo): string {
  if (!info.listening) return '桌宠没能监听本机端口，请重启 YIERBUBU。';
  switch (info.hooks) {
    case 'installed':
      return info.status.enabled
        ? 'Claude 写代码、跑测试、查资料时，桌宠会跟着演；需要你确认或完成时会提醒。新开的 Claude 会话才会用上。'
        : '钩子已安装，但联动已关闭。';
    case 'outdated':
      return '钩子和当前版本对不上，请重新安装。';
    case 'missing':
      return '安装钩子后，终端和 Claude 桌面版 Code 标签页里的 Claude Code 会把工作状态告诉桌宠。';
    case 'unreadable':
      return `无法读取 ${info.settingsPath ?? 'Claude 设置'}，请检查它是否为有效的 JSON。`;
  }
}

function displayClaude(info: ClaudeBridgeInfo): void {
  claudeInfo = info;
  claudeEnabled.checked = info.status.enabled;
  claudeHooksAction.hidden = !info.listening || info.hooks === 'unreadable';
  claudeHooksAction.textContent = info.hooks === 'installed' ? '卸载' : info.hooks === 'outdated' ? '重新安装' : '安装';
  claudeHooksStatus.textContent = describeClaude(info);
}

async function loadClaude(): Promise<void> {
  if (!tauri) return;
  try {
    displayClaude(await tauri.core.invoke<ClaudeBridgeInfo>('get_claude_bridge'));
  } catch (error) {
    showError('读取 Claude 联动状态失败。', error);
  }
}

claudeEnabled.addEventListener('change', async (event) => {
  // 不走通用的偏好保存流程。
  event.stopPropagation();
  if (!tauri) return;
  try {
    displayClaude(await tauri.core.invoke<ClaudeBridgeInfo>('set_claude_enabled', { enabled: claudeEnabled.checked }));
    status.hidden = true;
  } catch (error) {
    claudeEnabled.checked = !claudeEnabled.checked;
    showError(typeof error === 'string' ? error : '切换 Claude 联动失败。', error);
  }
});

claudeHooksAction.addEventListener('click', () => {
  if (!claudeInfo) return;
  const install = claudeInfo.hooks !== 'installed';
  const path = claudeInfo.settingsPath ?? '~/.claude/settings.json';
  claudeHooksTitle.textContent = install ? '安装 Claude Code 钩子？' : '卸载 Claude Code 钩子？';
  claudeHooksDescription.textContent = install
    ? `将修改 ${path}，在你已有的钩子后面追加 YIERBUBU 的条目（只发到本机）。修改前会备份为 settings.json.yierbubu-bak。`
    : `将从 ${path} 中只删除 YIERBUBU 添加的钩子，其他设置保持不变。修改前会备份为 settings.json.yierbubu-bak。`;
  claudeHooksConfirm.textContent = install ? '安装' : '卸载';
  claudeHooksDialog.showModal();
});

claudeHooksDialog.addEventListener('submit', async (event) => {
  if (!tauri || !claudeInfo || event.submitter?.getAttribute('value') !== 'confirm') return;
  const install = claudeInfo.hooks !== 'installed';
  claudeHooksAction.disabled = true;
  try {
    displayClaude(await tauri.core.invoke<ClaudeBridgeInfo>('set_claude_hooks', { install }));
    status.hidden = true;
  } catch (error) {
    showError(typeof error === 'string' ? error : '修改 Claude 设置失败。', error);
  } finally {
    claudeHooksAction.disabled = false;
  }
});

window.addEventListener('focus', () => {
  void loadClaude();
});

void loadClaude();

// 双人互动：配对、在线状态和勿扰。配对进度在桌宠进程里，开着设置页时每秒看一次。
const lanOff = document.querySelector<HTMLDivElement>('#lan-off')!;
const lanPairing = document.querySelector<HTMLDivElement>('#lan-pairing')!;
const lanPaired = document.querySelector<HTMLDivElement>('#lan-paired')!;
const lanCode = document.querySelector<HTMLInputElement>('#lan-code')!;
const lanAddress = document.querySelector<HTMLInputElement>('#lan-address')!;
const lanCodeShown = document.querySelector<HTMLParagraphElement>('#lan-code-shown')!;
const lanPairingNote = document.querySelector<HTMLSpanElement>('#lan-pairing-note')!;
const lanPeer = document.querySelector<HTMLSpanElement>('#lan-peer')!;
const lanQuiet = document.querySelector<HTMLInputElement>('#lan-quiet')!;
const lanNotice = document.querySelector<HTMLParagraphElement>('#lan-notice')!;
const lanHelp = document.querySelector<HTMLParagraphElement>('#lan-help')!;
const lanUnpairDialog = document.querySelector<HTMLDialogElement>('#lan-unpair-dialog')!;
const lanPollMs = 1_000;

function setText(element: HTMLElement, text: string): void {
  // 每秒刷新时文字没变就不动它，免得读屏软件反复念。
  if (element.textContent !== text) element.textContent = text;
}

function displayLan(info: LanInfo): void {
  lanOff.hidden = info.mode !== 'off';
  lanPairing.hidden = info.mode !== 'hosting' && info.mode !== 'joining';
  lanPaired.hidden = info.mode !== 'paired';
  setText(lanCodeShown, info.code ? `${info.code.slice(0, 3)} ${info.code.slice(3)}` : '');
  setText(lanPairingNote, info.mode === 'joining' ? '正在找 TA…' : '等 TA 输入，3 分钟内有效');
  setText(lanPeer, `已和${info.peerName ? `「${info.peerName}」` : ' TA '}配对 · ${info.online ? '在线' : '不在线'}`);
  lanQuiet.checked = info.quiet;
  setText(lanNotice, info.notice ?? '');
  lanNotice.hidden = !info.notice;
  setText(lanHelp, info.mode === 'paired'
    ? '右键桌宠选「去找 TA」去捣乱或写便利贴；揉自己的桌宠，对方那边会冒爱心，两边一起揉会「贴贴」。'
    : info.mode === 'hosting'
      ? `在另一台电脑的这个页面输入配对码。${info.addresses.length ? `本机 IP：${info.addresses.join('、')}` : ''}`
      : '两台电脑连同一个 Wi-Fi 就能配对。内容加密后直接发给对方，不经过服务器，也不会发送你敲了什么键。');
}

async function lanCommand(command: string, args?: Record<string, unknown>): Promise<void> {
  if (!tauri) return;
  try {
    await tauri.core.invoke(command, args);
    status.hidden = true;
  } catch (error) {
    showError(typeof error === 'string' ? error : '双人互动设置失败。', error);
  }
  // 命令排队执行，稍等一下再看结果。
  window.setTimeout(() => void loadLan(), 80);
}

async function loadLan(): Promise<void> {
  if (!tauri) return;
  try {
    displayLan(await tauri.core.invoke<LanInfo>('get_lan_status'));
  } catch (error) {
    console.error('读取双人互动状态失败', error);
  }
}

function joinLan(): void {
  void lanCommand('join_lan_pairing', { code: lanCode.value, address: lanAddress.value });
}

document.querySelector('#lan-host')!.addEventListener('click', () => void lanCommand('host_lan_pairing'));
document.querySelector('#lan-join')!.addEventListener('click', joinLan);
document.querySelector('#lan-cancel')!.addEventListener('click', () => void lanCommand('cancel_lan_pairing'));
document.querySelector('#lan-unpair')!.addEventListener('click', () => lanUnpairDialog.showModal());
for (const input of [lanCode, lanAddress]) {
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') joinLan();
  });
}
lanUnpairDialog.addEventListener('submit', (event) => {
  if (event.submitter?.getAttribute('value') === 'confirm') void lanCommand('unpair_lan');
});
lanQuiet.addEventListener('change', () => void lanCommand('set_lan_quiet', { quiet: lanQuiet.checked }));

void loadLan();
window.setInterval(() => {
  if (!document.hidden) void loadLan();
}, lanPollMs);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void loadLan();
});
