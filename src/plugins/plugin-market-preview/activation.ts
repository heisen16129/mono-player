const storageKey = 'mono.plugin-market-preview.enabled';

export function bindMarketActivation(storage: Pick<Storage, 'getItem' | 'setItem'>, connect: () => () => void) {
  let initiallyEnabled = true;
  try { initiallyEnabled = storage.getItem(storageKey) !== 'false'; }
  catch { /* A blocked local preference falls back to the bundled default. */ }
  let release = initiallyEnabled ? connect() : undefined;
  return {
    enabled: () => !!release,
    setEnabled(value: boolean) {
      if (value === !!release) return;
      if (value) {
        const nextRelease = connect();
        try { storage.setItem(storageKey, 'true'); }
        catch (error) { nextRelease(); throw error; }
        release = nextRelease;
      } else {
        storage.setItem(storageKey, 'false');
        release?.();
        release = undefined;
      }
    },
    dispose() { release?.(); release = undefined; },
  };
}
