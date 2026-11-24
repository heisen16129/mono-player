export interface McpConfig { port: number; requestTimeoutMs: number; accessToken: string }
export function readConfig(value: unknown): McpConfig {
  const config = value as Partial<McpConfig> | null;
  if (!config || !Number.isInteger(config.port) || config.port! < 1 || config.port! > 65535)
    throw Error('MCP port must be an integer between 1 and 65535');
  if (!Number.isInteger(config.requestTimeoutMs) || config.requestTimeoutMs! < 1000 || config.requestTimeoutMs! > 30000)
    throw Error('MCP request timeout must be between 1000 and 30000 milliseconds');
  const accessToken = config.accessToken ?? '';
  if (typeof accessToken !== 'string' || (accessToken !== '' && !/^[A-Za-z0-9_-]{32,256}$/.test(accessToken)))
    throw Error('MCP token must be empty or contain 32–256 letters, digits, underscores or hyphens');
  return { port: config.port!, requestTimeoutMs: config.requestTimeoutMs!, accessToken };
}
