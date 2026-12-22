//! Read-only discovery of explicitly declared protocol contributions.
use super::*;
impl Registry {
    pub(crate) fn catalog(&mut self, db: &impl crate::plugin_host::repository::Catalog, life: &Lifecycle,
        consumer: &Binding, module: &str, after: Option<&str>) -> Result<Value> {
        life.require_gateway()?;
        let instance = life.authorize(&consumer.plugin_id, &consumer.instance_id, None)?;
        let package = repository::get(db, &consumer.plugin_id)?.ok_or_else(denied)?;
        if package.revision != consumer.revision || package.desired != DesiredState::Enabled
            || instance.revision != consumer.revision
            || !["services.call", super::super::public::GRANT].iter().any(|grant|
                package.grants.iter().any(|permission| permission == grant) && instance.permissions.contains(*grant)) { return Err(denied()); }
        let declaration = package.manifest.modules.iter().find(|entry| entry.id == module).ok_or_else(denied)?;
        self.prune();
        let mut all = BTreeMap::new();
        for (id, provider) in &self.providers {
            if !declaration.requires.iter().any(|requirement| requirement.service_id == *id) { continue; }
            for (kind, key) in [("tools", "name"), ("resources", "uri")] {
                for item in provider.mcp[kind].as_array().into_iter().flatten() {
                    let method = item["method"].as_str().unwrap();
                    let Some(policy) = provider.policy.get(method) else { continue; };
                    let policy: Vec<_> = policy.iter().map(String::as_str).collect();
                    if access::authorize_runtime(db, life, consumer, module, &provider.binding, &provider.module,
                        id, &provider.version, method, &policy, provider.runtime).is_err() { continue; }
                    let cursor = format!("{id}|{kind}|{}", item[key].as_str().unwrap());
                    if after.is_some_and(|after| cursor.as_str() <= after) { continue; }
                    all.insert(cursor, json!({"kind":kind,"serviceId":id,"version":provider.version,
                        "provider":{"pluginId":provider.binding.plugin_id,"instanceId":provider.binding.instance_id,"revision":provider.binding.revision},
                        "entry":item,"inputSchema":provider.methods[method]["input"],"outputSchema":provider.methods[method]["output"]}));
                }
            }
        }
        let items:Vec<_>=all.into_values().collect();
        Ok(json!({"items":items,"nextCursor":null}))
    }
}
