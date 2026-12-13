// Adapter for the MIT-licensed dsh-startup-screen animation (see LICENSE).
window.addEventListener('message', function connect(event) {
  if (event.source !== window.parent || event.data?.type !== 'mono.host.connect'
      || event.data.apiVersion !== 2 || event.ports.length !== 1) return;
  window.removeEventListener('message', connect);
  const [port] = event.ports;
  const request = (requestId, method, params = {}) =>
    port.postMessage({ apiVersion: 2, requestId, method, params });
  let completed = false;
  const finish = () => {
    if (completed) return;
    completed = true;
    request('complete', 'startup.complete');
  };
  window.addEventListener('dsh-startup:done', finish, { once: true });
  window.addEventListener('pagehide', () => port.close(), { once: true });
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      window.__DSH_STARTUP_API__?.skip();
    }
  });

  port.onmessage = ({ data }) => {
    if (data.type === 'mono.startup.confirm' && data.apiVersion === 2) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
      return;
    }
    if (data.requestId !== 'snapshot') return;
    if (data.code !== 1) { finish(); return; }
    if (document.querySelector('script[data-mono-animation]')) return;
    window.__DSH_STARTUP__ = {
      mode: 'always',
      requireInteraction: data.data.interactive === true,
      allowSkip: false,
      sound: false,
      voice: false,
      voiceSource: 'tts',
      glass: false,
      identity: 'MONO LISTENER',
      identityId: 'MONO',
      brand1: 'MONO',
      brand2: 'MUSIC LIBRARY',
      brand3a: 'MONO',
      brand3b: 'PLAYER',
      welcomeBox: 'MONO PLAYER',
      footer: 'MONO',
    };
    const animation = document.createElement('script');
    animation.src = 'splash.js';
    animation.dataset.monoAnimation = '';
    window.addEventListener('error', event => {
      if (event.filename === animation.src) finish();
    });
    animation.addEventListener('load', () => {
      if (!window.__DSH_STARTUP_API__) finish();
    }, { once: true });
    animation.addEventListener('error', finish, { once: true });
    document.head.appendChild(animation);
  };
  request('snapshot', 'startup.snapshot', { interactive: true });
});
