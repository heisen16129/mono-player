import type {CoreLibrary, LibraryScanOutcome} from '../../../../packages/plugin-contracts/src/library';

type ScanCompletion = { result: LibraryScanOutcome } | { error: unknown };

export async function runLibraryScan(provider:Pick<CoreLibrary, 'onScanProgress' | 'startScan' | 'scanResult' | 'cancelScan'>,paths:string[],current:()=>boolean,started:(jobId:string)=>void):Promise<LibraryScanOutcome> {
  const check=()=>{if(!current())throw new Error('Core library provider changed');};
  check();
  let jobId: string | undefined;
  let finish!: (completion: ScanCompletion) => void;
  const completed = new Promise<ScanCompletion>(resolve => { finish = resolve; });
  const earlyResults = new Map<string, LibraryScanOutcome>();
  let endedWithoutResult = false;
  let checkedResult = false;
  function checkFinishedJob(id: string) {
    if (checkedResult) return;
    checkedResult = true;
    void provider.scanResult(id).then(result => {
      if (result.jobId === id && result.status !== 'running') finish({ result });
    }).catch(error => finish({ error }));
  }
  const stop = await provider.onScanProgress(({ running, result }) => {
    if (!result) {
      if (!running) {
        endedWithoutResult = true;
        if (jobId) checkFinishedJob(jobId);
      }
      return;
    }
    if (!jobId) earlyResults.set(result.jobId, result);
    else if (result.jobId === jobId) finish({ result });
  }, error => finish({ error }));
  try {
    check();
    ({ jobId } = await provider.startScan(paths));
    check();started(jobId);
    const earlyResult = earlyResults.get(jobId);
    earlyResults.clear();
    if (earlyResult) finish({ result: earlyResult });
    else if (endedWithoutResult) checkFinishedJob(jobId);
    const completion = await completed;
    check();
    const result = 'error' in completion
      ? await provider.scanResult(jobId).catch(() => { throw completion.error; })
      : completion.result;
    check();
    if (result.jobId !== jobId) throw new Error('Scan task identity changed');
    if ('error' in completion && result.status === 'running') {
      void provider.cancelScan(jobId).catch(() => {});
      throw completion.error;
    }
    if (result.status === 'completed' || result.status === 'canceled') return result;
    if (result.status === 'failed') throw new Error(result.error || 'Music scan failed');
    throw new Error('Invalid scan task status');
  } finally {
    stop();
    if(jobId && !current())void provider.cancelScan(jobId).catch(()=>{});
  }
}
