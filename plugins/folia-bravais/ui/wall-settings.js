export const defaultWallSettings = Object.freeze({ wallLight: 'solid', wallWindows: 3, wallLighting: 'on', wallBrightness: 100, posterTint: true, posterTintStrength: 50, collectionEdges: true, collectionTilt: true,
  homeFiniteWall: false, seamDirection: 'auto', seamClear: true, seamStyle: 'paper', backdropLyrics: false, backdropBlur: false });

export function normalizeWallSettings(value) {
  return {
    wallLight: ['solid', 'soft', 'clear'].includes(value?.wallLight) ? value.wallLight : defaultWallSettings.wallLight,
    wallWindows: Number.isInteger(value?.wallWindows) && value.wallWindows >= 1 && value.wallWindows <= 6 ? value.wallWindows : defaultWallSettings.wallWindows,
    wallLighting: value?.wallLighting === 'off' ? 'off' : defaultWallSettings.wallLighting,
    wallBrightness: Number.isInteger(value?.wallBrightness) && value.wallBrightness >= 20 && value.wallBrightness <= 100
      ? value.wallBrightness : defaultWallSettings.wallBrightness,
    posterTintStrength: Number.isInteger(value?.posterTintStrength) && value.posterTintStrength >= 0 && value.posterTintStrength <= 100
      ? value.posterTintStrength : defaultWallSettings.posterTintStrength,
    posterTint: typeof value?.posterTint === 'boolean' ? value.posterTint : defaultWallSettings.posterTint,
    collectionEdges: typeof value?.collectionEdges === 'boolean' ? value.collectionEdges : defaultWallSettings.collectionEdges,
    homeFiniteWall: value?.homeFiniteWall === true,
    seamDirection: ['auto','auto-reverse','vertical','horizontal'].includes(value?.seamDirection) ? value.seamDirection : 'auto',
    seamClear: value?.seamClear !== false,
    seamStyle: ['paper','white','black','frost','dots','hatch','contour','check'].includes(value?.seamStyle) ? value.seamStyle : 'paper',
    backdropLyrics: value?.backdropLyrics === true,
    backdropBlur: value?.backdropBlur === true,
    collectionTilt: typeof value?.collectionTilt === 'boolean' ? value.collectionTilt : defaultWallSettings.collectionTilt,
  };
}

export function connectWallSettings(client, apply, report = console.warn) {
  let alive = true, latest, unsubscribe, pending = Promise.resolve();
  let preview = {};
  const render = () => apply(normalizeWallSettings({ ...(latest?.value ?? defaultWallSettings), ...preview }));
  function accept(snapshot) {
    if (!alive || !snapshot?.valid || typeof snapshot.packageRevision !== 'string'
      || !Number.isSafeInteger(snapshot.revision) || (latest && snapshot.revision < latest.revision)) return;
    latest = snapshot;
    render();
  }

  const ready = client.subscribe('config.changed', accept).then(subscription => {
    if (!alive) { void subscription.close().catch(() => {}); return; }
    unsubscribe = subscription.close;
    accept(subscription.initial);
  }).catch(async () => {
    // Without the configuration grant, the local preview remains usable.
    if (alive) { try { accept(await client.request('config.get', {})); } catch {} }
  });

  return {
    ready,
    preview(values) {
      if (!alive) return;
      preview = values;
      if (latest) render();
    },
    set(key, value) {
      if (!Object.hasOwn(defaultWallSettings, key) || normalizeWallSettings({ [key]: value })[key] !== value) return pending;
      pending = pending.then(async () => {
        await ready;
        if (!alive || !latest) return;
        try {
          for (let attempt = 0; attempt < 2; attempt++) {
            const current = attempt === 0 ? latest : await client.request('config.get', {});
            if (!alive || !current?.valid) return;
            if (current.value?.[key] === value) { accept(current); return; }
            try {
              accept(await client.request('config.set', {
                packageRevision: current.packageRevision, revision: current.revision, value: { ...current.value, [key]: value },
              }));
              return;
            } catch (error) {
              if (attempt !== 0 || error?.code !== 'CONFLICT') throw error;
            }
          }
        } catch (error) {
          if (alive) { if (latest?.valid) render(); report(error); }
        }
      });
      return pending;
    },
    dispose() { alive = false; if (unsubscribe) void unsubscribe().catch(() => {}); },
  };
}
