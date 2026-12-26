/** A rejected download (including a failed digest check) must never reach install. */
export async function installFromMarket<T>(alreadySaved: boolean, operations: {
  download: () => Promise<void>;
  install: () => Promise<T>;
}): Promise<T> {
  if (!alreadySaved) await operations.download();
  return operations.install();
}
