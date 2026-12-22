/** A private DOM tree per mount: element lookup, keys, CSS and effects never target the host document. */
export function createWallScope(root: ShadowRoot, body: HTMLElement) {
  const platform = body.ownerDocument;
  const view = platform.defaultView!;
  const lifetime = new AbortController();
  const timeouts = new Set<number>(), intervals = new Set<number>(), frames = new Set<number>();
  const observers = new Set<{ disconnect(): void }>();
  const document = {
    body, documentElement: body, fonts: platform.fonts,
    get activeElement() { return root.activeElement; },
    getElementById: (id: string) => root.getElementById(id),
    querySelector: (selector: string) => root.querySelector(selector),
    querySelectorAll: (selector: string) => root.querySelectorAll(selector),
    createComment: platform.createComment.bind(platform),
    createDocumentFragment: platform.createDocumentFragment.bind(platform),
    createElement: platform.createElement.bind(platform),
    createElementNS: platform.createElementNS.bind(platform),
    addEventListener(type: string, listener: EventListener, options?: boolean | AddEventListenerOptions) {
      root.addEventListener(type, listener, { ...(typeof options === 'boolean' ? { capture: options } : options), signal: lifetime.signal });
    },
    removeEventListener: root.removeEventListener.bind(root),
  };
  return {
    document,
    window: { get devicePixelRatio() { return view.devicePixelRatio; } },
    viewport: { get width() { return body.clientWidth; }, get height() { return body.clientHeight; } },
    requestAnimationFrame(callback: FrameRequestCallback) {
      if (lifetime.signal.aborted) return 0;
      const id = view.requestAnimationFrame(time => { frames.delete(id); callback(time); });
      frames.add(id); return id;
    },
    cancelAnimationFrame(id: number) { frames.delete(id); view.cancelAnimationFrame(id); },
    setTimeout(callback: () => void, ms?: number) {
      if (lifetime.signal.aborted) return 0;
      const id = view.setTimeout(() => { timeouts.delete(id); callback(); }, ms);
      timeouts.add(id); return id;
    },
    clearTimeout(id: number) { timeouts.delete(id); view.clearTimeout(id); },
    setInterval(callback: () => void, ms?: number) {
      if (lifetime.signal.aborted) return 0;
      const id = view.setInterval(callback, ms); intervals.add(id); return id;
    },
    clearInterval(id: number) { intervals.delete(id); view.clearInterval(id); },
    ResizeObserver: class extends ResizeObserver {
      constructor(callback: ResizeObserverCallback) { super(callback); observers.add(this); }
      override disconnect() { super.disconnect(); observers.delete(this); }
    },
    IntersectionObserver: class extends IntersectionObserver {
      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) { super(callback, options); observers.add(this); }
      override disconnect() { super.disconnect(); observers.delete(this); }
    },
    dispose() {
      lifetime.abort();
      for (const id of timeouts) view.clearTimeout(id);
      for (const id of intervals) view.clearInterval(id);
      for (const id of frames) view.cancelAnimationFrame(id);
      for (const observer of observers) observer.disconnect();
      timeouts.clear(); intervals.clear(); frames.clear(); observers.clear();
    },
  };
}
