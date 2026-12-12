// A replacement mount is shared by concurrent readers. Writes are never replayed.
export function reconnectingService(remote, namespace, methods, reads) {
  let pending;
  let closed = false;
  const mount = () => {
    if (closed) return Promise.reject(new Error('Service connection is closed'));
    if (!pending) {
      const next = Promise.resolve().then(() => remote.$mount({ namespace, methods }));
      pending = next;
      next.catch(() => { if (pending === next) pending = undefined; });
    }
    return pending;
  };
  const stale = error => /Remote service handle is no longer available|Remote service participant was revoked|Service gateway generation was revoked/.test(String(error?.message ?? error));
  const api = Object.fromEntries(methods.map(method => [method, async (...args) => {
    const connection = mount();
    const service = await connection;
    try { return await service[method](...args); }
    catch (error) {
      if (!stale(error)) throw error;
      if (pending === connection) {
        pending = undefined;
        void Promise.resolve().then(() => service.$close?.()).catch(() => {});
      }
      if (!reads.includes(method)) throw error;
      console.info(`[miot-remote] reconnecting ${namespace}.${method}`);
      return (await mount())[method](...args);
    }
  }]));
  api.$close = async () => {
    closed = true;
    const connection = pending; pending = undefined;
    await (await connection)?.$close?.();
  };
  return api;
}
