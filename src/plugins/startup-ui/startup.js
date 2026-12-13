window.addEventListener('message', function connect(event) {
  if (event.source !== window.parent || event.data?.type !== 'mono.host.connect'
      || event.data.apiVersion !== 2 || event.ports.length !== 1) return;
  window.removeEventListener('message', connect);
  const [port] = event.ports;
  port.onmessage = ({ data }) => {
    if (data.requestId !== 'snapshot' || data.code !== 1) return;
    const primary = data.data?.appearance?.primary;
    if (typeof primary === 'string' && CSS.supports('color', primary)) {
      document.documentElement.style.setProperty('--startup-primary', primary);
    }
  };
  port.postMessage({ apiVersion: 2, requestId: 'snapshot', method: 'startup.snapshot', params: {} });
  window.addEventListener('pagehide', () => port.close(), { once: true });
});
