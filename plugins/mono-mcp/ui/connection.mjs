export function connectionState(config, status) {
  return { endpoint: status?.endpoint || `http://127.0.0.1:${config.port}/mcp`, token: status?.accessToken ?? config.accessToken ?? '' };
}
export function connectionConfig(endpoint, token, includeToken = false) {
  return JSON.stringify({ mcpServers: { 'mono-player': { type: 'http', url: endpoint,
    ...(token ? { headers: { Authorization: `Bearer ${includeToken ? token : '<连接令牌>'}` } } : {}),
  } } }, null, 2);
}
