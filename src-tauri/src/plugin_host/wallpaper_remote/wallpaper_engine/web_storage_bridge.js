// Evaluated before author scripts, only within the temporary wallpaper origin.
function restoreWallpaperStorage(session, initial) {
  try {
    const storage = window.localStorage;
    const proto = Storage.prototype;
    const get = proto.getItem, set = proto.setItem, remove = proto.removeItem, clear = proto.clear, keyAt = proto.key;
    const send = window.fetch.bind(window);
    const endpoint = '/' + session + '/.mono-wallpaper-state';
    const shouldKeep = key => key.length <= 256
      && !/password|secret|credential|accesstoken|access_token|refresh_token|api_key|apikey/i.test(key);
    for (const [key, value] of Object.entries(initial.items)) set.call(storage, key, value);
    let sequence = initial.sequence;
    let latest = JSON.stringify(initial.items);
    let timer = 0;
    function flush() {
      clearTimeout(timer);
      timer = 0;
      try {
        const items = Object.create(null);
        for (let index = 0; index < storage.length && index < 96; index++) {
          const key = keyAt.call(storage, index);
          const value = key == null ? null : get.call(storage, key);
          if (key != null && value != null && shouldKeep(key)) items[key] = value;
        }
        const snapshot = JSON.stringify(items);
        if (snapshot === latest) return;
        const body = JSON.stringify({ sequence: ++sequence, items });
        if (new TextEncoder().encode(body).byteLength > 48 * 1024) return;
        latest = snapshot;
        void send(endpoint, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body, keepalive: true, credentials: 'omit',
        }).then(response => {
          if (!response.ok && latest === snapshot) latest = '';
        }, () => {
          if (latest === snapshot) latest = '';
        });
      } catch {}
    }
    function changed(target) {
      if (target === storage && !timer) timer = setTimeout(flush, 70);
    }
    proto.setItem = function(...args) { const result = set.apply(this, args); changed(this); return result; };
    proto.removeItem = function(...args) { const result = remove.apply(this, args); changed(this); return result; };
    proto.clear = function(...args) { const result = clear.apply(this, args); changed(this); return result; };
    // Also catch direct property assignments and flush on frame removal.
    const poll = setInterval(flush, 1000);
    addEventListener('pagehide', event => { flush(); if (!event.persisted) clearInterval(poll); });
    addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  } catch {}
}
