use crate::models::plugin_host::{HostError,Result};
use crate::plugin_host::remote::schema::Schema;
use serde_json::Value;
#[derive(Clone)]
pub(super) struct Declaration { pub defaults:Value, schema:Schema }
pub(super) fn merge(target:&mut Value,patch:&Value){if let(Some(target),Some(patch))=(target.as_object_mut(),patch.as_object()){for(key,value)in patch{if let Some(current)=target.get_mut(key){merge(current,value);}else{target.insert(key.clone(),value.clone());}}}else{*target=patch.clone();}}
impl Declaration {
 pub fn new(defaults:Value,schema:&Value)->Result<Self>{let schema=Schema::parse(schema).ok_or_else(||HostError::invalid("Invalid settings schema"))?;if !defaults.is_object() || !schema.accepts(&defaults){return Err(HostError::invalid("Settings defaults do not match schema"));}Ok(Self{defaults,schema})}
 pub fn read(&self,stored:Option<Value>)->Result<Value>{let mut value=self.defaults.clone();if let Some(stored)=stored{merge(&mut value,&stored);}self.validate(value)}
 pub fn update(&self,mut value:Value,patch:&Value)->Result<Value>{merge(&mut value,patch);self.validate(value)}
 fn validate(&self,value:Value)->Result<Value>{if !value.is_object() || !self.schema.accepts(&value){return Err(HostError::invalid("Settings value does not match schema"));}Ok(value)}
}
