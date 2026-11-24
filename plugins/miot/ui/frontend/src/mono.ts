import { connectControlService } from './controlRemote';

let connection: Awaited<ReturnType<typeof connectControlService>>;
export async function initializeHost() {
  connection = await connectControlService();
  return connection;
}

export const controlRequest: typeof connection.request = (...args) => connection.request(...args);
export const parseLyrics: typeof connection.parseLyrics = input => connection.parseLyrics(input);

export const serviceOrigin = () => connection.origin;
export const serviceToken = () => connection.token;
