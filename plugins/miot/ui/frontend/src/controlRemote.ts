import { connectPageHost } from '../../../../../src/plugin-host/isolated-page/connect';
import { readHostThemeOnce } from './hostTheme';

type ControlMethod = 'GET' | 'POST' | 'DELETE';

export async function connectControlService() {
  const client = await connectPageHost();
  try {
    const bootstrap = await client.remote.$mount({ namespace: 'org.mono.miot.control', methods: ['connection', 'request'] });
    const { origin, token } = await bootstrap.connection<{ origin: string; token: string }>({});
    if (origin !== 'http://127.0.0.1:17844' || !/^[a-f0-9]{64}$/.test(token)) throw new Error('无效的音箱后台地址');
    const [lyrics] = await Promise.all([
      client.remote.$mount({ namespace: 'mono.local-lyrics-host-service', methods: ['parseLyrics'] }).catch(() => null),
      readHostThemeOnce(client.remote, document.documentElement).catch(error => { console.warn('音箱主题读取失败', error); }),
    ]);
    let pendingWrite = Promise.resolve();
    return {
      origin, token,
      presented: () => client.request('page.presented', {}),
      async parseLyrics<T>(input: { content: string; format: string }) {
        if (!lyrics) throw new Error('歌词解析服务不可用');
        return lyrics.parseLyrics<T>(input);
      },
      async request(method: ControlMethod, path: string, body?: unknown) {
        const send = () => bootstrap.request<{ status: number; body: string }>({
          method, path, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }, method === 'GET' && /^\/playlists\/-?\d+\/songs(?:\?|$)/.test(path)
          ? { timeoutMs: 10_000 }
          : undefined);
        if (method === 'GET') return send();
        const response = pendingWrite.then(send);
        pendingWrite = response.then(() => {}, () => {});
        return response;
      },
      async close() {
        try { await Promise.allSettled([lyrics?.$close(), bootstrap.$close()]); } finally { client.close(); }
      },
    };
  } catch (error) {
    client.close();
    throw error;
  }
}
