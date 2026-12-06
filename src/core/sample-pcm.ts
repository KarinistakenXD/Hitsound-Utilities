import type { WaveLayout } from "./sample-wave";

/** Decoded audio: one array of samples in -1..1 per channel. */
export interface Pcm {
  sampleRate: number;
  channels: Float32Array[];
}

export function wavePcm(bytes: Uint8Array, wave: WaveLayout): Pcm {
  const view = new DataView(bytes.buffer, bytes.byteOffset + wave.dataStart, wave.dataLength);
  const width = wave.blockAlign / wave.channels;
  const read = wave.float
    ? width === 8 ? (at: number) => view.getFloat64(at, true) : (at: number) => view.getFloat32(at, true)
    : width === 1 ? (at: number) => (view.getUint8(at) - 128) / 128
    : width === 2 ? (at: number) => view.getInt16(at, true) / 32768
    : width === 3 ? (at: number) => ((view.getInt8(at + 2) << 16) | (view.getUint8(at + 1) << 8) | view.getUint8(at)) / 8388608
    : (at: number) => view.getInt32(at, true) / 2147483648;
  const channels = Array.from({ length: wave.channels }, () => new Float32Array(wave.frames));
  for (let frame = 0; frame < wave.frames; frame++) {
    for (let channel = 0; channel < wave.channels; channel++) {
      channels[channel]![frame] = read(frame * wave.blockAlign + channel * width);
    }
  }
  return { sampleRate: wave.sampleRate, channels };
}

// The desktop app's layout: rate and channel count as u32, then one f32 array per channel.
export function pcmToTransfer(pcm: Pcm): ArrayBuffer {
  const frames = pcm.channels[0]?.length ?? 0;
  const buffer = new ArrayBuffer(8 + pcm.channels.length * frames * 4);
  const header = new DataView(buffer, 0, 8);
  header.setUint32(0, pcm.sampleRate, true);
  header.setUint32(4, pcm.channels.length, true);
  pcm.channels.forEach((channel, i) => new Float32Array(buffer, 8 + i * frames * 4, frames).set(channel));
  return buffer;
}

export function pcmFromTransfer(buffer: ArrayBuffer): Pcm {
  const header = new DataView(buffer, 0, 8);
  const sampleRate = header.getUint32(0, true);
  const count = header.getUint32(4, true);
  const frames = (buffer.byteLength - 8) / (4 * count);
  if ((count !== 1 && count !== 2) || !Number.isInteger(frames)) throw new Error("Invalid decoded Vorbis sample.");
  return { sampleRate, channels: Array.from({ length: count }, (_, i) => new Float32Array(buffer, 8 + i * frames * 4, frames)) };
}

/** Writes audio as a plain 16-bit PCM WAV, clipping anything outside -1..1. */
export function pcmToWave16(pcm: Pcm): Uint8Array<ArrayBuffer> {
  const channels = pcm.channels.length;
  const frames = pcm.channels[0]?.length ?? 0;
  const dataLength = frames * channels * 2;
  const bytes = new Uint8Array(44 + dataLength);
  const view = new DataView(bytes.buffer);
  const text = (at: number, value: string) => { for (let i = 0; i < value.length; i++) bytes[at + i] = value.charCodeAt(i); };
  text(0, "RIFF");
  view.setUint32(4, 36 + dataLength, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, pcm.sampleRate, true);
  view.setUint32(28, pcm.sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, dataLength, true);
  for (let frame = 0; frame < frames; frame++) {
    for (let channel = 0; channel < channels; channel++) {
      const value = Math.max(-1, Math.min(1, pcm.channels[channel]![frame]!));
      view.setInt16(44 + (frame * channels + channel) * 2, Math.round(value < 0 ? value * 32768 : value * 32767), true);
    }
  }
  return bytes;
}
