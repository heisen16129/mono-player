//! In-process decode -> PCM -> pitch-preserving tempo/loudness -> MP3.
use super::{input, Options};
use super::Audio;
use rodio::{Source, source::UniformSourceIterator};
use rump3::{BitrateMode, Encoder, EncoderOptions};
use std::{io, time::Duration};

const RATE:u32=44_100;
const CHANNELS:u16=2;
const BLOCK:usize=4096*CHANNELS as usize;

fn cancelled()->io::Error {io::Error::new(io::ErrorKind::Interrupted,"Audio conversion cancelled")}

/// Emit bounded MP3 chunks and return an optional rewritten Info header for a
/// seekable output. The source belongs to the plugin HTTP worker, not Mono's
/// active playback sink; converting a speaker stream cannot seek local playback.
pub(super) fn encode(
    audio:&Audio, options:Options, listener_port:u16, info_frame:bool,
    alive:impl Fn()->bool+Send+Sync+'static, mut emit:impl FnMut(&[u8])->input::Result<()>,
)->input::Result<Vec<u8>> {
    let alive=std::sync::Arc::new(alive);
    let mut source=input::decode(audio,listener_port,alive.clone())?;
    let mut skip=0u64;
    if options.seek>0.0 {
        // Prefer sample-accurate decoder seeking. For non-range HTTP streams
        // reopen from the beginning and discard PCM until the requested time.
        if source.try_seek(Duration::from_secs_f64(options.seek)).is_err() {
            source=input::decode(audio,listener_port,alive.clone())?;
            skip=(options.seek*f64::from(RATE)).round() as u64 * u64::from(CHANNELS);
        }
    }
    let mut source=UniformSourceIterator::new(source,CHANNELS,RATE);
    while skip>0 {
        if !alive(){return Err(cancelled().into());}
        let count=skip.min(BLOCK as u64) as usize;
        for _ in 0..count {if source.next().is_none(){return Err(io::Error::new(io::ErrorKind::UnexpectedEof,"Seek is beyond the audio duration").into());}}
        skip-=count as u64;
    }
    let mut encoder=Encoder::new(RATE,CHANNELS as usize,EncoderOptions{bitrate:Some(BitrateMode::Cbr(192)),complexity:3,info_frame,..EncoderOptions::default()})?;
    let mut tempo=if options.speed!=1.0 {
        let mut processor=wsola::TimeStretch::new(RATE,CHANNELS)?;processor.set_tempo(options.speed as f32);Some(processor)
    }else{None};
    let mut loudness=if options.normalize {Some(Normalizer::new()?)}else{None};
    let mut output=Vec::new();let mut pcm=Vec::with_capacity(BLOCK);
    let mut samples=0u64;
    let mut write_pcm=|pcm:&mut [f32]|->input::Result<()> {
        if !alive(){return Err(cancelled().into());}
        if pcm.is_empty(){return Ok(());}
        if let Some(normalizer)=&mut loudness {normalizer.apply(pcm)?;}
        samples+=pcm.len() as u64;
        encoder.encode(pcm,&mut output)?;
        if !output.is_empty(){emit(&output)?;output.clear();}
        Ok(())
    };
    loop {
        if !alive(){return Err(cancelled().into());}
        pcm.clear();pcm.extend(source.by_ref().take(BLOCK).map(|sample|if sample.is_finite(){sample.clamp(-1.0,1.0)}else{0.0}));
        pcm.truncate(pcm.len()/usize::from(CHANNELS)*usize::from(CHANNELS));
        if pcm.is_empty(){break;}
        if let Some(processor)=&mut tempo {
            processor.push(&pcm);
            loop {let mut block=processor.pull(BLOCK);if block.is_empty(){break;}write_pcm(&mut block)?;}
        }else{write_pcm(&mut pcm)?;}
    }
    if let Some(processor)=&mut tempo {write_pcm(&mut processor.flush())?;}
    if samples==0 {return Err(io::Error::new(io::ErrorKind::UnexpectedEof,"No audio at requested position").into());}
    let info=encoder.finish(&mut output)?;
    if !output.is_empty(){emit(&output)?;}
    Ok(info)
}

