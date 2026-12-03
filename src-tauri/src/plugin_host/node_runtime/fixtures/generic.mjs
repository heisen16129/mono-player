export default {
  name: 'node-runtime-fixture',
  inject: ['remote'],
  async apply(ctx) {
    if (globalThis.__fixtureStartupFailure) throw Error('fixture startup rejected');
    const service = 'org.mono.runtime-fixture.service';
    const output = { type: 'object', properties: { value: { type: 'string' } }, required: ['value'], additionalProperties: false };
    const input = { type: 'object', properties: {}, additionalProperties: false };
    ctx.provide(service, {
      echo: () => ({ value: 'ready' }),
      timer: () => new Promise(resolve => setTimeout(() => resolve({ value: 'timer' }), 10)),
      fail: () => { throw Error('fixture method rejected'); },
      denied: () => ctx.get('mono.host').request('config.get', {}),
      slow: () => new Promise(resolve => setTimeout(() => resolve({ value: 'late' }), 10000)),
    });
    ctx.remote.expose({ namespace: service, service, version: '1.0.0', methods:
      Object.fromEntries(['echo', 'timer', 'fail', 'denied', 'slow'].map(name => [name, { input, output }])) });
  },
};
