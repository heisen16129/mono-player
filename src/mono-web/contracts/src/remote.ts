/** Native-authorized descriptor; identities are metadata, never caller credentials. */
export interface RemoteCallDelegation{domainRecords:import('./storage-domain').DomainRecordRef[]}
export const OPERATION_STATES=Object.freeze(['queued','dispatched','succeeded','failed','cancelled','unknown','rejected'] as const);
export interface OperationProgress{completed:number;total:number}
export interface OperationStatus{operationId:string;state:typeof OPERATION_STATES[number];cancelRequested:boolean;finished:boolean;progress?:OperationProgress}
export interface DurableOperation extends OperationStatus{serviceId:string;method:string;providerRevision:string;createdAt:number;updatedAt:number}
export interface OperationHistoryPage{operations:DurableOperation[];nextCursor:string|null}
export interface TrackedCall<T=unknown>{operationId:string;result:Promise<T>;cancel():void;status():Promise<OperationStatus>}
export interface RemoteServiceDescriptor {
 handle:string;
 serviceId:string;
 version:string;
 provider:{pluginId:string;instanceId:string;revision:string;moduleId:string;runtime:'rust'|'host-js'|'client';carrier?:'host'|'desktop'};
 methods:Record<string,{input:Record<string,unknown>;output:Record<string,unknown>;permissions:string[]}>;
 events?:Record<string,{schema:Record<string,unknown>;permissions:string[]}>;
}
