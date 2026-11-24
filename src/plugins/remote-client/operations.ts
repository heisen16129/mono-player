import {OPERATION_STATES,type OperationStatus,type DurableOperation,type OperationHistoryPage} from '../../../packages/plugin-contracts/src/remote';
import {HostCallError,type PageClient,type RequestOptions} from '../connection/client';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function validateOperationStatus(value:OperationStatus,id:string):OperationStatus{
  if(!value || value.operationId!==id || !OPERATION_STATES.includes(value.state) || typeof value.cancelRequested!=='boolean' || typeof value.finished!=='boolean'
    || (value.progress!==undefined && (!value.progress || !Number.isInteger(value.progress.completed) || !Number.isInteger(value.progress.total) || value.progress.total<1 || value.progress.total>1_000_000 || value.progress.completed<0 || value.progress.completed>value.progress.total)))throw new HostCallError('SERVICE_UNAVAILABLE','Invalid operation receipt');
  return value;
}
function receipt(value:DurableOperation,id:string):DurableOperation{
  validateOperationStatus(value,id);
  if(!uuid.test(id) || typeof value.serviceId!=='string' || value.serviceId.length>128 || typeof value.method!=='string' || !/^[a-z][a-zA-Z0-9_-]{0,63}$/.test(value.method)
    || !/^[0-9a-f]{64}$/.test(value.providerRevision) || !Number.isSafeInteger(value.createdAt) || value.createdAt<0 || !Number.isSafeInteger(value.updatedAt) || value.updatedAt<value.createdAt)throw new HostCallError('SERVICE_UNAVAILABLE','Invalid durable operation receipt');
  return value;
}
/** Own-module history is independent of transient service handles. It never resumes work. */
export function createOperationHistory(client:PageClient){
  return {
    async read(operationId:string,options?:RequestOptions):Promise<DurableOperation>{
      if(!uuid.test(operationId))throw new HostCallError('INVALID_ARGUMENT','Invalid operation identifier');
      return receipt(await client.request<DurableOperation>('services.operations.read',{operationId},options),operationId);
    },
    async list(before?:string,options?:RequestOptions):Promise<OperationHistoryPage>{
      if(before!==undefined && !uuid.test(before))throw new HostCallError('INVALID_ARGUMENT','Invalid history cursor');
      const value=await client.request<OperationHistoryPage>('services.operations.list',before===undefined?{}:{before},options);
      if(!value || !Array.isArray(value.operations) || value.operations.length>32 || (value.nextCursor!==null && (!uuid.test(value.nextCursor) || value.nextCursor===before || value.operations.at(-1)?.operationId!==value.nextCursor)))throw new HostCallError('SERVICE_UNAVAILABLE','Invalid operation history page');
      const ids=new Set<string>();for(const item of value.operations){receipt(item,item?.operationId);if(ids.has(item.operationId))throw new HostCallError('SERVICE_UNAVAILABLE','Duplicate operation receipt');ids.add(item.operationId);}
      return value;
    },
  };
}
