import type { ServiceShortcut } from '../types/shortcuts';

export const rows = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '='],
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P', 'PgUp'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', '↑', 'PgDn'],
  ['Z', 'X', 'C', 'V', 'B', 'N', 'M', ',', '←', '↓', '→'],
  ['Space'],
];
const keys = rows.flat();

const keyAliases: Record<string, string> = {
  '↑': 'Up', '↓': 'Down', '←': 'Left', '→': 'Right',
  PgUp: 'PageUp', PgDn: 'PageDown',
};

export function baseKeyFor(key: string) {
  return keyAliases[key] ?? key;
}

export function panelKey(item: ServiceShortcut) {
  if (item.panelKey) return keys.includes(item.panelKey) ? item.panelKey : undefined;
  const baseKey = item.shortcut.trim().replace(/^(?:(?:Ctrl|Alt|Shift|Meta)\+)+/i, '');
  return keys.find(key => baseKeyFor(key).toLowerCase() === baseKey.toLowerCase());
}
