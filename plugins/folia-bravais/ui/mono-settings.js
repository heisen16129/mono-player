// Mono receives the active surface's entry availability, never its position.
export function connectMonoSettings(button, client, fallback, report, latticeGear) {
  const setLabel = label => {
    for (const control of [button,latticeGear]) {
      control.title = label; control.setAttribute('aria-label',label);
    }
  };
  let supported, railVisible = false, latticeVisible = false, sent, busy = false, stopped = false, opening = false;
  const inView = new Map();
  const entryVisible = () => latticeVisible ? inView.get(latticeGear) === true : railVisible && inView.get(button) === true;
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) inView.set(entry.target,entry.isIntersecting && entry.intersectionRatio >= .95);
    void sync();
  }, { threshold: [.95] });
  observer.observe(button);
  observer.observe(latticeGear);
  async function sync() {
    const visible = entryVisible();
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
      if (supported && sent !== entryVisible()) void sync();
    }
  }
  return {
    setRailVisible(value) { railVisible = value; void sync(); },
    setLatticeVisible(value) {
      latticeVisible = value;
      if (value) {
        const box = latticeGear.getBoundingClientRect(), viewport = document.documentElement;
        inView.set(latticeGear,box.width > 0 && box.height > 0 && box.left >= 0 && box.top >= 0 &&
          box.right <= viewport.clientWidth && box.bottom <= viewport.clientHeight);
      }
      void sync();
    },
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
