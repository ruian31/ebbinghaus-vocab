import type { ShortcutAction, ShortcutMap } from '../../types/vocab';

export const DEFAULT_SHORTCUTS: ShortcutMap = {
  reveal: 'Space',
  speak: 'KeyR',
  undo: 'KeyZ',
  master: 'KeyM',
  roots: 'KeyE',
  rate1: 'Digit1',
  rate2: 'Digit2',
  rate3: 'Digit3',
  rate4: 'Digit4',
};

export const SHORTCUT_PRESETS: Array<{
  id: string;
  label: string;
  desc: string;
  map: ShortcutMap;
}> = [
  {
    id: 'default',
    label: '默认数字键',
    desc: 'Space / R / E / Z / M / 1 2 3 4',
    map: { ...DEFAULT_SHORTCUTS },
  },
  {
    id: 'right-hand',
    label: '右手盲打',
    desc: 'Space / U / E / Z / M / J K L ;',
    map: {
      reveal: 'Space',
      speak: 'KeyU',
      undo: 'KeyZ',
      master: 'KeyM',
      roots: 'KeyE',
      rate1: 'KeyJ',
      rate2: 'KeyK',
      rate3: 'KeyL',
      rate4: 'Semicolon',
    },
  },
  {
    id: 'arrows',
    label: '方向键操作',
    desc: 'Space / R / E / Z / M / ← ↓ ↑ →',
    map: {
      reveal: 'Space',
      speak: 'KeyR',
      undo: 'KeyZ',
      master: 'KeyM',
      roots: 'KeyE',
      rate1: 'ArrowLeft',
      rate2: 'ArrowDown',
      rate3: 'ArrowUp',
      rate4: 'ArrowRight',
    },
  },
];

export const SHORTCUT_META: Array<{
  action: ShortcutAction;
  label: string;
}> = [
  { action: 'reveal', label: '翻卡 / 揭晓释义' },
  { action: 'speak', label: '朗读发音' },
  { action: 'roots', label: '查看词根词缀' },
  { action: 'undo', label: '撤销上次操作' },
  { action: 'master', label: '一键标熟 / 斩词' },
  { action: 'rate1', label: '评分 · 忘记' },
  { action: 'rate2', label: '评分 · 模糊' },
  { action: 'rate3', label: '评分 · 记得' },
  { action: 'rate4', label: '评分 · 简单' },
];

export function findShortcutPreset(shortcuts: ShortcutMap = DEFAULT_SHORTCUTS) {
  return SHORTCUT_PRESETS.find(({ map }) =>
    SHORTCUT_META.every(({ action }) => shortcuts[action] === map[action])
  );
}

const SPECIAL_LABELS: Record<string, string> = {
  Space: 'Space',
  Enter: 'Enter',
  NumpadEnter: 'Enter',
  Backspace: '⌫',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
};

const RESERVED_CODES = new Set([
  'Escape',
  'Tab',
  'CapsLock',
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
]);

export function isReservedKeyCode(code: string): boolean {
  return RESERVED_CODES.has(code);
}

/** 将 KeyboardEvent.code 格式化为简洁可读的键帽文字 */
export function formatKeyCode(code: string): string {
  if (!code) return '-';
  if (SPECIAL_LABELS[code]) return SPECIAL_LABELS[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num${code.slice(6)}`;
  return code;
}

/** 判断按下的 code 是否匹配配置的快捷键值（Digit1-4 顺带兼容小键盘 Numpad1-4） */
export function matchesShortcut(eventCode: string, configuredCode: string): boolean {
  if (eventCode === configuredCode) return true;
  if (
    configuredCode.startsWith('Digit') &&
    eventCode === `Numpad${configuredCode.slice(5)}`
  ) {
    return true;
  }
  return false;
}

/**
 * 分配新快捷键；若该按键已绑定到其他动作，则自动互换两者的按键，防止冲突。
 */
export function assignShortcut(
  current: ShortcutMap,
  targetAction: ShortcutAction,
  newCode: string
): { next: ShortcutMap; swappedWith: ShortcutAction | null } {
  const next: ShortcutMap = { ...current };
  let swappedWith: ShortcutAction | null = null;

  for (const key of Object.keys(next) as ShortcutAction[]) {
    if (key !== targetAction && next[key] === newCode) {
      swappedWith = key;
      next[key] = current[targetAction];
      break;
    }
  }

  next[targetAction] = newCode;
  return { next, swappedWith };
}
