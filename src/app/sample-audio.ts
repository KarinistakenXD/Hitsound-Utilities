import { analyzeSampleDelay, DELAY_TARGET_MS, MIN_SAMPLE_MS } from "../core/sample-delay";
import { type WaveLayout, readWaveLayout, trimWave } from "../core/sample-wave";
import { decodeVorbis, inTauri, trimVorbis } from "./backend";

type SampleFormat = { kind: "wav"; wave: WaveLayout; sampleRate: number; channels: number; frames: number }
  | { kind: "ogg"; sampleRate: number; channels: 1 | 2; frames: number };
const MAX_SAMPLE_SECONDS = 30;

function sampleFormat(file: string, bytes: Uint8Array): SampleFormat | null {
  if (/\.wav$/i.test(file)) {
    const wave = readWaveLayout(bytes);
    return wave && { kind: "wav", wave, sampleRate: wave.sampleRate, channels: wave.channels, frames: wave.frames };
  }
  if (!/\.ogg$/i.test(file) || bytes.length < 58) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const identification = 27 + bytes[26]!;
  if (identification + 30 > bytes.length || bytes[27] !== 30 || (bytes[5]! & 2) === 0
    || String.fromCharCode(...bytes.subarray(identification, identification + 7)) !== "\x01vorbis") return null;

  // A single Vorbis stream has a single rate. Leave concatenated or multiplexed files for manual editing.
  const serial = view.getUint32(14, true);
  let offset = 0;
  let lastPage = 0;
  while (offset < bytes.length) {
    if (offset + 27 > bytes.length || view.getUint32(offset) !== 0x4f676753 || bytes[offset + 4] !== 0
      || view.getUint32(offset + 14, true) !== serial || (offset > 0 && (bytes[offset + 5]! & 2) !== 0)) return null;
    lastPage = offset;
    const segments = bytes[offset + 26]!;
    const table = offset + 27;
    offset = table + segments;
    if (offset > bytes.length) return null;
    for (let i = table; i < table + segments; i++) offset += bytes[i]!;
  }
  if (offset !== bytes.length || (bytes[lastPage + 5]! & 4) === 0) return null;
  const channels = bytes[identification + 11]!;
  const sampleRate = view.getUint32(identification + 12, true);
  const frames = Number(view.getBigUint64(lastPage + 6, true));
  return (channels === 1 || channels === 2) && sampleRate && frames > 0 && Number.isSafeInteger(frames)
    ? { kind: "ogg", channels, sampleRate, frames } : null;
}

export async function inspectSample(file: string, bytes: ArrayBuffer, decoders: Map<number, OfflineAudioContext>) {
  const data = new Uint8Array(bytes);
  const format = sampleFormat(file, data);
  if (format && format.frames > format.sampleRate * MAX_SAMPLE_SECONDS) {
    throw new Error("Only samples up to 30 seconds can be checked.");
  }
  if (format?.kind === "ogg" && inTauri) {
    // Web Audio can drop decoded Vorbis frames at the end of short samples.
    const { channels, sampleRate } = await decodeVorbis(bytes);
    return measureSample(format, channels, sampleRate);
  }

  let rate = format?.sampleRate ?? 48000;
  let decoder = decoders.get(rate);
  if (!decoder) {
    try {
      decoder = new OfflineAudioContext(1, 1, rate);
    } catch (error) {
      if (rate === 48000) throw error;
      rate = 48000;
      decoder = decoders.get(rate) ?? new OfflineAudioContext(1, 1, rate);
    }
    decoders.set(rate, decoder);
  }
  // Web Audio detaches its input. Keep the original bytes for the lossless cut and guarded write.
  const audio = await decoder.decodeAudioData(bytes.slice(0));
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
  return measureSample(format, channels, audio.sampleRate);
}

function measureSample(format: SampleFormat | null, channels: Float32Array[], sampleRate: number) {
  const frames = channels[0]?.length ?? 0;
  if (frames / sampleRate > MAX_SAMPLE_SECONDS) throw new Error("Only samples up to 30 seconds can be checked.");
  if (format && (format.channels !== channels.length || format.sampleRate !== sampleRate || format.frames !== frames)) format = null;
  return { format, channels, frames, sampleRate, delay: analyzeSampleDelay(channels, sampleRate) };
}

export async function removeSampleDelay(file: string, original: ArrayBuffer, cut: number): Promise<Uint8Array<ArrayBuffer>> {
  const decoders = new Map<number, OfflineAudioContext>();
  const before = await inspectSample(file, original, decoders);
  // Only make the cut that was shown, even if the file changed since the scan.
  if (!cut || before.delay?.cutFrame !== cut || !before.format) throw new Error("This sample needs a manual check before trimming.");

  const replacement = before.format.kind === "wav"
    ? trimWave(new Uint8Array(original), before.format.wave, cut)
    : new Uint8Array(await trimVorbis(original, cut));

  const after = await inspectSample(file, replacement.buffer, decoders);
  if (!after.format || !after.delay || after.delay.onsetMs > DELAY_TARGET_MS
    || after.frames * 1000 < MIN_SAMPLE_MS * after.sampleRate
    || after.sampleRate !== before.sampleRate
    || after.channels.length !== before.channels.length
    || after.frames !== before.frames - cut) {
    throw new Error("The trimmed sample did not pass the delay check. Check the original manually.");
  }
  return replacement;
}
