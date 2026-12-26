//! Read-only discovery of authorized, protocol-neutral Remote contributions.
use super::*;
const PAGE_ITEMS:usize=64;
const PAGE_BYTES:usize=512*1024;
impl Registry {
    pub fn catalog(&mut self, db: &impl crate::plugin_host::repository::Catalog, life: &Lifecycle,
        consumer: &Binding, module: &str, extension:&str, after: Option<&str>) -> Result<Value> {
        life.require_gateway()?;
        if !crate::remote_contracts::contributions::valid_extension(extension){return Err(HostError::invalid("Invalid Remote contribution extension"));}
        let instance = life.authorize(&consumer.plugin_id, &consumer.instance_id, None)?;
        let package = repository::get(db, &consumer.plugin_id)?.ok_or_else(denied)?;
        if package.revision != consumer.revision || package.desired != DesiredState::Enabled
            || instance.revision != consumer.revision
            || !["services.call", super::super::public::GRANT].iter().any(|grant|
                package.grants.iter().any(|permission| permission == grant) && instance.permissions.contains(*grant)) { return Err(denied()); }
        let declaration = package.manifest.modules.iter().find(|entry| entry.id == module).ok_or_else(denied)?;
        self.prune();
        // Providers and their contribution lists are already ordered. Keep only
        // one bounded page in memory; never expose unauthorized metadata or schemas.
        let mut items=Vec::new();let mut bytes=0;let mut last=None;
        for (id, provider) in &self.providers {
            if !declaration.requires.iter().any(|requirement| requirement.service_id == *id) || self.callable_provider(id).is_err() { continue; }
            for contribution in provider.contributions.iter().filter(|entry|entry.extension==extension){
                let method=&contribution.method;
                // Tuple-like lexical cursor; delimiters cannot appear in validated IDs.
                let cursor=format!("{extension}!{id}!{}",contribution.id);
                if after.is_some_and(|after|cursor.as_str()<=after){continue;}
                let Some(policy)=provider.policy.get(method) else{continue;};
                let permissions:Vec<_>=policy.iter().map(String::as_str).collect();
                if access::authorize_runtime(db,life,consumer,module,&provider.binding,&provider.module,id,&provider.version,method,&permissions,provider.runtime).is_err(){continue;}
                let item=json!({"extension":contribution.extension,"id":contribution.id,"serviceId":id,"version":provider.version,
                    "provider":{"pluginId":provider.binding.plugin_id,"instanceId":provider.binding.instance_id,"revision":provider.binding.revision},
                    "method":method,"metadata":contribution.metadata,"inputSchema":provider.methods[method]["input"],"outputSchema":provider.methods[method]["output"]});
                let size=serde_json::to_vec(&item).map_err(|_|HostError::invalid("Cannot encode Remote contribution"))?.len();
                if !items.is_empty()&&(items.len()>=PAGE_ITEMS||bytes+size>PAGE_BYTES){return Ok(json!({"items":items,"nextCursor":last}));}
                bytes+=size;last=Some(cursor);items.push(item);
            }
        }
        Ok(json!({"items":items,"nextCursor":null}))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plugin_host::{CoreState,manifest,storage::{domain::Domains,sqlite::Control},requests::Deadline};
    use std::time::Duration;
    use sha2::{Digest,Sha256};
    fn install(db:&Domains,life:&mut Lifecycle,value:Value,background:bool)->Binding{
        let bytes=serde_json::to_vec(&value).unwrap();let manifest=manifest::parse(&bytes,Trust::Builtin,env!("CARGO_PKG_VERSION")).unwrap();
        let revision=format!("{:x}",Sha256::digest(bytes));
        repository::install(db,&manifest,&revision,Trust::Builtin).unwrap();repository::authorize(db,&manifest.id,&revision,&manifest.permissions).unwrap();
        let grants=manifest.permissions.iter().cloned().collect();
        let instance=if background{life.start_background(&manifest.id,&revision,grants)}else{life.start(&manifest.id,&revision,grants)}.unwrap();
        life.ready(&manifest.id,&instance.instance_id).unwrap();
        Binding{plugin_id:manifest.id,revision,instance_id:instance.instance_id}
    }
    fn package(id:&str,permissions:Value,modules:Value,host:Value)->Value{
        json!({"name":id,"private":true,"type":"module","mono":{"plugin":{"schemaVersion":1,"apiVersion":2,"id":id,"name":"Fixture","version":"1.0.0","minHostVersion":"0.1.0","dataVersion":1,"permissions":permissions,"modules":modules},"host":host}})
    }
    #[test]
    fn generic_catalog_paginates_and_filters_unauthorized_methods_and_extensions(){
        let root=std::env::temp_dir().join(format!("mono-contribution-test-{}",uuid::Uuid::new_v4()));std::fs::create_dir(&root).unwrap();
        let db=Domains::open(&root).unwrap();let core=CoreState::new(root.join("packages"),db.clone()).unwrap();
        let mut life=core.lifecycle.lock().unwrap();let mut registry=core.remote_services.lock().unwrap();
        let services=["mono.fixture-catalog","mono.fixture-catalog.more"];let mut providers=Vec::new();
        for service in services {
            let provider=install(&db,&mut life,package(service,json!([]),json!([{"id":"service","runtime":"rust","entry":"compiled.rs","required":true,"provides":[{"serviceId":service,"version":"1.0.0"}]}]),json!({"requires":[]})),true);
            let mut contributions:Vec<Value>=(0..40).map(|n|json!({"extension":"org.example.adapter","id":format!("entry.{n:02}"),"method":"query","metadata":{"index":n}})).collect();
            contributions.push(json!({"extension":"org.example.adapter","id":"private","method":"secret","metadata":{"private":true}}));
            contributions.push(json!({"extension":"org.example.other","id":"other","method":"query","metadata":{"other":true}}));
            let contract=json!([{"serviceId":service,"version":"1.0.0","methods":{"query":{"input":{"type":"object"},"output":{"type":"object"}},"secret":{"input":{"type":"object"},"output":{"type":"object"}}},"contributions":contributions}]);
            let policy:Policies=[(service.into(),[("query".into(),vec!["services.call".into()]),("secret".into(),vec!["library.read".into()])].into())].into();
            let endpoint:super::super::super::native::Method=Arc::new(|_,_|Ok(json!({})));
            let methods=[(service.into(),[("query".into(),endpoint.clone()),("secret".into(),endpoint)].into())].into();
            registry.publish_rust(&db,&life,&provider,"service",&contract,&policy,&Policies::new(),methods).unwrap();providers.push(provider);
        }
        let consumer=install(&db,&mut life,package("mono.fixture-catalog-consumer",json!(["services.call"]),json!([{"id":"remote","runtime":"rust","entry":"compiled.rs","required":true}]),json!({"requires":services.iter().map(|id|json!({"serviceId":id,"version":"^1.0.0"})).collect::<Vec<_>>()})),true);
        let first=registry.catalog(&db,&life,&consumer,"remote","org.example.adapter",None).unwrap();
        assert_eq!(first["items"].as_array().unwrap().len(),64);let cursor=first["nextCursor"].as_str().unwrap();
        let second=registry.catalog(&db,&life,&consumer,"remote","org.example.adapter",Some(cursor)).unwrap();
        assert_eq!(second["items"].as_array().unwrap().len(),16);assert!(second["nextCursor"].is_null());
        let all:Vec<_>=first["items"].as_array().unwrap().iter().chain(second["items"].as_array().unwrap().iter()).collect();
        assert!(all.iter().all(|item|item["method"]=="query"&&item["extension"]=="org.example.adapter"&&item["inputSchema"]["type"]=="object"));
        assert_eq!(all[39]["serviceId"],services[0]);assert_eq!(all[40]["serviceId"],services[1]);
        let other=registry.catalog(&db,&life,&consumer,"remote","org.example.other",None).unwrap();assert_eq!(other["items"].as_array().unwrap().len(),2);
        life.request_stop(&providers[0].plugin_id,&providers[0].instance_id).unwrap();life.stopped(&providers[0].plugin_id,&providers[0].instance_id).unwrap();
        assert_eq!(registry.catalog(&db,&life,&consumer,"remote","org.example.adapter",None).unwrap()["items"].as_array().unwrap().len(),40);
        drop(registry);drop(life);core.shutdown_workers();let control=Control::new(Deadline::after(Duration::from_secs(5)));db.close(&control).unwrap();drop(core);drop(db);let _=std::fs::remove_dir_all(root);
    }
}
