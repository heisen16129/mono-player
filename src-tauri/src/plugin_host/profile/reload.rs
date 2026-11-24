//! Host-computed, two-phase replacement of admitted frontend configuration subtrees.
pub(crate) mod commands;
use super::{ActiveProfile,Profile};
use crate::{models::plugin_host::{DesiredState,ErrorCode,HostError,Manifest,Result,RuntimeState},plugin_host::{builtins::{self,Activation,BuiltinScope},dependencies,lifecycle::Lifecycle,repository}};
use serde::{Deserialize,Serialize};
use serde_json::Value;
use std::collections::{BTreeMap,HashSet};

#[derive(Clone,Deserialize,Serialize,PartialEq,Eq)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct Expected {pub plugin_id:String,pub instance_id:String,pub revision:String}
impl From<&Activation> for Expected {
    fn from(value:&Activation)->Self {Self{plugin_id:value.manifest.id.clone(),instance_id:value.instance_id.clone(),revision:value.package_revision.clone()}}
}
#[derive(Clone,PartialEq)]
struct Spec {manifest:Manifest,revision:String,path:String,config:Option<Value>,enabled:bool}
pub(crate) struct Graph {generation:String,profile:Profile,specs:Vec<Spec>,bindings:Vec<Expected>}
pub(crate) struct Ticket {token:String,generation:String,profile:Profile,specs:Vec<Spec>,affected:HashSet<String>}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct Begin {pub full_reload:bool,pub token:Option<String>,pub stop:Vec<String>}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct Commit {pub activations:Vec<Activation>,pub order:Vec<String>,pub include_paths:Vec<String>,pub snapshot:Value}
fn conflict(message:&str)->HostError {HostError::new(ErrorCode::Conflict,message)}
fn specs(profile:&Profile,db:&impl crate::plugin_host::repository::Catalog)->Result<Vec<Spec>> {
    let mut values=Vec::new();
    for (manifest,revision) in builtins::entry_catalog(BuiltinScope::Application)? {
        let entry=profile.entry(&manifest.id);
        let enabled=!entry.disabled && !repository::get(db,&manifest.id)?.is_some_and(|package|package.desired==DesiredState::Disabled);
        let path=profile.placements.iter().find(|entry|entry.package_id==manifest.id).map(|entry|entry.entry_id.clone()).unwrap_or_else(||format!("include:{}",manifest.id));
        values.push(Spec{manifest,revision,path,config:entry.config.clone(),enabled});
    }
    let order=dependencies::resolve(&values.iter().filter(|spec|spec.enabled).map(|spec|spec.manifest.clone()).collect::<Vec<_>>(),&builtins::core_services())?;
    values.sort_by_key(|spec|order.iter().position(|key|key.starts_with(&format!("{}/",spec.manifest.id))).unwrap_or(usize::MAX));
    Ok(values)
}
pub(crate) fn record(active:&mut ActiveProfile,profile:Profile,db:&impl crate::plugin_host::repository::Catalog,activations:&[Activation])->Result<()> {
    active.pending=None;
    active.graph=Some(Graph{generation:uuid::Uuid::new_v4().to_string(),specs:specs(&profile,db)?,profile,bindings:activations.iter().map(Expected::from).collect()});Ok(())
}
/// The manual action has already started/stopped this background and persisted it.
/// Acknowledge only that exact transition, never an unrelated configuration edit.
pub(crate) fn acknowledge_background_selection(active:&mut ActiveProfile,previous:&Profile,next:Profile) {
    if active.pending.is_some(){return;}
    if let Some(graph)=active.graph.as_mut() {
        if graph.profile.snapshot==previous.snapshot {graph.profile=next;}
    }
}
fn identity_set(values:&[Expected])->BTreeMap<&str,(&str,&str)> {
    values.iter().map(|entry|(entry.plugin_id.as_str(),(entry.instance_id.as_str(),entry.revision.as_str()))).collect()
}
fn inside(path:&str,branch:&str)->bool {path.strip_prefix(branch).is_some_and(|suffix|suffix.starts_with(':'))}
fn affected(old:&Graph,next:&Profile,next_specs:&[Spec],life:&Lifecycle)->HashSet<String> {
    let mut changed=HashSet::new();
    for spec in &old.specs {
        if next_specs.iter().find(|next|next.manifest.id==spec.manifest.id)!=Some(spec) {changed.insert(spec.manifest.id.clone());}
        if spec.enabled && !life.snapshot().iter().any(|instance|instance.plugin_id==spec.manifest.id) {changed.insert(spec.manifest.id.clone());}
    }
    let hashes=|profile:&Profile|profile.snapshot["files"].as_array().into_iter().flatten().filter_map(|file|Some((file["source"].as_str()?.to_owned(),file["hash"].as_str()?.to_owned()))).collect::<BTreeMap<_,_>>();
    let old_hashes=hashes(&old.profile);let next_hashes=hashes(next);
    let sources:HashSet<_>=old_hashes.keys().chain(next_hashes.keys()).filter(|source|old_hashes.get(*source)!=next_hashes.get(*source)).collect();
    for branch in old.profile.includes.iter().chain(&next.includes).filter(|branch|sources.contains(&branch.source)) {
        for spec in old.specs.iter().chain(next_specs) {if inside(&spec.path,&branch.entry_id) {changed.insert(spec.manifest.id.clone());}}
    }
    loop {
        let provided:HashSet<_>=old.specs.iter().chain(next_specs).filter(|spec|changed.contains(&spec.manifest.id)).flat_map(|spec|spec.manifest.modules.iter().flat_map(|module|module.provides.iter().map(|service|service.service_id.as_str()))).collect();
        let consumers:Vec<_>=old.specs.iter().chain(next_specs).filter(|spec|spec.enabled && !changed.contains(&spec.manifest.id) && spec.manifest.modules.iter().any(|module|module.requires.iter().any(|requirement|provided.contains(requirement.service_id.as_str())))).map(|spec|spec.manifest.id.clone()).collect();
        if consumers.is_empty(){break;}changed.extend(consumers);
    }
    changed
}
pub(crate) fn begin(active:&mut ActiveProfile,next:Profile,db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,expected:Vec<Expected>)->Result<Begin> {
    if active.pending.is_some(){return Err(conflict("Another subtree reload is pending"));}
    let full=||Begin{full_reload:true,token:None,stop:Vec::new()};
    let Some(graph)=active.graph.as_ref() else{return Ok(full());};
    if expected.len()!=graph.bindings.len() || identity_set(&expected)!=identity_set(&graph.bindings) {return Err(conflict("Application graph was replaced"));}
    if graph.profile.name!=next.name || serde_json::to_value(&graph.profile.nodes).unwrap()!=serde_json::to_value(&next.nodes).unwrap()
        || serde_json::to_value(&graph.profile.host_entries).unwrap()!=serde_json::to_value(&next.host_entries).unwrap() {return Ok(full());}
    builtins::validate_profile(db,&next)?;
    let next_specs=specs(&next,db)?;let changed=affected(graph,&next,&next_specs,life);
    let instances=life.snapshot();
    for binding in &graph.bindings {
        if let Some(instance)=instances.iter().find(|instance|instance.plugin_id==binding.plugin_id) {
            if instance.instance_id!=binding.instance_id || instance.revision!=binding.revision {return Err(conflict("A frontend identity was replaced"));}
            if changed.contains(&binding.plugin_id) && instance.state!=RuntimeState::Stopping {life.authorize(&binding.plugin_id,&binding.instance_id,None)?;}
        }
    }
    let mut stop:Vec<_>=graph.bindings.iter().rev().filter(|binding|changed.contains(&binding.plugin_id)).map(|binding|binding.plugin_id.clone()).collect();
    for id in &changed {if !stop.contains(id){stop.push(id.clone());}}
    let token=uuid::Uuid::new_v4().to_string();
    for binding in graph.bindings.iter().filter(|binding|changed.contains(&binding.plugin_id)) {
        if instances.iter().any(|instance|instance.instance_id==binding.instance_id) {life.request_stop(&binding.plugin_id,&binding.instance_id)?;}
    }
    active.pending=Some(Ticket{token:token.clone(),generation:graph.generation.clone(),profile:next,specs:next_specs,affected:changed});
    Ok(Begin{full_reload:false,token:Some(token),stop})
}
pub(crate) fn cancel(active:&mut ActiveProfile,token:&str) {
    if active.pending.as_ref().is_some_and(|pending|pending.token==token){active.pending=None;}
}
pub(crate) fn commit(active:&mut ActiveProfile,db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,token:&str)->Result<Commit> {
    if !active.pending.as_ref().is_some_and(|pending|pending.token==token){return Err(conflict("Subtree reload token is no longer current"));}
    let pending=active.pending.take().unwrap();
    let graph=active.graph.as_ref().filter(|graph|graph.generation==pending.generation).ok_or_else(||conflict("Application graph changed during reload"))?;
    builtins::validate_profile(db,&pending.profile)?;
    if specs(&pending.profile,db)?!=pending.specs {return Err(conflict("Plugin admission changed during reload"));}
    let instances=life.snapshot();
    if instances.iter().any(|instance|pending.affected.contains(&instance.plugin_id)){return Err(conflict("Affected identities have not finished cleanup"));}
    for binding in graph.bindings.iter().filter(|binding|!pending.affected.contains(&binding.plugin_id)) {
        if !instances.iter().any(|instance|instance.plugin_id==binding.plugin_id && instance.instance_id==binding.instance_id && instance.revision==binding.revision) {return Err(conflict("An unaffected frontend identity changed"));}
    }
    let activations=builtins::activate_subset(life,db,&pending.profile,&pending.affected)?;
    let mut bindings:Vec<_>=graph.bindings.iter().filter(|binding|!pending.affected.contains(&binding.plugin_id)).cloned().collect();bindings.extend(activations.iter().map(Expected::from));
    bindings.sort_by_key(|binding|pending.specs.iter().position(|spec|spec.manifest.id==binding.plugin_id).unwrap_or(usize::MAX));
    let order=pending.specs.iter().filter(|spec|spec.enabled).map(|spec|spec.manifest.id.clone()).collect();
    let include_paths=pending.profile.includes.iter().map(|entry|entry.entry_id.clone()).collect();let snapshot=pending.profile.snapshot.clone();
    active.graph=Some(Graph{generation:uuid::Uuid::new_v4().to_string(),profile:pending.profile,specs:pending.specs,bindings});
    Ok(Commit{activations,order,include_paths,snapshot})
}


