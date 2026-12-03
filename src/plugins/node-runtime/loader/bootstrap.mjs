// This inert bootstrap is passed by the native host, not loaded from a plugin.
// No filesystem module is imported until the host has assigned its process job.
import { Console } from 'node:console';
let pending=Buffer.alloc(0),host,identity,initial;
const diagnosticConsole=new Console({stdout:process.stderr,stderr:process.stderr});
for(const method of ['debug','info','log','warn','error','trace'])console[method]=diagnosticConsole[method].bind(diagnosticConsole);
const send=async value=>{
 const line=JSON.stringify(value)+'\n';
 await new Promise((resolve,reject)=>process.stdout.write(line,error=>error?reject(error):resolve()));
};
const same=frame=>frame.apiVersion===3 && frame.nonce===identity.nonce && frame.pluginId===identity.pluginId && frame.instanceId===identity.instanceId && frame.revision===identity.revision && frame.moduleId===identity.moduleId;
let port,chain=Promise.resolve(),queued=0,failed=false;const calls=new Map();const running=new Set();let shuttingDown=false;
const fatal=async error=>{
 if(failed)return;failed=true;port?.close();
 const known=['IDENTITY','FRAME','MODULE','ENTRY','ACTIVATION','METHOD','INCOMPLETE_FRAME'];
 try{await send({apiVersion:3,type:'fatal',code:known.includes(error?.message)?error.message:'RUNTIME_FAILED',message:String(error?.message??error)});}catch{}process.exit(1);
};
const command=async frame=>{
 if(!host){
  if(frame.type!=='activate' || port)throw Error('ACTIVATION');
  const runtime=await import(initial.hostUrl);port=runtime.createHostPort(body=>send({...identity,type:'host.request',...body}));
  host=await runtime.activate(initial,Object.assign(port.request,{receiveRemoteEvents:port.receiveRemoteEvents}));
  await send({...identity,type:'ready',requestId:frame.requestId,services:host.services});return;
 }
 if(frame.type==='shutdown'){
  await host.close();port.close();await send({...identity,type:'response',requestId:frame.requestId,ok:true,data:null});process.exit(0);
 }
 if(frame.type!=='call')throw Error('METHOD');
 let result;try{result={ok:true,data:await host.call(frame.serviceId,frame.method,frame.params,{signal:calls.get(frame.requestId).signal,operationId:frame.operationId,progress:value=>port.request('call.progress',{...value,callId:frame.requestId}),request:(method,params)=>port.request(method,{...params,callId:frame.requestId})})};}catch(error){result={ok:false,code:['CANCELLED','PERMISSION_DENIED','INVALID_ARGUMENT','NOT_FOUND','SERVICE_UNAVAILABLE'].includes(error?.code)?error.code:'SERVICE_FAILED',message:String(error?.message??error)};}
 if(!failed)await send({...identity,type:'response',requestId:frame.requestId,...result});
};
try{
 for await(const chunk of process.stdin){
  pending=Buffer.concat([pending,chunk]);let boundary;
  while((boundary=pending.indexOf(10))!==-1){
   const frame=JSON.parse(pending.subarray(0,boundary).toString('utf8'));pending=pending.subarray(boundary+1);
   if(!identity){
    if(Object.keys(frame).some(key=>!['type','apiVersion','nonce','pluginId','instanceId','revision','moduleId','hostUrl','entryUrl','exports'].includes(key)))throw Error('FRAME');
    if(frame.type!=='init' || frame.apiVersion!==3 || typeof frame.nonce!=='string' || !/^[a-f0-9-]{36}$/.test(frame.nonce) || !/^[a-z0-9.-]{1,128}$/.test(frame.pluginId) || !/^[a-f0-9-]{36}$/.test(frame.instanceId) || !/^[a-f0-9]{64}$/.test(frame.revision))throw Error('IDENTITY');
    if(typeof frame.moduleId!=='string' || !/^[a-z0-9][a-z0-9.-]{0,127}$/.test(frame.moduleId))throw Error('MODULE');
    if(new URL(frame.hostUrl).protocol!=='file:' || new URL(frame.entryUrl).protocol!=='file:')throw Error('ENTRY');
    identity={apiVersion:3,nonce:frame.nonce,pluginId:frame.pluginId,instanceId:frame.instanceId,revision:frame.revision,moduleId:frame.moduleId};
    initial=frame;await send({...identity,type:'prepared'});continue;
   }
   const base=['type','apiVersion','nonce','pluginId','instanceId','revision','moduleId','requestId'];
   const keys=frame.type==='host.event'?[...base,'data']:frame.type==='host.response'?[...base,'code','message','data']:['activate','shutdown','cancel'].includes(frame.type)?base:[...base,'serviceId','method','params','operationId'];
   if(Object.keys(frame).some(key=>!keys.includes(key)))throw Error('FRAME');
   if(!same(frame) || typeof frame.requestId!=='string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(frame.requestId))throw Error('IDENTITY');
   if(Object.hasOwn(frame,'operationId') && (frame.type!=='call' || typeof frame.operationId!=='string' || !/^[a-f0-9-]{36}$/.test(frame.operationId)))throw Error('IDENTITY');
   if(frame.type==='host.event'){if(!port || frame.data?.session!==identity.instanceId)throw Error('FRAME');port.receive(frame.data);continue;}
   if(frame.type==='host.response'){
    if(!port || !Object.hasOwn(frame,'data'))throw Error('FRAME');
    port.receive({requestId:frame.requestId,code:frame.code,message:frame.message,data:frame.data});continue;
   }
   if(frame.type==='cancel'){calls.get(frame.requestId)?.abort();continue;}
   if(frame.type==='call'){
    if(!host || shuttingDown || calls.has(frame.requestId))throw Error('FRAME');
    if(calls.size>=8){await send({...identity,type:'response',requestId:frame.requestId,ok:false,code:'SERVICE_UNAVAILABLE',message:'Node call queue is full'});continue;}
    calls.set(frame.requestId,new AbortController());
    const task=command(frame).catch(fatal).finally(()=>{calls.delete(frame.requestId);running.delete(task);});
    running.add(task);continue;
   }
   if(queued>=2 || shuttingDown)throw Error('FRAME');
   if(frame.type==='shutdown'){
    shuttingDown=true;
    for(const call of calls.values())call.abort();
   }
   queued++;
   chain=chain.then(async()=>{if(shuttingDown && frame.type==='shutdown')await Promise.allSettled(running);await command(frame);}).finally(()=>{queued--;}).catch(fatal);
  }
 }
 if(pending.length)throw Error('INCOMPLETE_FRAME');port?.close();for(const call of calls.values())call.abort();await Promise.allSettled(running);await chain;if(host)await host.close();process.exit(0);
}catch(error){await fatal(error);}
