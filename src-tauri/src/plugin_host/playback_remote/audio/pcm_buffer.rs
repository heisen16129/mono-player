use rodio::{Source, source::SeekError};
use std::{io, sync::{mpsc, Arc, atomic::{AtomicBool, Ordering}}, time::Duration};
struct Chunk { generation:u64, samples:Vec<f32> }
struct Seek { generation:u64, position:Duration, reply:mpsc::Sender<Result<(),SeekError>> }
pub(super) struct PcmBuffer {
    chunks:mpsc::Receiver<Chunk>, commands:mpsc::Sender<Seek>, stopped:Arc<AtomicBool>,
    current:std::vec::IntoIter<f32>, generation:u64,
    channels:rodio::ChannelCount, rate:rodio::SampleRate, duration:Option<Duration>,
}
impl PcmBuffer {
    pub(super) fn new<S:Source<Item=f32>+Send+'static>(mut source:S)->io::Result<Self> {
        let channels=source.channels();let rate=source.sample_rate();let duration=source.total_duration();
        let count=((rate as usize/50).max(1))*channels as usize;
        let (send,chunks)=mpsc::sync_channel::<Chunk>(20);
        let (commands,requests)=mpsc::channel::<Seek>();
        let stopped=Arc::new(AtomicBool::new(false));let stop=stopped.clone();
        std::thread::Builder::new().name("audio-pcm-decode".into()).spawn(move|| {
            let mut generation=0;let mut pending=None;let mut ended=false;let mut sent_end=false;
            while !stop.load(Ordering::Acquire) {
                while let Ok(command)=requests.try_recv() {
                    let result=source.try_seek(command.position);
                    if result.is_ok(){generation=command.generation;pending=None;ended=false;sent_end=false;}
                    let _=command.reply.send(result);
                }
                if ended && pending.is_none(){std::thread::sleep(Duration::from_millis(1));continue;}
                if pending.is_none() {
                    let samples:Vec<_>=source.by_ref().take(count).collect();
                    ended=samples.len()<count;
                    pending=Some(Chunk{generation,samples});
                }
                match send.try_send(pending.take().unwrap()) {
                    Ok(())=>{if ended && !sent_end {pending=Some(Chunk{generation,samples:Vec::new()});sent_end=true;}},
                    Err(mpsc::TrySendError::Full(chunk))=>{pending=Some(chunk);std::thread::sleep(Duration::from_millis(1));},
                    Err(mpsc::TrySendError::Disconnected(_))=>break,
                }

            }
        })?;
        Ok(Self{chunks,commands,stopped,current:Vec::new().into_iter(),generation:0,channels,rate,duration})
    }
}
impl Iterator for PcmBuffer {
    type Item=f32;
    fn next(&mut self)->Option<f32>{
        loop {
            if let Some(sample)=self.current.next(){return Some(sample);}
            let started=std::time::Instant::now();
            let chunk=self.chunks.recv().ok()?;
            if started.elapsed()>=Duration::from_millis(3){eprintln!("[audio-pcm] buffer_wait elapsed_ms={}",started.elapsed().as_millis());}
            if chunk.generation!=self.generation{continue;}
            if chunk.samples.is_empty(){return None;}
            self.current=chunk.samples.into_iter();
        }
    }
}
impl Source for PcmBuffer {
    fn current_span_len(&self)->Option<usize>{Some(self.current.len().max(self.channels as usize))}
    fn channels(&self)->rodio::ChannelCount{self.channels}
    fn sample_rate(&self)->rodio::SampleRate{self.rate}
    fn total_duration(&self)->Option<Duration>{self.duration}
    fn try_seek(&mut self,position:Duration)->Result<(),SeekError>{
        let generation=self.generation.wrapping_add(1);let(reply,result)=mpsc::channel();
        self.commands.send(Seek{generation,position,reply}).map_err(|_|seek_error())?;
        result.recv().map_err(|_|seek_error())??;
        self.generation=generation;self.current=Vec::new().into_iter();Ok(())
    }
}
fn seek_error()->SeekError{SeekError::Other(Box::new(io::Error::new(io::ErrorKind::BrokenPipe,"PCM decoder stopped")))}
impl Drop for PcmBuffer{fn drop(&mut self){self.stopped.store(true,Ordering::Release);}}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preserves_samples_and_can_seek_after_end() {
        let samples:Vec<f32>=(0..10000).map(|i|i as f32/10000.).collect();
        let source=rodio::buffer::SamplesBuffer::new(2,48000,samples.clone());
        let mut buffered=PcmBuffer::new(source).unwrap();
        let decoded:Vec<_>=buffered.by_ref().collect();
        assert_eq!(decoded,samples);
        buffered.try_seek(Duration::ZERO).unwrap();
        assert_eq!(buffered.by_ref().take(100).collect::<Vec<_>>(),samples[..100]);
    }
}
