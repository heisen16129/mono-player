import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { Environment } from './environment.mjs';
import { Jobs } from './jobs.mjs';
import contract from '../control.json' with { type: 'json' };

export default {
  inject: ['remote', 'mono.host'],
  async apply(ctx) {
    const data = join(homedir(), '.mono', 'plugin-data', 'org.mono.stem-separation');
    mkdirSync(data, { recursive: true });
    const config = async () => (await ctx.get('mono.host').request('config.get', {})).value;
    const environment = new Environment(join(data, 'environment'), config);
    const jobs = new Jobs(data, environment, config);
    const methods = {
      getEnvironment: () => jobs.busy() ? environment.status : environment.getStatus(),
      checkEnvironment: () => { if (jobs.busy()) throw new Error('分离任务正在运行'); return environment.begin(); },
      prepareEnvironment: () => { if (jobs.busy()) throw new Error('分离任务正在运行'); return environment.begin(true); },
      cancelEnvironment: () => environment.cancel(),
      getBatch: () => jobs.snapshot(), getTask: () => jobs.task,
      startBatch: ({ source }) => jobs.start(source), cancelBatch: ({ taskId } = {}) => {
        if (taskId && taskId !== jobs.task?.id) throw new Error('分离任务已改变');
        return jobs.cancel();
      },
      getOutputDirectory: () => jobs.output,
    };
    ctx.provide(contract.serviceId, Object.fromEntries(Object.entries(methods).map(([name, method]) => [name, async params => JSON.stringify(await method(params) ?? null)])));
    ctx.remote.expose({ namespace: contract.serviceId, service: contract.serviceId, version: contract.version, methods: contract.methods });
    ctx.effect(() => async () => {
      jobs.cancel(); environment.cancel();
      await Promise.allSettled([jobs.pending, environment.pending]);
    });
  },
};
