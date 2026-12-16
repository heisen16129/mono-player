import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const result = await build({ entryPoints: [new URL('./ui/album-wall.js', import.meta.url).pathname.replace(/^\/(?=[A-Z]:)/i, '')],
  bundle: true, format: 'esm', write: false, platform: 'browser' });
const { createAlbumWall, findCoverSpots, mosaicPlacement, shardPlacement } =
  await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64'));

test('single-cover albums share one canonical artwork owner, including missing art', () => {
  const album = { artwork: 'mono:cover-A', artId: 9 };
  const a = { artwork: 'mono:cover-A', artId: 1 }, b = { artId: 2 };
  const wall = createAlbumWall();
  wall.setTracks([a, b], album);
  assert.equal(wall.artworkFor(a), album);
  assert.equal(wall.artworkFor(b), album);
  const left = mosaicPlacement({ x: 80, y: 120 }, { column: 0, row: 0 });
  const right = mosaicPlacement({ x: 400, y: 120 }, { column: 0, row: 0 });
  assert.equal(left.x + 80, right.x + 400);
  assert.equal(left.y, right.y);
});
test('with distinct covers, repetitions use the first artwork owner; shard bounds are clamped', () => {
  const album = { artwork: 'mono:cover-A', artId: 1 };
  const a = { artwork: 'mono:cover-A', artId: 2 }, b = { artwork: 'mono:cover-B', artId: 3 };
  const duplicate = { artwork: 'mono:cover-B', artId: 4 };
  const wall = createAlbumWall();
  wall.setTracks([a, b, duplicate], album);
  assert.equal(wall.artworkFor(a), album);
  assert.equal(wall.artworkFor(b), b);
  assert.equal(wall.artworkFor(duplicate), b);
  const rect = { width: 260, height: 80 };
  const shard = shardPlacement([{x: .05, y: .9}], 'track-4', rect);
  assert.deepEqual(shard, shardPlacement([{x: .05, y: .9}], 'track-4', rect));
  assert.ok(shard.size >= 2 * rect.width && shard.size <= 3.5 * rect.width);
  assert.ok(shard.x <= 0 && shard.x + shard.size >= rect.width);
  assert.ok(shard.y <= 0 && shard.y + shard.size >= rect.height);
});
test('pixel gradients find detailed crops and blank art falls back near the center', () => {
  const side = 50, pixels = new Uint8ClampedArray(side * side * 4);
  assert.deepEqual(findCoverSpots(pixels, side, 1), [{ x: .5, y: .5 }]);
  for (let y = 5; y < 18; y++) for (let x = 31; x < 41; x++) pixels[(y * side + x) * 4] = x % 3 ? 0 : 255;
  const [hot] = findCoverSpots(pixels, side);
  assert.ok(hot.x > .5 && hot.y < .5);
});
test('Chrome cover flight holds artwork, lands on a rotated poster, and returns to the wall', {
  skip: !process.env.MONO_TEST_BROWSER,
}, async () => {
  const { createServer } = await import('node:http');
  const { spawn } = await import('node:child_process');
  const { mkdtemp } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const profile = await mkdtemp(join(tmpdir(), 'mono-album-flight-'));
  const cover = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="coral"/></svg>');
  const body = '<!doctype html><section id="source" style="position:absolute;left:25px;top:25px;width:120px;height:120px;"><img src="' + cover + '"></section>'
    + '<figure id="poster" style="position:absolute;left:400px;top:80px;width:180px;height:180px;transform:rotate(12deg)"><img src="' + cover + '"></figure>'
    + '<script type="module">import { createAlbumCoverFlight, measureCoverQuad } from "/module.js";'
    + '(' + (async () => {
      const src = document.querySelector('#source'), poster = document.querySelector('#poster');
      const check = (condition, message) => { if (!condition) throw Error(message); };
      const until = async (fn, message) => {
        for (let i = 0; i < 100; i++) {
          if (fn()) return;
          await new Promise(resolve => setTimeout(resolve, 22));
        }
        throw Error(message);
      };
      try {
        await until(() => poster.querySelector('img').naturalWidth && src.querySelector('img').naturalWidth, 'sample images failed');
        const quad = measureCoverQuad(poster);
        check(quad && Math.abs(quad.angle - Math.PI / 15) < .01, 'poster rotation was not measured');
        const flight = createAlbumCoverFlight();
        flight.capture(src, 'album', 'slot');
        flight.enter(poster, 'album');
        check(poster.classList.contains('mono-bravais-flight-target'), 'poster not held until landing');
        const forward = document.querySelector('[data-bravais-cover-flight=forward]');
        check(forward?.querySelector('canvas')?.width === 120, 'missing canvas snapshot');
        const origin = forward.style.transform;
        src.style.visibility = 'hidden';
        await until(() => forward.isConnected && forward.style.transform !== origin, 'forward did not interpolate');
        await until(() => !forward.isConnected, 'forward did not settle');
        check(!poster.classList.contains('mono-bravais-flight-target'), 'poster stayed hidden');
        flight.leave(poster, 'album');
        let slot;
        flight.restore((key, rememberedSlot) => { slot = rememberedSlot; return key === 'album' ? src : null; }, 'album');
        const reverse = document.querySelector('[data-bravais-cover-flight=back]');
        check(reverse?.querySelector('canvas')?.width === 120, 'return did not snapshot the poster');
        src.style.visibility = 'visible';
        await until(() => !reverse.isConnected, 'return did not settle');
        check(slot === 'slot', 'return lost the original slot');
        console.log('flight passed');
        void fetch('/result', { method: 'POST', body: 'pass' });
      } catch (error) { void fetch('/result', { method: 'POST', body: error.message }); }
    }).toString() + ')()</script>';
  let report;
  const resultPromise = new Promise(resolve => { report = resolve; });
  const server = createServer((req, res) => {
    if (req.url === '/module.js') { res.writeHead(200, { 'content-type': 'text/javascript' }).end(result.outputFiles[0].contents); return; }
    if (req.url === '/result') {
      let status = '';
      req.on('data', chunk => { status += chunk.toString(); });
      req.on('end', () => { res.writeHead(204).end(); report(status); });
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' }).end(body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const proc = spawn(process.env.MONO_TEST_BROWSER, ['--headless', '--disable-gpu', '--disable-background-networking',
    '--no-first-run', '--user-data-dir=' + profile, 'http://127.0.0.1:' + server.address().port], { windowsHide: true, stdio: 'ignore' });
  let timer;
  try {
    const exited = new Promise((_, reject) => {
      proc.on('exit', code => reject(Error('Chrome exited: ' + code)));
      proc.on('error', reject);
    });
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Chrome timed out')), 12000); });
    assert.equal(await Promise.race([resultPromise, exited, timeout]), 'pass');
  } finally {
    clearTimeout(timer);
    server.close();
    if (proc.exitCode === null) proc.kill();
    // Chrome may still have profile files open when the smoke test exits.
  }
});