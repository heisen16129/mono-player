import { connectPageHost } from '../../../src/plugin-host/isolated-page/connect';
import { createRemoteServices } from '../../../src/plugins/remote-client/services';

// The Folia window controls the existing Mono player; it never opens an audio element.
export async function connectPlayback() {
  if (window.parent === window) return;
  const transport = document.querySelector('.transport');
  const status = document.querySelector('#status');
  let remote;
  let client;
  let subscription;
  let disposed = false;
  const close = () => {
    disposed = true;
    void subscription?.close().catch(() => {});
    void remote?.close().catch(() => {});
    client?.close();
  };
  window.addEventListener('pagehide', close, { once: true });
  try {
    client = await connectPageHost();
    if (disposed) { client.close(); return; }
    remote = await createRemoteServices(client).resolve('mono.playback-host-service');
    if (disposed) { await remote.close(); return; }
    transport.replaceChildren();
    let playing = false;
    const controls = [
      ['上一曲', 'Ⅰ◀', () => remote.call('previous', {})],
      ['播放或暂停', '▶', () => remote.call(playing ? 'pause' : 'resume', playing ? { fade: false } : {})],
      ['下一曲', '▶Ⅰ', () => remote.call('next', {})],
    ];
    const buttons = controls.map(([label, text, action]) => {
      const button = document.createElement('button');
      button.textContent = text;
      button.setAttribute('aria-label', label);
      button.onclick = async () => {
        button.disabled = true;
        try { await action(); }
        catch (error) { status.textContent = `播放操作失败：${error.message}`; }
        finally { button.disabled = false; }
      };
      transport.append(button);
      return button;
    });
    const time = document.createElement('span');
    transport.append(time);
    const update = state => {
      playing = state.isPlaying;
      buttons[1].textContent = playing ? 'Ⅱ' : '▶';
      const seconds = Math.max(0, Math.floor(state.position));
      time.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    };
    subscription = await remote.subscribe('state', update);
    if (disposed) { await subscription.close(); return; }
    update(await remote.call('readState', {}));
    status.textContent = 'Folia · Mono 播放已连接 · 封面墙仍为占位';
  } catch (error) {
    status.textContent = `播放连接失败：${error.message}`;
    close();
  }
}
