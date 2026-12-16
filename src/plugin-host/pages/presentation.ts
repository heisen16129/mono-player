import type { HostRequest } from '../../../packages/plugin-contracts/src';

/** Presentation requests are local to the verified frame; they grant no host business access. */
export function bindPagePresentation(dispatch:(request:HostRequest)=>Promise<unknown>, resize?:(height:number)=>void, presented?:()=>void) {
  return async (request:HostRequest):Promise<unknown> => {
    if(request.method==='page.presented'){
      if (!presented) throw { code: 'UNSUPPORTED' };
      const params = request.params;
      if (!params || typeof params !== 'object' || Array.isArray(params) || Object.keys(params).length)
        throw { code: 'INVALID_ARGUMENT' };
      presented();
      return null;
    }
    if(request.method==='page.resize'){
      const params=request.params as {height?:unknown};
      if(!resize || !params || Object.keys(params).length!==1 || typeof params.height!=='number' || !Number.isInteger(params.height) || params.height<1 || params.height>10000)
        throw {code:'INVALID_ARGUMENT',message:'Invalid page size'};
      resize(params.height);return null;
    }
    return dispatch(request);
  };
}

/** Transport readiness and a rendered first view can arrive in either order. */
export function createFirstViewGate(isCurrent: () => boolean, reveal: () => void) {
  let connected = false, firstView = false, revealed = false;
  const finish = () => {
    if (!connected || !firstView || revealed || !isCurrent()) return;
    revealed = true;
    reveal();
  };
  return {
    connected() { connected = true; finish(); },
    presented() { firstView = true; finish(); },
  };
}
