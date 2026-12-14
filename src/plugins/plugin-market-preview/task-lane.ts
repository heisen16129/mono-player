/** Separate FIFO lanes keep network transfers parallel and installation ordered. */
export function createMarketLane(limit: number) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('Invalid market lane limit');
  let active = 0;
  const waiting: Array<() => Promise<void>> = [];
  function pump() {
    while (active < limit && waiting.length) {
      active++;
      void waiting.shift()!();
    }
  }
  return <T>(task: () => Promise<T>): Promise<T> => new Promise((resolve, reject) => {
    waiting.push(async () => {
      try { resolve(await task()); }
      catch (error) { reject(error); }
      finally { active--; pump(); }
    });
    pump();
  });
}
