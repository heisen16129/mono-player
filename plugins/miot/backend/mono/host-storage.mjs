const collection = 'miot';

export function createHostStorage(host) {
  return {
    async get(key) {
      const record = await host.request('storage.kv.get', { collection, key });
      return record?.value == null ? null : JSON.stringify(record.value);
    },
    async set(key, value) {
      // The upstream API passes JSON strings. Store the value itself so the
      // host quota isn't consumed by a second layer of JSON escaping.
      await host.request('storage.kv.set', { collection, key, value: JSON.parse(value) });
    },
  };
}
