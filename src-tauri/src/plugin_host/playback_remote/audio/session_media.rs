use crate::plugin_host::storage_files::{ReadDescriptor, SessionReader};

#[derive(serde::Serialize,serde::Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(super) struct PlaySessionPayload {
    pub file: ReadDescriptor,
    pub source_id: String,
    #[serde(default)] pub fade: bool,
    pub fade_duration_ms: Option<u64>,
    #[serde(default)]
    pub paused_position: Option<crate::models::plugin_host::time::MediaSeconds>,
}



impl super::AudioWorkerState {
    pub(crate) fn register_file_reader(&self, reader:crate::plugin_host::storage_files::Reader)->Result<ReadDescriptor,String>{
        use crate::plugin_host::storage_files::{ReadSessions,ReadTransport};
        let worker=uuid::Uuid::new_v4().to_string();let sessions=std::sync::Arc::new(std::sync::Mutex::new(ReadSessions::default()));
        let(session,size)=sessions.lock().map_err(|_|"Read sessions unavailable")?.insert(&worker,reader).map_err(|_|"Unable to create file session")?;
        let channel=ReadTransport::start(worker,sessions).map_err(|_|"Unable to start file channel")?;
        let descriptor=ReadDescriptor{address:channel.address,token:channel.token.clone(),session,size};
        let mut channels=self.file_channels.lock().map_err(|_|"File channels unavailable")?;
        if channels.len()>=8{return Err("Unconfirmed file session limit reached".into());}
        channels.push(channel);Ok(descriptor)
    }
    pub(crate) fn discard_file_channel(&self,token:&str){
        if let Ok(mut channels)=self.file_channels.lock(){channels.retain(|channel|channel.token!=token);}
    }
    pub(crate) fn retire_file_channels(&self,keep_latest:bool,delay_ms:u64)->Result<(),String>{
        let mut channels=self.file_channels.lock().map_err(|_|"File channels unavailable")?;
        let retained=if keep_latest{channels.pop()}else{None};
        let old=std::mem::take(&mut *channels);if let Some(current)=retained{channels.push(current);}
        if !old.is_empty(){
            let closing=self.closing.clone();
            std::thread::spawn(move||{
                let deadline=std::time::Instant::now()+std::time::Duration::from_millis(delay_ms.min(31000));
                while !closing.load(std::sync::atomic::Ordering::Acquire) && std::time::Instant::now()<deadline{std::thread::sleep(std::time::Duration::from_millis(10));}
                for channel in old{let _=channel.shutdown(std::time::Duration::from_secs(1));}
            });
        }
        Ok(())
    }


}

/// Audio worker decoder for host-issued file sessions. No disk-path fallback.
pub(crate) fn decode(descriptor: ReadDescriptor) -> Result<rodio::Decoder<SessionReader>, String> {
    let reader=SessionReader::new(descriptor.address,descriptor.token,descriptor.session,descriptor.size)
        .map_err(|_|"Invalid file read session".to_string())?;
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(||
        rodio::Decoder::builder().with_byte_len(descriptor.size).with_data(reader).build()
    )).map_err(|_|"Audio session decoder failed".to_string())?
        .map_err(|_|"Unable to decode file read session".to_string())
}


