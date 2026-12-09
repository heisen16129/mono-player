import type { SaveCoverRequest } from '../../../../packages/plugin-contracts/src/downloads';

/** Binary data is a string on the wire, avoiding per-byte JSON schema work. */
export function encodeCover(request: SaveCoverRequest) {
  const { data, ...fields } = request;
  if (data == null) return { ...fields, ...(data === null ? { dataBase64: null } : {}) };
  if (data.some(value => !Number.isInteger(value) || value < 0 || value > 255)) throw new Error('Invalid cover bytes');
  const chunks: string[] = [];
  for (let offset = 0; offset < data.length; offset += 16384) chunks.push(String.fromCharCode(...data.slice(offset, offset + 16384)));
  return { ...fields, dataBase64: btoa(chunks.join('')) };
}
