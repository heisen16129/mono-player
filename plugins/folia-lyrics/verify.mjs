import { chromium } from './node_modules/playwright-core/index.mjs';
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { extname } from 'node:path';

const dir = new URL('./dist/', import.meta.url);
const catalog = JSON.parse(await readFile(new URL('./styles.json', import.meta.url), 'utf8'));
const capture = process.argv.includes('--background-thumbnails');
const thumbnails = new URL('./background-thumbnails/', import.meta.url);
if (capture) await mkdir(thumbnails, { recursive: true });
const only = process.argv.find(value => value.startsWith('--mode='))?.slice(7);
const files = catalog.filter(style => (!only || only === style.mode) && (!capture || style.hasDefaultBackground)).map(style => `manifest-${style.mode}.json`);
const app = createServer(async (req, res) => {
  if (req.url.startsWith('/?')) {
    const mode = req.url.slice(2);
    if (!files.includes(`manifest-${mode}.json`)) { res.writeHead(404); return res.end(); }
    const manifest = JSON.parse(await readFile(new URL('manifest.json', dir), 'utf8'));
    const fields = manifest.configSchema?.fields;
    const config = fields && Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.default]));
    return res.end(`<iframe sandbox="allow-scripts" width="900" height="500" style="border:0"></iframe>
<script>
const frame = document.querySelector('iframe');
frame.onload = () => {
  const {port1,port2} = new MessageChannel();
  window.lyricsRequests = { subscribe: 0, snapshot: 0, describe: 0 };
  port1.onmessage = ({data}) => {
    if(!data.requestId)return;
    const lines = Array.from({length:12}, (_,i) => ({text:'此刻，听见心中的旋律 ' + i,time:i*3}));
    const snapshot = {variant:${catalog.findIndex(style => style.mode === mode)},title:'歌曲',artist:'艺术家',album:'专辑',cover:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==',currentTime:8,duration:36,isPlaying:true,activeLyricIndex:2,lyricTimeOffset:0,lines};
    const config = ${JSON.stringify(config && { ...config, [mode]: JSON.stringify({ useStyleDefaultBackground: capture || process.argv.includes('--native-background') }) }) ?? 'null'};
    const content = data.method === 'events.subscribe' && data.params.topic === 'lyrics.content.changed';
    if (content) window.lyricsRequests.subscribe++;
    if (data.method === 'lyrics.snapshot') window.lyricsRequests.snapshot++;
    if (data.method === 'host.describe') window.lyricsRequests.describe++;
    if (data.method === 'events.subscribe' && data.params.topic === 'config.changed') window.configRequested = true;
    const permissions = ['playback.read','lyrics.read','files.read','config.read','config.write','services.call','storage.files.read','storage.files.write','storage.files.delete'];
    const descriptor = { handle:'00000000-0000-4000-8000-000000000001',serviceId:'mono.file-storage-host-service',methods:Object.fromEntries(['readChunk','begin','writeChunk','commit','abort','delete'].map(name=>[name,{}])),events:{} };
    const result = data.method === 'host.describe' ? {permissions,methods:['lyrics.content.changed']} : data.method === 'services.resolve' ? descriptor : (content || data.method === 'lyrics.snapshot') ? snapshot : data.method === 'events.subscribe' && config
      ? {value:config, revision:0, packageRevision:'fixture'} : null;
    port1.postMessage({requestId:data.requestId,code:1,message:'OK',data:result});
  };
  frame.contentWindow.postMessage({type:'mono.host.connect',apiVersion:2},'*',[port2]);
};
frame.src='/plugin/index.html';
</script>`);
  }
  const name = req.url.slice('/plugin/'.length);
  try {
    const body = await readFile(new URL(name, dir));
    const base = 'http://127.0.0.1:' + app.address().port + '/plugin/';
    res.writeHead(200, {'Content-Type':{'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'}[extname(name)] ?? 'application/octet-stream',
      'Access-Control-Allow-Origin':'*','Content-Security-Policy':`sandbox allow-scripts; default-src 'none'; script-src ${base}; style-src ${base} 'unsafe-inline'; img-src ${base} data:; font-src ${base}; connect-src ${base}; worker-src 'none'`});
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(done => app.listen(0, '127.0.0.1', done));
let browser;
try {
  browser = await chromium.launch({channel:'msedge', headless:true});
  for (const file of files) {
    const mode = file.slice(9,-5);
    const page = await browser.newPage({locale:'zh-CN'});
    const errors = [];
    page.on('pageerror',error => errors.push(error.message));
    page.on('console', message => {
      if (mode === 'tempera' && /\[Tempera\]/.test(message.text())) errors.push(message.text());
    });
    await page.goto('http://127.0.0.1:'+app.address().port+'/?'+mode);
    const root = page.frameLocator('iframe').locator('#app');
    try { await root.locator(':scope > :not(.stage-status)').first().waitFor({state:'attached',timeout:4000}); }
    catch { errors.push((await root.textContent().catch(()=>'')) || 'No rendered stage'); }
    if (mode !== 'still') {
      try { await page.waitForFunction(() => window.configRequested, undefined, { timeout: 4000 }); }
      catch { errors.push('Animation settings subscription missing'); }
    }
    if (process.argv.includes('--verify-requests')) {
      await page.waitForTimeout(850);
      const count = await page.evaluate(() => window.lyricsRequests);
      if (!count || count.subscribe !== 1 || count.snapshot !== 0 || count.describe !== 1) {
        errors.push('Unexpected lyrics requests: ' + JSON.stringify(count));
      }
    }
    if (mode === 'tempera') {
      try { await root.locator('[aria-hidden="true"] > canvas').first().waitFor({state:'visible',timeout:10000}); }
      catch { errors.push('Tempera Pixi canvas not drawn'); }
    }
    if (await root.getByText(/^(动感效果鼓轨|Beat This! 节拍分析)$/).count()) {
      errors.push('Manual analysis controls are visible in the lyrics renderer');
    }
    if (capture && !errors.length) {
      await page.setViewportSize({ width: 360, height: 216 });
      await page.locator('iframe').evaluate(frame => { frame.width = '320'; frame.height = '192'; });
      await root.locator(':scope > :not(.stage-status)').first().waitFor({ state: 'visible' });
      await page.locator('iframe').screenshot({ path: fileURLToPath(new URL(mode + '.jpg', thumbnails)), quality: 82 });
    }
    if (errors.length) process.exitCode = 1;
    console.log(mode, errors.length ? errors.join(' | ') : 'mounted');
    await page.close();
  }
} finally {
  await browser?.close();
  app.close();
}


