import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
export function authorize(request: IncomingMessage, response: ServerResponse, token: string, port: number): boolean {
  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  if (!allowedHosts.has(request.headers.host ?? '') || request.headers.origin !== undefined) {
    response.writeHead(403).end(); return false;
  }
  if (token === '') return true;
  const actual = Buffer.from(request.headers.authorization ?? '');
  const expected = Buffer.from(`Bearer ${token}`);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    response.writeHead(401, { 'WWW-Authenticate': 'Bearer' }).end(); return false;
  }
  return true;
}
