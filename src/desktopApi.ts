import type { Character } from './bearScene';

interface PetWindow {
  startDragging(): Promise<void>;
  listen<T>(event: string, callback: (event: { payload: T }) => void): Promise<() => void>;
}

export interface PetPreferences {
  character: Character;
  scale: number;
  opacity: number;
  alwaysOnTop: boolean;
  keyProjection: boolean;
  devicesFacePet: boolean;
  scene?: import('./scene').SceneChoice;
}

export type PreferenceChange =
  | {
      [Name in keyof PetPreferences]: { kind: Name; value: PetPreferences[Name] };
    }[keyof PetPreferences]
  | { kind: 'autostart' | 'overFullscreen'; value: boolean };

export interface PetSettings {
  preferences: PetPreferences;
  detectedScene?: string | null;
  locationKnown?: boolean;
  inputEnabled: boolean;
  autostart: boolean;
  gameMode?: boolean;
  macosInput?: MacosInputStatus;
  overFullscreen?: boolean;
}

export type ClaudeHookInstall = 'installed' | 'outdated' | 'missing' | 'unreadable';

export interface ClaudeBridgeInfo {
  status: import('./claudeStatus').ClaudeStatus;
  listening: boolean;
  hooks: ClaudeHookInstall;
  settingsPath?: string | null;
}

export interface LanInfo {
  mode: 'off' | 'hosting' | 'joining' | 'paired';
  code?: string | null;
  peerName?: string | null;
  peerCharacter?: Character | null;
  online: boolean;
  quiet: boolean;
  notice?: string | null;
  addresses: string[];
}

/** 小本本里的一张。 */
export interface Memo {
  id: string;
  mine: boolean;
  /** 写给写的人自己。 */
  forSelf: boolean;
  character: Character;
  text: string;
  at: number;
  unread: boolean;
  waiting: boolean;
  shared: boolean;
}

export interface MemoBook {
  memos: Memo[];
  paired: boolean;
  online: boolean;
  outdated: boolean;
}

/** 按到点时刻从近到远排好。 */
export interface Countdown {
  id: string;
  label: string;
  at: number;
  chime: boolean;
}

export type MacosInputStatus = 'running' | 'paused' | 'needsPermission' | 'unavailable' | 'unsupported';

declare global {
  interface Window {
    __TAURI__?: {
      window: { getCurrentWindow(): PetWindow };
      core: { invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> };
    };
  }
}

export const tauri = window.__TAURI__;
