// The gear stays inside Folia's rail. Mono only receives a native action and
// an entry-availability flag, never per-frame positions or transforms.
export function connectMonoSettings(button, client, fallback, report) {
  const setLabel = label => { button.title = label; button.setAttribute('aria-label', label); };
  let supported, railVisible = false, inView = false, sent, busy = false, stopped = false, opening = false;
  const observer = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting && entry.intersectionRatio >= .95;
    void sync();
  }, { threshold: [.95] });
  observer.observe(button);
  async function sync() {
    const visible = railVisible && inView;
    if (busy || stopped || supported === false || visible === sent) return;
    sent = visible; busy = true;
    try {
      supported = (await client.request('page.settings.entry', { visible })) === true;
      if (!stopped && supported) setLabel('Mono 设置');
    } catch {
      // Preview and older hosts don't offer the whole-window action.
      supported = false;
    } finally {
      busy = false;
      if (supported && sent !== (railVisible && inView)) void sync();
    }
  }
  return {
    setRailVisible(value) { railVisible = value; void sync(); },
    async open() {
      if (opening || stopped) return;
      if (supported === false) { fallback(); return; }
      opening = true;
      try { await client.request('page.settings.open', {}); }
      catch (error) {
        if (stopped) return;
        if (['NOT_FOUND', 'UNSUPPORTED', 'METHOD_NOT_FOUND'].includes(error?.code)) fallback();
        else report(error);
      } finally { opening = false; }
    },
    dispose() { stopped = true; observer.disconnect(); },
  };
}
