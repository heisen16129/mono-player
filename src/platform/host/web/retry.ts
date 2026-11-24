export function retryDelay(attempt: number): number {
  const base = Math.min(1000 * 2 ** Math.min(attempt - 1, 5), 30000);
  return Math.round(base * (0.8 + Math.random() * 0.4));
}

export function createRetryWaiter() {
  let wakePending: (() => void) | undefined;
  return {
    wait(delay: number): Promise<void> {
      return new Promise(resolve => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          wakePending = undefined;
          resolve();
        };
        const timer = setTimeout(finish, delay);
        wakePending = finish;
      });
    },
    wake() { wakePending?.(); },
  };
}
