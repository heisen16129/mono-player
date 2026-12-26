import { isTauri } from '@tauri-apps/api/core';

/** Carrier detection is only used by platform assembly. */
export const isDesktopCarrier = () => isTauri();
