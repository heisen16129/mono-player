import { connectPageHost } from '../../../src/plugin-host/isolated-page/connect';
import { connectTheme } from './theme.mjs';
import { connectionConfig, connectionState } from './connection.mjs';
const $ = id => document.getElementById(id);
const connecting = connectPageHost();
let resizeObserver,stopTheme;
function applyAppearance(theme) {
  if(!active)return;
  for(const [name,value] of Object.entries(theme.properties))document.documentElement.style.setProperty(name,value);
  document.documentElement.style.colorScheme=theme.colorScheme;
}
let client, runtime, connection, active = true, busy = false, generation = 0;
const manager = 'mono.plugin-manager-host-service', service = 'org.mono.mcp.control';
function buttons() {
  const running = runtime?.instance?.state === 'running';
  $('start').disabled = busy || !runtime || !!runtime.instance;
  $('stop').disabled = busy || !runtime?.instance;
  $('restart').disabled = busy || !running;
  $('refresh').disabled = busy || !client;
  $('copy').disabled = !connection;
}
function showCapabilities(items) {
  $('capabilities').replaceChildren();
  const tools = items.filter(item => item.kind === 'tools').length;
  $('capability-title').textContent = `可用能力 · ${tools} 个工具 · ${items.length - tools} 个资源`;
  for (const item of items) {
    const details = document.createElement('details'), title = document.createElement('summary'), description = document.createElement('p');
    title.textContent = item.entry.title || item.entry.name;
    description.textContent = `${item.entry.name} · ${item.entry.description}`;
    details.append(title, description); $('capabilities').append(details);
  }
}
async function refresh() {
  const request = ++generation;
  const [next, config] = await Promise.all([client.gateway.call(manager, 'ownRuntime', {}), client.request('config.get', {})]);
  if (!active || request !== generation) return;
  runtime = next;
  let status;
  if (runtime.instance?.state === 'running') {
    status = { ...await client.gateway.call(service, 'status', {}), ...await client.gateway.call(service, 'connection', {}) };
    const capabilities = await client.gateway.call(service, 'capabilities', {}, { timeoutMs: 30000 });
    if (!active || request !== generation) return;
    showCapabilities(capabilities);
  } else showCapabilities([]);
  connection = connectionState(config.value, status);
  $('status').textContent = status?.running ? '运行中' : runtime.instance ? '正在释放资源' : '已停止';
  $('endpoint').textContent = connection.endpoint;
  $('config').textContent = connectionConfig(connection.endpoint, connection.token);
  buttons();
}
async function action(operation) {
  if (busy || !client) return;
  busy = true; buttons(); $('error').hidden = true;
  try {
    if (operation !== 'refresh') {
      await refresh();
      const identity = { pluginId: runtime.pluginId, revision: runtime.revision };
      if (runtime.instance && operation !== 'start') {
        if (!await client.gateway.call(manager, 'stopBackground', { ...identity, instanceId: runtime.instance.instanceId }, { timeoutMs: 30000 })) throw Error('后台正在释放资源，请稍后刷新再启动。');
      }
      if (operation !== 'stop') await client.gateway.call(manager, 'startBackground', identity, { timeoutMs: 30000 });
    }
    await refresh();
  } catch (error) {
    if (active) { $('error').textContent = error.message || String(error); $('error').hidden = false; }
  } finally { if (active) { busy = false; buttons(); } }
}
for (const name of ['start', 'stop', 'restart', 'refresh']) $(name).addEventListener('click', () => { void action(name); });
$('copy').addEventListener('click', async () => {
  const text = connectionConfig(connection.endpoint, connection.token, true);
  try { await navigator.clipboard.writeText(text); $('feedback').textContent = '已复制连接配置。'; }
  catch {
    const field = $('manual-copy'); field.value = text; field.hidden = false; field.focus(); field.select();
    $('feedback').textContent = '自动复制不可用，请按 Ctrl+C 复制下方完整配置（包含令牌）。';
  }
});
$('manual-copy').addEventListener('blur', () => { $('manual-copy').value = ''; $('manual-copy').hidden = true; });
window.addEventListener('pagehide', () => { active = false; generation++; connection = undefined; resizeObserver?.disconnect(); void stopTheme?.().catch(()=>{}); client?.close(); }, { once: true });
void connecting.then(async value => { client = value; if (!active) { client.close(); return; } stopTheme=await connectTheme(client,applyAppearance); if(!active){await stopTheme();return;}
  resizeObserver=new ResizeObserver(()=>{const height=Math.ceil($('panel').getBoundingClientRect().height);void client.request('page.resize',{height}).catch(()=>{});});
  resizeObserver.observe($('panel'));
  void client.request('page.presented', {}).catch(error => console.warn('Plugin presentation unavailable', error));
  await action('refresh'); }).catch(error => {
  if (active) { $('error').textContent = error.message || String(error); $('error').hidden = false; }
});
