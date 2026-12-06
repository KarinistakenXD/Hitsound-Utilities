use super::{sample_trim::sample_request_bytes, MAX_MEDIA_BYTES};
use std::num::{NonZeroU32, NonZeroU8};
use tauri::ipc::{Request, Response};
use vorbis_rs::{VorbisBitrateManagementStrategy, VorbisDecoder, VorbisEncoderBuilder};

struct Pcm {
    rate: NonZeroU32,
    channels: NonZeroU8,
    samples: Vec<Vec<f32>>,
}

// Resolve checks short hitsounds; Optimize may re-encode longer samples.
const DELAY_MAX_SECONDS: u32 = 30;
const ENCODE_MAX_SECONDS: u32 = 180;
const MAX_TRANSFER_BYTES: u64 = 8 + 2 * 4 * 48_000 * ENCODE_MAX_SECONDS as u64;
const BITRATES: std::ops::RangeInclusive<u32> = 32_000..=500_000;

fn read_pcm(bytes: &[u8], max_seconds: u32) -> Result<Pcm, String> {
    let mut decoder = VorbisDecoder::<&[u8]>::new(bytes).map_err(|error| error.to_string())?;
    let rate = decoder.sampling_frequency();
    let channels = decoder.channels();
    if channels.get() > 2 || rate.get() > 192_000 {
        return Err("The Vorbis sample must be mono or stereo at up to 192 kHz.".into());
    }
    let mut samples = vec![Vec::new(); channels.get() as usize];
    let max_frames = max_seconds as usize * rate.get() as usize;
    while let Some(block) = decoder.decode_audio_block().map_err(|error| error.to_string())? {
        for (channel, decoded) in samples.iter_mut().zip(block.samples()) {
            if channel.len() + decoded.len() > max_frames {
                return Err(format!("Only samples up to {max_seconds} seconds can be read."));
            }
            channel.extend_from_slice(decoded);
        }
    }
    Ok(Pcm { rate, channels, samples })
}

fn encode_with(pcm: &Pcm, start: usize, serial: i32, strategy: VorbisBitrateManagementStrategy) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    let mut encoder = VorbisEncoderBuilder::new_with_serial(pcm.rate, pcm.channels, &mut bytes, serial)
        .bitrate_management_strategy(strategy)
        .build().map_err(|error| error.to_string())?;
    let samples: Vec<_> = pcm.samples.iter().map(|channel| &channel[start..]).collect();
    encoder.encode_audio_block(&samples).map_err(|error| error.to_string())?;
    encoder.finish().map_err(|error| error.to_string())?;
    Ok(bytes)
}

fn encode_pcm(pcm: &Pcm, start: usize, serial: i32) -> Result<Vec<u8>, String> {
    encode_with(pcm, start, serial, VorbisBitrateManagementStrategy::QualityVbr { target_quality: 0.6 })
}

/// Encodes at a target average bitrate in bit/s; Vorbis may vary it with the signal.
fn encode_at_bitrate(pcm: &Pcm, bitrate: u32) -> Result<Vec<u8>, String> {
    if !BITRATES.contains(&bitrate) {
        return Err("Choose a bitrate from 32 to 500 kbps.".into());
    }
    let serial = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)
        .map_or(1, |time| time.subsec_nanos() as i32);
    let target_bitrate = NonZeroU32::new(bitrate).ok_or("Invalid bitrate.")?;
    encode_with(pcm, 0, serial, VorbisBitrateManagementStrategy::Vbr { target_bitrate })
        .map_err(|error| format!("This sample can't be encoded at {} kbps. {error}", bitrate / 1000))
}

/// A rate and channel count followed by one contiguous little-endian f32 array per channel.
fn pcm_to_transfer(pcm: &Pcm) -> Vec<u8> {
    let mut buffer = Vec::with_capacity(8 + pcm.samples[0].len() * pcm.samples.len() * 4);
    buffer.extend(pcm.rate.get().to_le_bytes());
    buffer.extend(u32::from(pcm.channels.get()).to_le_bytes());
    for value in pcm.samples.iter().flatten() {
        buffer.extend(value.to_le_bytes());
    }
    buffer
}

fn pcm_from_transfer(bytes: &[u8]) -> Result<Pcm, String> {
    let invalid = || "Invalid audio data.".to_string();
    let word = |at: usize| bytes.get(at..at + 4).and_then(|slice| slice.try_into().ok()).map(u32::from_le_bytes);
    let rate = word(0).filter(|rate| (8_000..=192_000).contains(rate)).and_then(NonZeroU32::new).ok_or_else(invalid)?;
    let count = word(4).filter(|&count| count == 1 || count == 2).ok_or_else(invalid)? as usize;
    let body = &bytes[8..];
    if body.is_empty() || body.len() % (4 * count) != 0 {
        return Err(invalid());
    }
    let frames = body.len() / (4 * count);
    let samples = body.chunks_exact(frames * 4)
        .map(|channel| channel.chunks_exact(4).map(|value| f32::from_le_bytes(value.try_into().unwrap())).collect())
        .collect();
    Ok(Pcm { rate, channels: NonZeroU8::new(count as u8).ok_or_else(invalid)?, samples })
}

