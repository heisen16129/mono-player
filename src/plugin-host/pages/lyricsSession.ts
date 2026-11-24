import { createPageSession, type PageHost } from './session';

type Session = ReturnType<typeof createPageSession>;
const sessions = new Map<string, Session>();

export async function closeLyricsPageSession(pluginId: string) {
  await Promise.all([sessions.get(pluginId)?.close(), sessions.get(`preview:${pluginId}`)?.close(), sessions.get(`settings:${pluginId}`)?.close()]);
}

/** Playback and preview each own one isolated page session. */
export function createLyricsPageSession(pluginId: string, host: PageHost, preview: boolean | 'settings' = false): Session {
  const key = preview === 'settings' ? `settings:${pluginId}` : preview ? `preview:${pluginId}` : pluginId;
  const previous = sessions.get(key)?.close();
  void previous?.catch(() => {});
  const session = createPageSession(pluginId, {
    ...host,
    async start(id) {
      await previous;
      return host.start(id);
    },
  });
  const owned: Session = {
    ...session,
    async close() {
      await session.close();
      await previous;
      if (sessions.get(key) === owned) sessions.delete(key);
    },
  };
  sessions.set(key, owned);
  return owned;
}
