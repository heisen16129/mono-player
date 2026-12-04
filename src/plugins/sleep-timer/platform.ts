import { readSetting, saveSetting } from '../../plugin-host/ui/featureSettings';
import type { RemoteNamespace } from '../../../packages/plugin-contracts/src/remote-client';
import type { SleepTimerSnapshot } from '../../../packages/plugin-contracts/src/sleep-timer';
import type * as contract from '../../../packages/plugin-contracts/src/sleep-timer-remote.json';
import { usePlayerStore } from '../../stores/player';
import { getErrorMessage } from '../../utils/error';
import type { SleepTimerPlatform } from './model';

export function createSleepTimerPlatform(remote: RemoteNamespace<keyof typeof contract.methods, 'changed'>): SleepTimerPlatform {
 const report = (error: unknown) => { usePlayerStore().error = getErrorMessage(error); };
 return {
  get: () => remote.get({}), start: (minutes, action) => remote.start({ minutes, action }),
  clear: () => remote.clear({}), pause: () => remote.pause({}), resume: () => remote.resume({}),
  async listen(changed) {
    let active = true;
    const subscription = await remote.$subscribe('changed', data => { if (active) changed(data as SleepTimerSnapshot); });
    void subscription.done.catch(error => { if (active) report(error); });
    return () => { active = false; void subscription.close().catch(() => {}); };
  },
  settings: () => ({ minutes: readSetting('sleepTimerMinutes'), action: readSetting('sleepTimerAction') }),
  saveMinutes: minutes => saveSetting('sleepTimerMinutes', minutes),
  saveAction: action => saveSetting('sleepTimerAction', action),
  report,
 };
}
