//! Protocol-neutral declarations attached to existing Remote business methods.
//! Metadata is opaque to the Host; interested consumers interpret it.
use crate::models::plugin_host::{HostError,Result};
use serde::{Deserialize,Serialize};
use serde_json::Value;
use std::collections::HashSet;

#[derive(Debug,Clone,Deserialize,Serialize)]
#[serde(deny_unknown_fields)]
pub struct Contribution { pub extension:String,pub id:String,pub method:String,pub metadata:Value }
fn invalid()->HostError{HostError::invalid("Invalid Remote contribution declaration")}
pub fn valid_extension(value:&str)->bool{value.contains('.') && crate::identifiers::valid_name(value)}
fn valid_id(value:&str)->bool{
    !value.is_empty() && value.len()<=128 && value.as_bytes()[0].is_ascii_alphanumeric()
        && value.bytes().all(|c|c.is_ascii_alphanumeric() || b"._-".contains(&c))
}
// Bound opaque JSON independently of any extension's protocol rules.
fn bounded(value:&Value,depth:usize,budget:&mut usize)->bool{
    if depth>16 || *budget==0{return false;}*budget-=1;
    match value{Value::Object(fields)=>fields.len()<=128 && fields.iter().all(|(key,value)|!key.is_empty() && key.len()<=128 && !key.chars().any(char::is_control) && bounded(value,depth+1,budget)),
        Value::Array(items)=>items.len()<=256 && items.iter().all(|value|bounded(value,depth+1,budget)),
        _=>true}
}
pub fn read(service:&Value)->Result<Vec<Contribution>>{
    let Some(value)=service.get("contributions") else{return Ok(Vec::new())};
    let items=value.as_array().filter(|items|!items.is_empty()&&items.len()<=64).ok_or_else(invalid)?;
    if serde_json::to_vec(value).map_err(|_|invalid())?.len()>16*1024{return Err(invalid());}
    let mut keys=HashSet::new();let mut result=Vec::with_capacity(items.len());
    for item in items{
        let contribution:Contribution=serde_json::from_value(item.clone()).map_err(|_|invalid())?;
        let method=service["methods"].get(&contribution.method).ok_or_else(invalid)?;
        let mut budget=4096;
        if !valid_extension(&contribution.extension)||!valid_id(&contribution.id)
            ||!keys.insert((contribution.extension.clone(),contribution.id.clone()))
            ||!contribution.metadata.is_object()||!bounded(&contribution.metadata,0,&mut budget)
            ||serde_json::to_vec(method).map_err(|_|invalid())?.len()>16*1024{return Err(invalid());}
        result.push(contribution);
    }
    result.sort_by(|a,b|(&a.extension,&a.id).cmp(&(&b.extension,&b.id)));
    Ok(result)
}

#[cfg(test)]
mod tests{
    use super::*;use serde_json::json;
    #[test]
    fn remote_contract_accepts_generic_contributions_not_protocol_specific_fields(){
        use crate::models::plugin_host::ServiceExport;
        let exports=[ServiceExport{service_id:"org.example.service".into(),version:"1.0.0".into()}];
        let mut service=json!({"serviceId":"org.example.service","version":"1.0.0","methods":{"query":{"input":{"type":"object"},"output":{"type":"object"}}},"contributions":[{"extension":"org.example.adapter","id":"query","method":"query","metadata":{"any":"format"}}]});
        assert!(super::super::contract::methods(&json!([service.clone()]),&exports).is_ok());
        service.as_object_mut().unwrap().remove("contributions");service["mcp"]=json!({"tools":[]});
        assert!(super::super::contract::methods(&json!([service]),&exports).is_err());
    }
    #[test]
    fn arbitrary_extension_metadata_is_opaque_and_method_scoped(){
        let mut service=json!({"methods":{"query":{"input":{"type":"object"},"output":{"type":"object"}}},"contributions":[
            {"extension":"org.example.adapter","id":"schema.query","method":"query","metadata":{"protocol":"custom","flags":[true,"anything"],"nested":{"key":10}}},
            {"extension":"org.example.other","id":"schema.query","method":"query","metadata":{"different":true}}]});
        let entries=read(&service).unwrap();assert_eq!(entries.len(),2);assert_eq!(entries[0].metadata["nested"]["key"],10);
        service["contributions"][1]["extension"]=json!("org.example.adapter");assert!(read(&service).is_err());
        service["contributions"][1]["id"]=json!("other");service["contributions"][1]["method"]=json!("missing");assert!(read(&service).is_err());
        service["contributions"][1]["method"]=json!("query");service["contributions"][1]["metadata"]=json!([1,2]);assert!(read(&service).is_err());
        service["contributions"][1]["metadata"]=json!({"huge":"x".repeat(17000)});assert!(read(&service).is_err());
    }
}
