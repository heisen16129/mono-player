import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const bundle = await build({
  stdin: { resolveDir: fileURLToPath(new URL('./', import.meta.url)), contents:
    "export {PlaylistManager} from '../src/player/manager.ts'; export {resolvePlayerStatus,updateDeviceStatusCache} from '../src/handlers/playlist.ts';" },
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const api = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

test('next track resets progress before asynchronous preparation', async () => {
  globalThis.songloft = { log: { info() {}, warn() {}, error() {} } };
  const manager = new api.PlaylistManager('account', 'device', {}, {
    getConfig: async () => { throw Error('fixture stops before device IO'); },
  });
  manager.songs = [{ id: 1, title: 'A', duration: 200 }, { id: 2, title: 'B', duration: 220 }];
  manager.currentIndex = 0;manager.state = 'playing';manager.playStartTimeMs = Date.now() - 90000;
  const next = manager.next();
  assert.equal(manager.currentIndex, 1);assert.equal(manager.getPosition(), 0);
  assert.equal(manager.getPlaybackRevision(), 1);
  await assert.rejects(next, /fixture stops/);
});

test('status for a new playback does not reuse previous-song cached progress', async () => {
  api.updateDeviceStatusCache('progress-test', 'device', {
    playbackRevision: 1, state: 'playing', position: 90, duration: 200, volume: 50,
  });
  const manager = {
    getStatus: () => ({ state: 'idle', position: 0, duration: 220, current_song: { id: 2 } }),
    getPlaybackRevision: () => 2, getStreamSeekOffsetSec: () => 0, getPlaybackSpeed: () => 1,
  };
  const status = await api.resolvePlayerStatus({ getOrCreate: async () => manager }, {
    getPlayerStatus() { throw Error('Previous device progress must not be requested'); },
  }, 'progress-test', 'device');
  assert.equal(status.current_song.id, 2);assert.equal(status.position, 0);
});
