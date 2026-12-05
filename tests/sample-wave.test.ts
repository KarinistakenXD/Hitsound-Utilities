import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";
import { readWaveLayout, trimWave } from "../src/core/sample-wave";

function wave(samples: number[], trailing = "JUNK") {
  const padded = samples.length + (samples.length % 2);
  const bytes = Buffer.alloc(44 + padded + 10);
  bytes.write("RIFF", 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(44100, 24);
  bytes.writeUInt32LE(44100, 28);
  bytes.writeUInt16LE(1, 32);
  bytes.writeUInt16LE(8, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(samples.length, 40);
  bytes.set(samples, 44);
  bytes.write(trailing, 44 + padded);
  bytes.writeUInt32LE(2, 48 + padded);
  bytes.set([91, 92], 52 + padded);
  return bytes;
}

describe("trimWave", () => {
  it("keeps the native rate and exact PCM bytes and updates odd RIFF padding", () => {
    const original = wave([128, 128, 150, 180, 128, 120]);
    const layout = readWaveLayout(original);
    expect(layout?.sampleRate).toBe(44100);
    const cut = Buffer.from(trimWave(original, layout!, 1));
    expect(cut.readUInt32LE(4)).toBe(cut.length - 8);
    expect(cut.readUInt32LE(40)).toBe(5);
    expect([...cut.subarray(44, 50)]).toEqual([128, 150, 180, 128, 120, 0]);
    expect(cut.subarray(50)).toEqual(original.subarray(50));
    expect(readWaveLayout(cut)?.frames).toBe(5);
  });

  it("leaves WAV files with edit markers or broken chunks for manual review", () => {
    expect(readWaveLayout(wave([128, 160], "cue "))).toBeNull();
    const broken = wave([128, 160]);
    broken.writeUInt32LE(900, 40);
    expect(readWaveLayout(broken)).toBeNull();
  });
});
