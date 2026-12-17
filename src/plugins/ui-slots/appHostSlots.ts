import type { SlotDeclaration } from '../../../packages/plugin-contracts/src/ui-slots';
import { lyricsHostBackgroundSlot } from '../lyrics-background/outlet';
import { playerControlsSlot } from '../playback-bar/controlsOutlet';

// These surfaces belong to the application session, not to a content layout.
export const appHostSlots = {
  [lyricsHostBackgroundSlot]: { kind: 'single' },
  'lyrics.page': { kind: 'single' },
  [playerControlsSlot]: { kind: 'single' },
  'settings.page': { kind: 'single' },
  'shell.settings-overlays': { kind: 'list' },
  'shell.dialogs': { kind: 'list' },
  'shell.runtime': { kind: 'list' },
  'shell.notifications': { kind: 'list' },
  'shell.window-controls': { kind: 'single' },
} as const satisfies Readonly<Record<string, SlotDeclaration>>;
