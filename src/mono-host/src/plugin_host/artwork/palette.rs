//! Palette business computation; Canvas sampling remains a frontend rendering operation.
use crate::{models::{plugin_host::{HostError,Result},sqlite_domain::Owner,storage_memory::MemorySlot},plugin_host::storage::{domain::Domains,sqlite::Control}};
use base64::{Engine,engine::general_purpose::STANDARD};
use serde_json::{Value,json};
use sha2::{Digest,Sha256};

pub(super) fn read(domains:&Domains,params:&Value,control:&Control)->Result<Value>{
 let encoded=params["pixels"].as_str().ok_or_else(||HostError::invalid("Missing artwork sample"))?;
 let bytes=STANDARD.decode(encoded).map_err(|_|HostError::invalid("Invalid artwork sample"))?;
 if bytes.len()!=48*48*4{return Err(HostError::invalid("Artwork sample must be 48x48 RGBA"));}
 let key=format!("{:x}",Sha256::digest(&bytes));
 domains.cached(Owner::Host,MemorySlot::ArtworkPalette,json!(key),control,||Ok(json!(calculate(&bytes))))
}
#[derive(Default)]
struct Bucket {rgb:[u64;3],count:u64,score:f64,first:usize}
fn calculate(pixels:&[u8])->Vec<String>{
 let mut buckets=std::collections::BTreeMap::<u16,Bucket>::new();
 for(index,pixel)in pixels.chunks_exact(4).enumerate(){
  if pixel[3]<160{continue;}
  let(red,green,blue)=(pixel[0] as f64,pixel[1] as f64,pixel[2] as f64);
  let max=red.max(green).max(blue);let min=red.min(green).min(blue);let lightness=(max+min)/510.0;
  if !(0.035..=0.97).contains(&lightness){continue;}
  let saturation=if max==min{0.0}else{(max-min)/(255.0-(max+min-255.0).abs())};
  let weight=(0.72+saturation*0.72)*if lightness>0.88 || lightness<0.1{0.48}else{1.0};
  let key=((pixel[0] as u16>>5)<<6)|((pixel[1] as u16>>5)<<3)|(pixel[2] as u16>>5);
  let bucket=buckets.entry(key).or_insert_with(||Bucket{first:index,..Bucket::default()});
  for(channel,sum)in bucket.rgb.iter_mut().enumerate(){*sum+=pixel[channel] as u64;}bucket.count+=1;bucket.score+=weight;
 }
 let mut buckets=buckets.into_values().collect::<Vec<_>>();
 buckets.sort_by(|a,b|b.score.total_cmp(&a.score).then(a.first.cmp(&b.first)));
 let mut colors=Vec::<[f64;3]>::new();
 for bucket in buckets{
  let color=bucket.rgb.map(|channel|channel as f64/bucket.count as f64);
  if colors.iter().any(|old|old.iter().zip(color).map(|(a,b)|(a-b).powi(2)).sum::<f64>().sqrt()<54.0){continue;}
  colors.push(color);if colors.len()>=8{break;}
 }
 colors.into_iter().map(|color|format!("#{:02x}{:02x}{:02x}",color[0].round() as u8,color[1].round() as u8,color[2].round() as u8)).collect()
}


