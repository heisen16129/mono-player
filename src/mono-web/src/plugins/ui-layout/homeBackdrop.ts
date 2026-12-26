import type { InjectionKey } from 'vue';

export interface HomeBackdropEffects { blur:boolean; lyrics:boolean }
export const homeBackdropRequest: InjectionKey<(owner:symbol, effects?:HomeBackdropEffects) => void> =
  Symbol('mono-home-backdrop-request');

export function createHomeBackdropController(publish:(effects?:HomeBackdropEffects) => void) {
  let owner:symbol|undefined;
  return (key:symbol, effects?:HomeBackdropEffects) => {
    if (effects) { owner=key; publish(effects); }
    else if (owner === key) { owner=undefined; publish(); }
  };
}

export function readHomeBackdropEffects(value:unknown): HomeBackdropEffects {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw {code:'INVALID_ARGUMENT'};
  const {blur, lyrics} = value as Partial<HomeBackdropEffects>;
  if (Object.keys(value).sort().join(',') !== 'blur,lyrics' || typeof blur !== 'boolean' || typeof lyrics !== 'boolean')
    throw {code:'INVALID_ARGUMENT'};
  return {blur,lyrics};
}
