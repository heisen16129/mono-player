import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const bundle = await build({
  stdin: { resolveDir: fileURLToPath(new URL('./', import.meta.url)), contents:
    "export {PlaylistManager} from '../src/player/manager.ts'; export {resolvePlayerStatus,updateDeviceStatusCache,registerPlaylistHandlers} from '../src/handlers/playlist.ts';" },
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

let fixtureId = 0;
function startupFixture(t, { seek = 0, speed = 1 } = {}) {
  let now = 100000;
  t.mock.method(Date, 'now', () => now);
  globalThis.songloft = { log: { info() {}, warn() {}, error() {} } };
  const account = `startup-${++fixtureId}`;
  const manager = new api.PlaylistManager(account, 'device', {}, {});
  manager.songs = [{ id: 1, title: 'Song', duration: 210, type: 'local' }];
  manager.currentIndex = 0;manager.state = 'playing';manager.playbackRevision = 1;
  manager.streamSeekOffsetSec = seek;manager.playbackSpeed = speed;
  manager.playStartTimeMs = now - ((seek + 9) / speed) * 1000;
  const anchors = [];
  manager.resetAutoNextTimer = position => {
    anchors.push(position);
    manager.playStartTimeMs = now - (position / speed) * 1000;
  };
  const device = { status: 2, position: 0, duration: (210 - seek) / speed, fail: false };
  const handlers = new Map();
  api.registerPlaylistHandlers({ get() {}, post(path, handler) { handlers.set(path, handler); } },
    { getOrCreate: async () => manager }, {}, {});
  let reads = 0;
  return {
    manager, device, anchors,
    get reads() { return reads; },
    toggle: () => handlers.get('/player/toggle')({ body: JSON.stringify({ account_id: account, device_id: 'device' }), query: '' }),
    advance(ms) { now += ms; },
    cache(data) { api.updateDeviceStatusCache(account, 'device', { playbackRevision: manager.playbackRevision, ...data }); },
    read: () => api.resolvePlayerStatus({ getOrCreate: async () => manager }, {
      async getPlayerStatus() {
        reads++;
        if (device.fail) throw Error('Device status unavailable');
        return { data: { info: JSON.stringify({ status: device.status, volume: 50,
          play_song_detail: { position: device.position * 1000, duration: device.duration * 1000,
            ...(device.title ? { title: device.title } : {}) } }) } };
      },
    }, account, 'device'),
  };
}

for (const status of [0, 1, 2]) {
  test(`accepted playback with device status ${status} and no progress stays at the start`, async t => {
    const f = startupFixture(t);f.device.status = status;
    const sample = await f.read();
    assert.equal(sample.position, 0);
    assert.equal(sample.progress_confirmed, false);
    f.advance(3000);
    assert.equal((await f.read()).position, 0);
    assert.deepEqual(f.anchors, []);
  });
}

test('a failed device read cannot turn the local command clock into confirmed progress', async t => {
  const f = startupFixture(t);f.device.fail = true;
  const sample = await f.read();
  assert.equal(sample.position, 0);assert.equal(sample.progress_confirmed, false);
});

test('real device progress starts the display and calibrates the clock; the next song waits again', async t => {
  const f = startupFixture(t);f.device.status = 1;
  await f.read();
  f.advance(5000);f.device.position = 2;
  const sample = await f.read();
  assert.equal(sample.position, 2);assert.equal(sample.progress_confirmed, true);
  assert.deepEqual(f.anchors, [2]);
  f.advance(2000);
  assert.equal((await f.read()).position, 4);
  f.manager.playbackRevision++;f.manager.playStartTimeMs -= 9000;
  const next = await f.read();
  assert.equal(next.position, 0);assert.equal(next.progress_confirmed, false);
});

test('resuming holds the paused position until the device advances past it', async t => {
  const f = startupFixture(t);
  f.cache({ state: 'playing', position: 60, playbackConfirmed: false });
  f.advance(2000);
  assert.equal((await f.read()).position, 60);
  f.advance(5000);f.device.status = 1;f.device.position = 60;
  const waiting = await f.read();
  assert.equal(waiting.position, 60);assert.equal(waiting.progress_confirmed, false);
  f.advance(5000);f.device.position = 62;
  const playing = await f.read();
  assert.equal(playing.position, 62);assert.equal(playing.progress_confirmed, true);
});

test('native resume ends buffering on a fresh playing sample at the paused position', async t => {
  const f = startupFixture(t);
  f.cache({ state: 'paused', position: 60, playbackConfirmed: true });
  f.manager.state = 'paused';
  f.manager.resumePlayback = async () => {
    f.manager.state = 'playing';f.manager.playStartTimeMs = Date.now() - 60000;
    return true;
  };
  f.device.status = 1;f.device.position = 60;
  await f.toggle();
  assert.equal((await f.read()).progress_confirmed, false, 'command acknowledgement is not playback confirmation');
  f.advance(1000);
  const playing = await f.read();
  assert.equal(playing.progress_confirmed, true);
  assert.equal(playing.position, 60);
  assert.deepEqual(f.anchors, [60]);
});

test('resuming by re-pushing a new stream still waits for real stream progress', async t => {
  const f = startupFixture(t);
  f.cache({ state: 'paused', position: 60, playbackConfirmed: true });
  f.manager.state = 'paused';
  f.manager.resumePlayback = async () => {
    f.manager.playbackRevision++;f.manager.streamSeekOffsetSec = 60;
    f.manager.state = 'playing';f.manager.playStartTimeMs = Date.now() - 60000;
    return true;
  };
  f.device.status = 1;f.device.duration = 150;
  await f.toggle();
  assert.equal((await f.read()).progress_confirmed, false);
  f.advance(1000);
  assert.equal((await f.read()).progress_confirmed, false);
  f.advance(1000);f.device.position = 1;
  assert.equal((await f.read()).progress_confirmed, true);
});

test('native resume does not accept an acknowledgement, failed read, or paused device as playback', async t => {
  const f = startupFixture(t);
  f.cache({ state: 'paused', position: 60, playbackConfirmed: true });
  f.manager.state = 'paused';
  f.manager.resumePlayback = async () => {
    f.manager.state = 'playing';f.manager.playStartTimeMs = Date.now() - 60000;
    return true;
  };
  await f.toggle();
  for (const status of [0, 2, 1]) {
    f.advance(1000);f.device.status = status;f.device.position = 60;f.device.fail = status === 1;
    assert.equal((await f.read()).progress_confirmed, false);
  }
  f.advance(1000);f.device.fail = false;
  assert.equal((await f.read()).progress_confirmed, true);
});

test('native resume confirms the existing seeked, sped-up stream using a shared physical probe', async t => {
  const f = startupFixture(t, { seek: 30, speed: 2 });
  f.cache({ state: 'paused', position: 60, playbackConfirmed: true });
  f.manager.state = 'paused';
  f.manager.resumePlayback = async () => {
    f.manager.state = 'playing';f.manager.playStartTimeMs = Date.now() - 30000;
    return true;
  };
  await f.toggle();
  f.cache({ state: 'playing', position: 15, positionFromDevice: true, streamDuration: 90 });
  const sample = await f.read();
  assert.equal(sample.progress_confirmed, true);assert.equal(sample.position, 60);
  assert.deepEqual(f.anchors, [60]);assert.equal(f.reads, 0);
});

test('pending playback checks the device after one second; confirmed playback keeps its four-second cache', async t => {
  const f = startupFixture(t);f.device.status = 1;
  await f.read();assert.equal(f.reads, 1);
  f.advance(500);await f.read();assert.equal(f.reads, 1);
  f.advance(500);f.device.position = 1;
  assert.equal((await f.read()).progress_confirmed, true);
  assert.equal(f.reads, 2);
  f.advance(3000);await f.read();assert.equal(f.reads, 2);
  f.advance(1000);await f.read();assert.equal(f.reads, 3);
});

test('seek and speed use the song position when confirming real stream progress', async t => {
  const f = startupFixture(t, { seek: 90, speed: 2 });f.device.status = 1;
  const waiting = await f.read();
  assert.equal(waiting.position, 90);assert.equal(waiting.progress_confirmed, false);
  f.advance(5000);f.device.position = 1;
  const playing = await f.read();
  assert.equal(playing.position, 92);assert.equal(playing.progress_confirmed, true);
  assert.deepEqual(f.anchors, [92]);
});

test('volume changes do not discard an already confirmed playback', async t => {
  const f = startupFixture(t);f.device.status = 1;f.device.position = 2;
  assert.equal((await f.read()).progress_confirmed, true);
  f.cache({ volume: 70, lockVolume: true });
  const sample = await f.read();
  assert.equal(sample.progress_confirmed, true);assert.equal(sample.volume, 70);
});

test('a physical probe can confirm playback without replacing the requested start position', async t => {
  const f = startupFixture(t);
  await f.read();
  f.cache({ state: 'playing', position: 2, positionFromDevice: true });
  const sample = await f.read();
  assert.equal(sample.progress_confirmed, true);assert.equal(sample.position, 2);
  assert.deepEqual(f.anchors, [2]);
});

test('native speaker playback does not calibrate the local song clock', async t => {
  const f = startupFixture(t);f.device.status = 1;f.device.position = 3;f.device.title = 'Other song';
  const sample = await f.read();
  assert.equal(sample.current_song, null);assert.equal(sample.external_media.title, 'Other song');
  assert.equal(sample.position, 3);assert.equal(sample.progress_confirmed, true);
  assert.deepEqual(f.anchors, []);
});

test('opening near the song end keeps the existing protection against resetting auto-next', async t => {
  const f = startupFixture(t);f.manager.playStartTimeMs -= 196000;
  f.device.status = 1;f.device.position = 2;
  assert.equal((await f.read()).progress_confirmed, true);
  assert.deepEqual(f.anchors, []);
});
