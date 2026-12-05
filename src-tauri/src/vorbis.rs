use super::{sample_trim::sample_request_bytes, MAX_MEDIA_BYTES};
use std::num::{NonZeroU32, NonZeroU8};
use tauri::ipc::{Request, Response};
use vorbis_rs::{VorbisBitrateManagementStrategy, VorbisDecoder, VorbisEncoderBuilder};

struct Pcm {
    rate: NonZeroU32,
    channels: NonZeroU8,
    samples: Vec<Vec<f32>>,
}

fn read_pcm(bytes: &[u8]) -> Result<Pcm, String> {
    let mut decoder = VorbisDecoder::<&[u8]>::new(bytes).map_err(|error| error.to_string())?;
    let rate = decoder.sampling_frequency();
    let channels = decoder.channels();
    if channels.get() > 2 || rate.get() > 192_000 {
        return Err("The Vorbis sample must be mono or stereo at up to 192 kHz.".into());
    }
    let mut samples = vec![Vec::new(); channels.get() as usize];
    let max_frames = 30 * rate.get() as usize;
    while let Some(block) = decoder.decode_audio_block().map_err(|error| error.to_string())? {
        for (channel, decoded) in samples.iter_mut().zip(block.samples()) {
            if channel.len() + decoded.len() > max_frames {
                return Err("Only samples up to 30 seconds can be checked.".into());
            }
            channel.extend_from_slice(decoded);
        }
    }
    Ok(Pcm { rate, channels, samples })
}

fn encode_pcm(pcm: &Pcm, start: usize, serial: i32) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    let mut encoder = VorbisEncoderBuilder::new_with_serial(pcm.rate, pcm.channels, &mut bytes, serial)
        .bitrate_management_strategy(VorbisBitrateManagementStrategy::QualityVbr { target_quality: 0.6 })
        .build().map_err(|error| error.to_string())?;
    let samples: Vec<_> = pcm.samples.iter().map(|channel| &channel[start..]).collect();
    encoder.encode_audio_block(&samples).map_err(|error| error.to_string())?;
    encoder.finish().map_err(|error| error.to_string())?;
    Ok(bytes)
}

#[tauri::command]
pub(super) async fn decode_vorbis(request: Request<'_>) -> Result<Response, String> {
    let bytes = sample_request_bytes(&request, MAX_MEDIA_BYTES)?.into_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let pcm = read_pcm(&bytes)?;
        // A rate and channel count followed by one contiguous f32 array per channel.
        let mut buffer = Vec::with_capacity(8 + pcm.samples[0].len() * pcm.samples.len() * 4);
        buffer.extend(pcm.rate.get().to_le_bytes());
        buffer.extend(u32::from(pcm.channels.get()).to_le_bytes());
        for value in pcm.samples.into_iter().flatten() {
            buffer.extend(value.to_le_bytes());
        }
        Ok(Response::new(buffer))
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
pub(super) async fn trim_vorbis(request: Request<'_>) -> Result<Response, String> {
    let cut = request.headers().get("x-hsu-cut-frame").and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<usize>().ok()).filter(|&cut| cut > 0).ok_or("Invalid Vorbis cut.")?;
    let bytes = sample_request_bytes(&request, MAX_MEDIA_BYTES)?.into_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let pcm = read_pcm(&bytes)?;
        let kept = pcm.samples[0].len().checked_sub(cut).ok_or("Invalid Vorbis cut.")?;
        if kept * 1000 < 25 * pcm.rate.get() as usize {
            return Err("The trimmed sample would be shorter than 25 ms.".into());
        }
        let serial = bytes.get(14..18).and_then(|slice| slice.try_into().ok())
            .map(i32::from_le_bytes).ok_or("Invalid Ogg stream header.")?;
        encode_pcm(&pcm, cut, serial).map(Response::new)
    }).await.map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn short_stereo_vorbis_keeps_every_frame_after_the_cut() {
        let rate = NonZeroU32::new(44100).unwrap();
        let channels = NonZeroU8::new(2).unwrap();
        let signal: Vec<_> = (0..4410).map(|frame| {
            if frame < 970 { 0.0 } else { (frame as f32 * 0.2).sin() * 0.6 }
        }).collect();
        let source = Pcm { rate, channels, samples: vec![signal.clone(), signal] };
        let decoded = read_pcm(&encode_pcm(&source, 0, 1).unwrap()).unwrap();
        assert_eq!(decoded.samples[0].len(), 4410);
        let trimmed = read_pcm(&encode_pcm(&decoded, 880, 1).unwrap()).unwrap();
        assert_eq!(trimmed.rate, rate);
        assert_eq!(trimmed.channels, channels);
        assert_eq!(trimmed.samples[0].len(), 3530);
        assert_eq!(trimmed.samples[1].len(), 3530);
    }
}
