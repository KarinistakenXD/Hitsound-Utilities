import { describe, expect, it } from "vitest";
import { pcmFromTransfer, pcmToTransfer, pcmToWave16, wavePcm } from "../src/core/sample-pcm";
import { readWaveLayout } from "../src/core/sample-wave";

function wave(encoding: 1 | 3, bits: number, channels: number, data: number[]) {
  // RIFF pads an odd-length chunk with one byte.
  const bytes = new Uint8Array(44 + data.length + data.length % 2);
  const view = new DataView(bytes.buffer);
  bytes.set([..."RIFF"].map((c) => c.charCodeAt(0)), 0);
  view.setUint32(4, 36 + data.length + data.length % 2, true);
  bytes.set([..."WAVEfmt "].map((c) => c.charCodeAt(0)), 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, encoding, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, 44100, true);
  view.setUint32(28, 44100 * channels * bits / 8, true);
  view.setUint16(32, channels * bits / 8, true);
  view.setUint16(34, bits, true);
  bytes.set([..."data"].map((c) => c.charCodeAt(0)), 36);
  view.setUint32(40, data.length, true);
  bytes.set(data, 44);
  return bytes;
}

const decode = (bytes: Uint8Array) => wavePcm(bytes, readWaveLayout(bytes)!);

describe("wavePcm", () => {
  it("reads 16-bit stereo into one array per channel", () => {
    // Frames: (32767, -32768), (0, 16384)
    const pcm = decode(wave(1, 16, 2, [0xff, 0x7f, 0x00, 0x80, 0x00, 0x00, 0x00, 0x40]));
    expect(pcm.sampleRate).toBe(44100);
    expect(pcm.channels.map((channel) => [...channel])).toEqual([[32767 / 32768, 0], [-1, 0.5]]);
  });

  it("reads unsigned 8-bit, 24-bit and 32-bit integers", () => {
    expect([...decode(wave(1, 8, 1, [0, 128, 192])).channels[0]!]).toEqual([-1, 0, 0.5]);
    expect([...decode(wave(1, 24, 1, [0x00, 0x00, 0xc0])).channels[0]!]).toEqual([-0.5]);
    expect([...decode(wave(1, 32, 1, [0x00, 0x00, 0x00, 0x40])).channels[0]!]).toEqual([0.5]);
  });

  it("reads 32-bit and 64-bit float", () => {
    const f32 = new Uint8Array(new Float32Array([0.25]).buffer);
    const f64 = new Uint8Array(new Float64Array([-0.75]).buffer);
    expect([...decode(wave(3, 32, 1, [...f32])).channels[0]!]).toEqual([0.25]);
    expect([...decode(wave(3, 64, 1, [...f64])).channels[0]!]).toEqual([-0.75]);
  });
});

describe("pcm transfer", () => {
  it("round-trips through the layout the desktop app uses", () => {
    const pcm = { sampleRate: 48000, channels: [new Float32Array([0.5, -0.25]), new Float32Array([0, 1])] };
    const buffer = pcmToTransfer(pcm);
    expect(buffer.byteLength).toBe(8 + 2 * 2 * 4);
    const back = pcmFromTransfer(buffer);
    expect(back.sampleRate).toBe(48000);
    expect(back.channels.map((channel) => [...channel])).toEqual([[0.5, -0.25], [0, 1]]);
  });

  it("rejects data that doesn't split evenly into channels", () => {
    const buffer = new ArrayBuffer(8 + 4);
    new DataView(buffer).setUint32(4, 2, true);
    expect(() => pcmFromTransfer(buffer)).toThrow();
  });
});

describe("pcmToWave16", () => {
  it("writes a 16-bit PCM WAV that reads back to the same samples", () => {
    const pcm = { sampleRate: 44100, channels: [new Float32Array([0, 0.5, -1, 1]), new Float32Array([0.25, -0.25, 0, 2])] };
    const bytes = pcmToWave16(pcm);
    expect(bytes.length).toBe(44 + 4 * 2 * 2);
    const layout = readWaveLayout(bytes)!;
    expect(layout).toMatchObject({ sampleRate: 44100, channels: 2, blockAlign: 4, float: false, frames: 4 });
    const back = wavePcm(bytes, layout);
    expect(Array.from(back.channels[0]!, (v) => Math.round(v * 1000) / 1000)).toEqual([0, 0.5, -1, 1]);
    // Out-of-range input is clipped rather than wrapped.
    expect(Array.from(back.channels[1]!, (v) => Math.round(v * 1000) / 1000)).toEqual([0.25, -0.25, 0, 1]);
  });
});