#[tauri::command]
pub(super) async fn decode_vorbis(request: Request<'_>) -> Result<Response, String> {
    let max_seconds = request.headers().get("x-hsu-max-seconds").and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u32>().ok()).unwrap_or(DELAY_MAX_SECONDS).clamp(1, ENCODE_MAX_SECONDS);
    let bytes = sample_request_bytes(&request, MAX_MEDIA_BYTES)?.into_owned();
    tauri::async_runtime::spawn_blocking(move || read_pcm(&bytes, max_seconds).map(|pcm| Response::new(pcm_to_transfer(&pcm))))
        .await.map_err(|error| error.to_string())?
}

#[tauri::command]
pub(super) async fn encode_vorbis(request: Request<'_>) -> Result<Response, String> {
    let bitrate = request.headers().get("x-hsu-bitrate").and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u32>().ok()).ok_or("Invalid bitrate.")?;
    let bytes = sample_request_bytes(&request, MAX_TRANSFER_BYTES)?.into_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let pcm = pcm_from_transfer(&bytes)?;
        if pcm.samples[0].len() > ENCODE_MAX_SECONDS as usize * pcm.rate.get() as usize {
            return Err(format!("Only samples up to {ENCODE_MAX_SECONDS} seconds can be encoded."));
        }
        encode_at_bitrate(&pcm, bitrate).map(Response::new)
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
pub(super) async fn trim_vorbis(request: Request<'_>) -> Result<Response, String> {
    let cut = request.headers().get("x-hsu-cut-frame").and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<usize>().ok()).filter(|&cut| cut > 0).ok_or("Invalid Vorbis cut.")?;
    let bytes = sample_request_bytes(&request, MAX_MEDIA_BYTES)?.into_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let pcm = read_pcm(&bytes, DELAY_MAX_SECONDS)?;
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
        let decoded = read_pcm(&encode_pcm(&source, 0, 1).unwrap(), 30).unwrap();
        assert_eq!(decoded.samples[0].len(), 4410);
        let trimmed = read_pcm(&encode_pcm(&decoded, 880, 1).unwrap(), 30).unwrap();
        assert_eq!(trimmed.rate, rate);
        assert_eq!(trimmed.channels, channels);
        assert_eq!(trimmed.samples[0].len(), 3530);
        assert_eq!(trimmed.samples[1].len(), 3530);
    }

    fn noise_pcm(channels: u8, frames: usize) -> Pcm {
        // A rich signal, so the encoder has to spend bits and the bitrate shows in the size.
        let mut seed = 1u32;
        let samples = (0..channels).map(|_| (0..frames).map(|_| {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (seed >> 8) as f32 / (1u32 << 24) as f32 - 0.5
        }).collect()).collect();
        Pcm { rate: NonZeroU32::new(44100).unwrap(), channels: NonZeroU8::new(channels).unwrap(), samples }
    }

    #[test]
    fn encodes_at_the_chosen_bitrate_and_keeps_every_frame() {
        let pcm = noise_pcm(2, 44100 * 2);
        let high = encode_at_bitrate(&pcm, 192_000).unwrap();
        let low = encode_at_bitrate(&pcm, 128_000).unwrap();
        assert!(low.len() < high.len(), "128 kbps ({}) should be smaller than 192 kbps ({})", low.len(), high.len());
        let decoded = read_pcm(&low, 30).unwrap();
        assert_eq!((decoded.rate, decoded.channels), (pcm.rate, pcm.channels));
        assert_eq!(decoded.samples[0].len(), pcm.samples[0].len());
    }

    #[test]
    fn reads_and_writes_the_transfer_layout() {
        let pcm = noise_pcm(2, 300);
        let parsed = pcm_from_transfer(&pcm_to_transfer(&pcm)).unwrap();
        assert_eq!((parsed.rate, parsed.channels), (pcm.rate, pcm.channels));
        assert_eq!(parsed.samples, pcm.samples);
        assert!(pcm_from_transfer(&[0; 7]).is_err());
        let mut odd = pcm_to_transfer(&pcm);
        odd.pop();
        assert!(pcm_from_transfer(&odd).is_err());
    }

    #[test]
    fn rejects_bitrates_outside_the_supported_range() {
        let pcm = noise_pcm(1, 4410);
        assert!(encode_at_bitrate(&pcm, 16_000).is_err());
        assert!(encode_at_bitrate(&pcm, 600_000).is_err());
    }
}