/// EBU R128 measurement with a smoothed gain and true-peak ceiling. Silence
/// stays silent; do not amplify an undefined loudness reading. For streams the
/// meter adapts as samples arrive instead of buffering an entire radio session.
struct Normalizer {meter:ebur128::EbuR128,gain:f64}
impl Normalizer {
    fn new()->input::Result<Self> {Ok(Self{meter:ebur128::EbuR128::new(u32::from(CHANNELS),RATE,ebur128::Mode::I | ebur128::Mode::TRUE_PEAK | ebur128::Mode::HISTOGRAM)?,gain:1.0})}
    fn apply(&mut self,pcm:&mut [f32])->input::Result<()> {
        self.meter.add_frames_f32(pcm)?;
        let ceiling=10f64.powf(-1.5/20.0);
        let peak=(0..u32::from(CHANNELS)).map(|channel|self.meter.prev_true_peak(channel).unwrap_or(0.0)).fold(0.0,f64::max);
        let target=self.meter.loudness_global().ok().filter(|value|value.is_finite()).map(|value|10f64.powf((-16.0-value).clamp(-24.0,24.0)/20.0)).unwrap_or(1.0);
        let peak_limit=if peak>0.0{ceiling/peak}else{1.0};
        let target=target.min(peak_limit);
        let next=(self.gain+(target-self.gain)*0.2).min(peak_limit);
        let start=self.gain.min(peak_limit);let len=pcm.len().max(1) as f64;
        for (index,sample) in pcm.iter_mut().enumerate(){let gain=start+(next-start)*index as f64/len;*sample=(f64::from(*sample)*gain).clamp(-ceiling,ceiling) as f32;}
        self.gain=next;Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn silent_wav(seconds:u32)->std::path::PathBuf {
        let frames=8000*seconds;let size=frames*2;
        let mut bytes=Vec::new();bytes.extend_from_slice(b"RIFF");bytes.extend_from_slice(&(36+size).to_le_bytes());bytes.extend_from_slice(b"WAVEfmt ");
        bytes.extend_from_slice(&16u32.to_le_bytes());bytes.extend_from_slice(&1u16.to_le_bytes());bytes.extend_from_slice(&1u16.to_le_bytes());
        bytes.extend_from_slice(&8000u32.to_le_bytes());bytes.extend_from_slice(&16000u32.to_le_bytes());bytes.extend_from_slice(&2u16.to_le_bytes());bytes.extend_from_slice(&16u16.to_le_bytes());bytes.extend_from_slice(b"data");bytes.extend_from_slice(&size.to_le_bytes());bytes.resize(44+size as usize,0);
        let path=std::env::temp_dir().join(format!("mono-native-transcode-{}.wav",uuid::Uuid::new_v4()));std::fs::write(&path,bytes).unwrap();path
    }
    #[test]
    fn native_mp3_seek_tempo_and_silence() {
        let path=silent_wav(4);let audio=Audio::File(path.clone());
        for (speed,normalize,expected) in [(1.0,false,3.0),(1.5,true,2.0),(0.5,true,6.0)] {
            let mut data=Vec::new();let begin=std::time::Instant::now();
            let header=encode(&audio,Options{seek:1.0,speed,normalize},0,true,||true,|chunk|{data.extend_from_slice(chunk);Ok(())}).unwrap();
            data[..header.len()].copy_from_slice(&header);
            // Decode independently with Mono's existing Rodio/Symphonia decoder.
            let decoder=rodio::Decoder::try_from(std::io::Cursor::new(data.clone())).unwrap();
            assert_eq!(decoder.sample_rate(),RATE);assert_eq!(decoder.channels(),CHANNELS);
            let count=decoder.count();let actual=count as f64/f64::from(RATE)/f64::from(CHANNELS);
            assert!((actual-expected).abs()<0.16,"tempo {speed}: actual duration {actual}, expected {expected}");
            let independent=rump3::decode_all(&data).unwrap();
            assert!(independent.samples.iter().all(|value|value.is_finite()&&value.abs()<0.001),"silence must remain silent");
            eprintln!("native MP3 seek=1 tempo={speed} normalize={normalize}: {actual:.3}s, encoded in {:?}",begin.elapsed());
        }
        let _=std::fs::remove_file(path);
    }
    #[test]
    fn loudness_stage_reaches_target_without_clipping() {
        // Numerical PCM fixture only: verify the meter and gain, not a song.
        for amplitude in [0.02f32,0.65] {
            let mut stage=Normalizer::new().unwrap();
            let mut out=ebur128::EbuR128::new(2,RATE,ebur128::Mode::I | ebur128::Mode::TRUE_PEAK).unwrap();
            let mut rng=0x12345678u32;
            for _ in 0..120 {
                let mut block=Vec::new();for _ in 0..BLOCK/2 {rng=rng.wrapping_mul(1664525).wrapping_add(1013904223);let sample=((rng>>8) as f32/8388608.0-1.0)*amplitude;block.extend_from_slice(&[sample,sample]);}
                stage.apply(&mut block).unwrap();out.add_frames_f32(&block).unwrap();
            }
            let db=out.loudness_global().unwrap();let peak=out.true_peak(0).unwrap();
            eprintln!("normalizer fixture amplitude={amplitude}: {db:.2} LUFS, peak={peak:.3}");
            assert!((db+16.0).abs()<4.0,"unexpected normalized loudness: {db}");assert!(peak<=1.0,"normalized peak clips");
        }
    }
}
