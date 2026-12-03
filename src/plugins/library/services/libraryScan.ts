import type {CoreLibrary} from '../../../../packages/plugin-contracts/src/library';

export async function runLibraryScan(provider:CoreLibrary,paths:string[],current:()=>boolean,started:(jobId:string)=>void):Promise<boolean> {
  const check=()=>{if(!current())throw new Error('Core library provider changed');};
  check();
  const {jobId}=await provider.startScan(paths);
  try {
    check();started(jobId);
    for(;;) {
      check();const result=await provider.scanResult(jobId);check();
      if(result.jobId!==jobId)throw new Error('Scan task identity changed');
      if(result.status==='completed')return false;
      if(result.status==='canceled')return true;
      if(result.status==='failed')throw new Error(result.error||'Music scan failed');
      if(result.status!=='running')throw new Error('Invalid scan task status');
      await new Promise(resolve=>setTimeout(resolve,250));
    }
  } finally {
    if(!current())void provider.cancelScan(jobId).catch(()=>{});
  }
}
