import type { Context } from '@deepseek-ai/cordis';
import type {} from '../playback';
import { createTrackUpdates } from '../../models/trackUpdates';

export function registerCoverUpdates(ctx: Context) {
  const updates = createTrackUpdates();
  ctx.effect(() => () => updates.dispose());
  ctx.inject(['mono.playback'], child => {
    child.effect(() => {
      let active = true, stop: (() => void) | undefined;
      void child['mono.playback'].on('coverChanged', event => {
        if (active) updates.publish({ path: event.path, patch: {
          artwork: event.artwork, associatedArtwork: event.associatedArtwork, coverVersion: event.coverVersion,
        } });
      }).then(release => { if (active) stop = release; else release(); }).catch(error => { if (active) console.warn('Cover subscription failed', error); });
      return () => { active = false; stop?.(); };
    });
  });
  return updates.subscribe;
}
