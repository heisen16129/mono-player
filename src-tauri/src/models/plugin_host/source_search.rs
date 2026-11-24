use super::{HostError,Result};
use serde::{Deserialize,Serialize};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD,Engine as _};
use sha2::{Digest,Sha256};
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct Search {pub capability:String,pub source_id:String,pub keyword:String,pub cursor:Option<String>,#[serde(default="default_limit")]pub limit:u32}
fn default_limit()->u32{30}
#[derive(Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Cursor {source_id:String,query_hash:String,capability:String,limit:u32,position:String}
fn invalid()->HostError{HostError::invalid("Search cursor does not match request")}
impl Search {
 fn hash(&self)->String{format!("{:x}",Sha256::digest(self.keyword.trim().as_bytes()))}
 pub(crate) fn position(&self)->Result<Option<String>>{
  if self.keyword.trim().is_empty() || self.keyword.len()>4096 || self.source_id.is_empty() || self.source_id.len()>256 || !(1..=100).contains(&self.limit){return Err(invalid());}
  let Some(cursor)=&self.cursor else{return Ok(None);};
  if cursor.len()>16384{return Err(invalid());}
  let cursor:Cursor=serde_json::from_slice(&URL_SAFE_NO_PAD.decode(cursor).map_err(|_|invalid())?).map_err(|_|invalid())?;
  if cursor.source_id!=self.source_id || cursor.query_hash!=self.hash() || cursor.capability!=self.capability || cursor.limit!=self.limit || cursor.position.len()>4096{return Err(invalid());}Ok(Some(cursor.position))
 }
 pub(crate) fn next(&self,position:Option<String>)->Result<Option<String>>{position.map(|position|{
  let cursor=Cursor{source_id:self.source_id.clone(),query_hash:self.hash(),capability:self.capability.clone(),limit:self.limit,position};
  serde_json::to_vec(&cursor).map(|bytes|URL_SAFE_NO_PAD.encode(bytes)).map_err(|_|invalid())
 }).transpose()}
}
