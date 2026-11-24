use super::*;
use sha2::{Digest,Sha256};
#[derive(Debug,Clone,Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct NativeMedia{pub path:PathBuf,pub bytes:u64,pub sha256:String}
fn failed()->String{"标准音源媒体校验失败。".into()}
fn extension(path:&Path,files:&crate::plugin_host::storage_files::TaskFiles)->Result<&'static str,String>{
 files.edit(path,|path|{use lofty::{probe::Probe,file::FileType};let kind=Probe::open(path).map_err(|_|failed())?.guess_file_type().map_err(|_|failed())?.file_type().ok_or_else(failed)?;
 match kind{FileType::Aac=>Ok("aac"),FileType::Aiff=>Ok("aiff"),FileType::Ape=>Ok("ape"),FileType::Flac=>Ok("flac"),FileType::Mpeg=>Ok("mp3"),FileType::Mp4=>Ok("m4a"),FileType::Mpc=>Ok("mpc"),FileType::Opus=>Ok("opus"),FileType::Vorbis|FileType::Speex=>Ok("ogg"),FileType::Wav=>Ok("wav"),FileType::WavPack=>Ok("wv"),_=>Err(failed())}})
}
fn copy_into(media:&NativeMedia,source:&crate::plugin_host::storage_files::TaskFiles,output:&mut crate::plugin_host::storage_files::PendingFile,report:&mut impl FnMut(u8)->Result<(),String>)->Result<(),String>{
 report(0)?;
 if media.bytes==0 || media.bytes>crate::plugin_host::remote::media::MAX_MEDIA as u64 || media.sha256.len()!=64 || !media.sha256.bytes().all(|byte|byte.is_ascii_hexdigit()){return Err(failed());}
 let mut input=source.open(&media.path).map_err(|_|failed())?;if input.len().map_err(|_|failed())?!=media.bytes{return Err(failed());}
 let mut digest=Sha256::new();let mut total=0u64;let mut buffer=[0u8;65536];
 loop{report(((total*90/media.bytes).min(90)) as u8)?;let size=input.read(&mut buffer).map_err(|_|failed())?;if size==0{break;}total=total.checked_add(size as u64).filter(|value|*value<=media.bytes).ok_or_else(failed)?;output.write_all(&buffer[..size]).map_err(|error|error.to_string())?;digest.update(&buffer[..size]);}
 if total!=media.bytes || format!("{:x}",digest.finalize())!=media.sha256{return Err(failed());}
 output.sync_all().map_err(|error|error.to_string())?;report(92)
}
pub(super) fn download(request:ResolvedDownloadTrackRequest,mut report:impl FnMut(u8)->Result<(),String>)->Result<DownloadTrackResult,String>{
 if !request.url.is_empty(){return Err(failed());}
 let media=request.native_media.as_ref().ok_or_else(failed)?;
 let source=crate::plugin_host::storage_files::TaskFiles::new(media.path.parent().ok_or_else(failed)?.to_path_buf()).map_err(|_|failed())?;
 let files=crate::plugin_host::storage_files::TaskFiles::new(PathBuf::from(request.download_dir.trim())).map_err(|error|error.to_string())?;
 report(0)?;let suffix=extension(&media.path,&source)?;let stem=make_download_stem(&request);
 let mut pending=files.begin().map_err(|error|error.to_string())?;copy_into(media,&source,&mut pending,&mut report)?;
 let client=reqwest::blocking::Client::builder().timeout(Duration::from_secs(90)).user_agent(AUDIO_DOWNLOAD_USER_AGENT).build().map_err(|error|error.to_string())?;
 let artwork=download_artwork(&client,request.artwork.as_deref());report(94)?;
 let (pending,fallback)=write_audio_metadata_safely(&files,pending,&request,artwork);report(96)?;
 let path=pending.finish(&stem,suffix).map_err(|error|error.to_string())?;
 complete_download(&files,path,&request,fallback)
}


