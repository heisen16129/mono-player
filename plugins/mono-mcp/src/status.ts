export function createStatus(port: number) {
  let running = false;
  return {
    started() { running = true; },
    stopped() { running = false; },
    snapshot() { return { running, endpoint: `http://127.0.0.1:${port}/mcp`, pid: process.pid }; },
  };
}
