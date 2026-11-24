import { createPageSession, type PageHost } from '../../../plugin-host/pages/session';

/** A card replacement waits for the outgoing native instance to finish cleanup. */
export function createCardSessions(host: PageHost) {
  let previous: ReturnType<typeof createPageSession> | undefined;
  return {
    open(pluginId: string) {
      const stopping = previous?.close() ?? Promise.resolve();
      // Attach a handler immediately; start() still observes cleanup failures.
      void stopping.catch(() => {});
      const session = createPageSession(pluginId, { ...host, async start(id) {
        await stopping;
        return host.start(id);
      } });
      previous = session;
      return session;
    },
    close: () => previous?.close() ?? Promise.resolve(),
  };
}
