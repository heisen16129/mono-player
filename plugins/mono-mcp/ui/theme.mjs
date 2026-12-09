/** Subscribe before reading so an initial read cannot overwrite a newer theme event. */
export async function connectTheme(client, apply) {
  const remote=await client.remote.$mount({namespace:'mono.ui-theme-host-service',methods:['readAppearance'],events:['appearanceChanged']});
  let active=true,revision=-1;
  const deliver=value=>{if(active && value.revision>revision){revision=value.revision;apply(value);}};
  let subscription;
  try {
    subscription=await remote.$subscribe('appearanceChanged',deliver);
    void subscription.done.catch(()=>{});
    try {deliver(await remote.readAppearance({}));}
    catch(error){if(error.code!=='SERVICE_UNAVAILABLE')throw error;}
  } catch(error){await subscription?.close().catch(()=>{});await remote.$close().catch(()=>{});throw error;}
  return async()=>{active=false;try{await subscription.close();}finally{await remote.$close();}};
}
