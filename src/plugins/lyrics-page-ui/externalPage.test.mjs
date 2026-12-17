import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('./externalPage.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { bindWindowLyrics, createWindowLyricsLifecycle } = await import('data:text/javascript,' + encodeURIComponent(outputText));

test('window lyrics entry opens only with the native grant and an active shell', async () => {
  let live = true, available = true, granted = false, opened = 0;
  const action = bindWindowLyrics(() => available, () => opened++)(async request => {
    assert.deepEqual(request.params, {});
    return request.method === 'host.describe' ? { permissions: granted ? ['playback.control'] : [] } : 12;
  }, () => live);
  assert.equal(await action({ method: 'other', params: {} }), 12);
  // The old namespace is not interpreted by this entry point.
  assert.equal(await action({ method: 'page.playback.open', params: {} }), 12);
  assert.equal(await action({ method: 'page.playback.transition.register', params: {} }), 12);
  assert.equal(opened, 0);
  assert.equal(await action({ method: 'page.lyrics.available', params: {} }), false);
  await assert.rejects(action({ method: 'page.lyrics.open', params: {} }), { code: 'PERMISSION_DENIED' });
  granted = true;
  assert.equal(await action({ method: 'page.lyrics.available', params: {} }), true);
  await assert.rejects(action({ method: 'page.lyrics.open', params: { url: 'anything' } }), { code: 'INVALID_ARGUMENT' });
  await action({ method: 'page.lyrics.open', params: {} });
  live = false;
  await assert.rejects(action({ method: 'page.lyrics.open', params: {} }), { code: 'PLUGIN_DISABLED' });
  assert.equal(opened, 1);
});
function lyricsService(initiallyOpen = false) {
  let open = initiallyOpen, transitioning = false, transitionId = 0, closeCalls = 0, finishes = 0;
  return {
    getSnapshot: () => ({ isLyricsOpen: open, isLyricsTransitioning: transitioning, transitionId }),
    begin() { open = true; transitioning = true; transitionId++; },
    close() { closeCalls++; open = false; transitioning = true; transitionId++; },
    finishLeave(id) { assert.equal(id, transitionId); finishes++; transitioning = false; },
    counters: () => [closeCalls, finishes],
  };
}

test('disabling the window shell closes the lyrics it opened and completes the pending leave once', () => {
  const lyrics = lyricsService();
  const shell = createWindowLyricsLifecycle();
  shell.open(lyrics, () => lyrics.begin());
  assert.equal(lyrics.getSnapshot().isLyricsOpen, true);
  shell.close();
  shell.close();
  assert.deepEqual(lyrics.counters(), [1, 1]);
  assert.equal(lyrics.getSnapshot().isLyricsOpen, false);
  assert.equal(lyrics.getSnapshot().isLyricsTransitioning, false);
});

test('closing a shell without a lyrics click or with an already open native surface does not touch it', () => {
  const lyrics = lyricsService(true);
  const shell = createWindowLyricsLifecycle();
  shell.close();
  shell.open(lyrics, () => {});
  shell.close();
  assert.deepEqual(lyrics.counters(), [0, 0]);
  assert.equal(lyrics.getSnapshot().isLyricsOpen, true);
});

test('two unrelated window packages use the same native lyrics, and a stale shell cannot open or close its successor', async () => {
  const lyrics = lyricsService();
  function replacement(id, allowed) {
    let current = true;
    const owner = createWindowLyricsLifecycle();
    const action = bindWindowLyrics(() => true, () => owner.open(lyrics, () => lyrics.begin()))(
      async () => ({ id, permissions: allowed ? ['playback.control'] : [] }), () => current);
    return { action, dispose() { current = false; owner.close(); } };
  }
  const first = replacement('org.example.third-party-one', true);
  const second = replacement('org.example.third-party-two', true);
  const preview = replacement('org.example.preview-without-grant', false);
  const open = { method: 'page.lyrics.open', params: {} };
  const available = { method: 'page.lyrics.available', params: {} };
  await first.action(open);
  assert.equal(lyrics.getSnapshot().isLyricsOpen, true);
  first.dispose();
  assert.equal(lyrics.getSnapshot().isLyricsOpen, false);
  assert.equal(await second.action(available), true);
  await second.action(open);
  await assert.rejects(first.action(open), { code: 'PLUGIN_DISABLED' });
  await assert.rejects(preview.action(open), { code: 'PERMISSION_DENIED' });
  first.dispose();
  assert.equal(lyrics.getSnapshot().isLyricsOpen, true);
  second.dispose();
  assert.deepEqual(lyrics.counters(), [2, 2]);
});

test('window lyrics permits only typed backdrop flags and scopes backdrop close', async () => {
  const requests=[];
  let live=true;
  const action=bindWindowLyrics(()=>true,options=>requests.push(options),()=>requests.push('backdrop closed'))(
    async()=>({permissions:['playback.control']}),()=>live);
  const open=params=>action({method:'page.lyrics.open',params});
  await open({});
  await open({showLyrics:false,blur:true,wallLyrics:false});
  await open({moveBackground:false});
  await assert.rejects(open({moveBackground:0}),{code:'INVALID_ARGUMENT'});
  await assert.rejects(open({showLyrics:false,blur:'1px'}),{code:'INVALID_ARGUMENT'});
  await assert.rejects(open({showLyrics:true,wallLyrics:true}),{code:'INVALID_ARGUMENT'});
  await action({method:'page.lyrics.background.close',params:{}});
  live=false;
  await assert.rejects(action({method:'page.lyrics.background.close',params:{}}),{code:'PLUGIN_DISABLED'});
  assert.deepEqual(requests,[{showLyrics:true,moveBackground:undefined,blur:undefined,wallLyrics:undefined},
    {showLyrics:false,moveBackground:undefined,blur:true,wallLyrics:false},
    {showLyrics:true,moveBackground:false,blur:undefined,wallLyrics:undefined},'backdrop closed']);
});


test('only current authorized home pages can register a bounded opening transition', async () => {
  let live=true, granted=false, registered;
  const action = bindWindowLyrics(()=>true,()=>assert.fail('registration is not an open'), undefined, options=>{registered=options})(
    async()=>({permissions:granted ? ['playback.control'] : []}),()=>live);
  const register=params=>action({method:'page.lyrics.transition.register',params});
  const options={kind:'home-fade',durationMs:250};
  await assert.rejects(register({open:options}),{code:'PERMISSION_DENIED'});
  granted=true;
  for(const props of [{durationMs:601},{durationMs:1.5},{kind:'arbitrary-css'},{css:'url(x)'}]) {
    await assert.rejects(register({open:{...options,...props}}),{code:'INVALID_ARGUMENT'});
  }
  await assert.rejects(register(options),{code:'INVALID_ARGUMENT'});
  await register({open:options});
  assert.deepEqual(registered,{open:options});
  const close={ ...options,durationMs:200 };
  await register({open:options,close});
  assert.deepEqual(registered,{open:options,close});
  await register({close});
  assert.deepEqual(registered,{close});
  for(const invalid of [{close:null},{open:options,close:{...close,durationMs:-1}},{close, other:true}]) {
    await assert.rejects(register(invalid),{code:'INVALID_ARGUMENT'});
  }
  live=false;
  await assert.rejects(register({open:options}),{code:'PLUGIN_DISABLED'});
});
