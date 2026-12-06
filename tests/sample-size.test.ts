import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";
import { Mode, parseBeatmap } from "../src/core/beatmap";
import { describeSample, formatBytes, isSampleUsed, sampleHints, sizeSummary, usedSampleStems } from "../src/core/sample-size";
import { sampleMap } from "./fixtures";

function wave({ channels = 1, rate = 44100, bits = 16, float = false, frames = [[0]] as number[][] }) {
  const blockAlign = channels * bits / 8;
  const data = Buffer.alloc(frames.length * blockAlign);
  frames.forEach((frame, i) => frame.forEach((value, channel) => {
    const at = i * blockAlign + channel * bits / 8;
    if (float) data.writeFloatLE(value, at);
    else if (bits === 16) data.writeInt16LE(value, at);
    else if (bits === 24) data.writeIntLE(value, at, 3);
    else data.writeUInt8(value, at);
  }));
  const bytes = Buffer.alloc(44 + data.length + data.length % 2); // RIFF pads odd chunks
  bytes.write("RIFF", 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(float ? 3 : 1, 20);
  bytes.writeUInt16LE(channels, 22);
  bytes.writeUInt32LE(rate, 24);
  bytes.writeUInt32LE(rate * blockAlign, 28);
  bytes.writeUInt16LE(blockAlign, 32);
  bytes.writeUInt16LE(bits, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(data.length, 40);
  data.copy(bytes, 44);
  return new Uint8Array(bytes);
}

function oggPage(granule: bigint, packet: Buffer) {
  const header = Buffer.alloc(28);
  header.write("OggS", 0);
  header.writeBigInt64LE(granule, 6);
  header.writeUInt8(1, 26);
  header.writeUInt8(packet.length, 27);
  return Buffer.concat([header, packet]);
}

function vorbis({ channels = 2, rate = 48000, frames = 24000n }) {
  const identification = Buffer.alloc(30);
  identification.writeUInt8(1, 0);
  identification.write("vorbis", 1);
  identification.writeUInt8(channels, 11);
  identification.writeUInt32LE(rate, 12);
  return new Uint8Array(Buffer.concat([oggPage(0n, identification), oggPage(frames, Buffer.from("audio"))]));
}

describe("describeSample", () => {
  it("reads the size and format of a PCM WAV", () => {
    const bytes = wave({ channels: 2, frames: Array.from({ length: 441 }, () => [1, 1]) });
    expect(describeSample("Kick.wav", bytes)).toEqual({
      file: "Kick.wav", size: bytes.length, format: "wav", encoding: "pcm", bits: 16, rate: 44100, channels: 2, durationMs: 10,
    });
  });

  it("reads rate, channels and length from an Ogg Vorbis sample", () => {
    const bytes = vorbis({});
    expect(describeSample("clap.ogg", bytes)).toEqual({
      file: "clap.ogg", size: bytes.length, format: "ogg", rate: 48000, channels: 2, durationMs: 500,
    });
  });

  it("keeps only the size of a file it cannot read", () => {
    expect(describeSample("broken.wav", new Uint8Array([1, 2, 3]))).toEqual({ file: "broken.wav", size: 3, format: "unknown" });
  });

  it("recognises the 44-byte blank WAV osu! asks for silent samples", () => {
    const blank = wave({ frames: [] });
    expect(blank.length).toBe(44);
    expect(describeSample("soft-hitnormal.wav", blank)).toEqual({ file: "soft-hitnormal.wav", size: 44, format: "wav", blank: true, durationMs: 0 });
  });

  it("marks a WAV that holds only silence", () => {
    expect(describeSample("quiet.wav", wave({ frames: Array.from({ length: 441 }, () => [0]) }))).toMatchObject({ silent: true });
    expect(describeSample("quiet8.wav", wave({ bits: 8, frames: [[128], [128]] }))).toMatchObject({ silent: true });
    expect(describeSample("tick.wav", wave({ frames: [[0], [5]] }))).not.toHaveProperty("silent");
  });

  it("knows an MP3 by its name and header", () => {
    expect(describeSample("Kick.mp3", new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0]))).toEqual({ file: "Kick.mp3", size: 6, format: "mp3" });
    expect(describeSample("Kick.mp3", new Uint8Array([0xff, 0xfb, 0x90, 0x00]))).toMatchObject({ format: "mp3" });
    expect(describeSample("Kick.mp3", new Uint8Array([1, 2, 3]))).toMatchObject({ format: "unknown" });
  });
});

describe("sampleHints", () => {
  it("flags samples stored at more detail than 16-bit 44.1 kHz", () => {
    expect(sampleHints(wave({ bits: 24, rate: 96000 }))).toEqual(["high-bit-depth", "high-rate"]);
    expect(sampleHints(wave({ float: true, bits: 32 }))).toEqual(["high-bit-depth"]);
  });

  it("leaves stereo and mono alone", () => {
    expect(sampleHints(wave({ channels: 2, frames: [[5, 5], [-7, -7]] }))).toEqual([]);
  });

  it("does not guess about unreadable or Ogg samples", () => {
    expect(sampleHints(new Uint8Array([1, 2, 3]))).toEqual([]);
    expect(sampleHints(vorbis({ rate: 96000 }))).toEqual([]);
  });
});

describe("usedSampleStems", () => {
  it("collects hitsound, filename and storyboard samples without their extensions", () => {
    const text = sampleMap({ mode: Mode.Mania, objects: ["64,192,1000,1,2,0:0:0:0:", "64,192,1500,1,0,0:0:0:0:Kick.WAV"] })
      .replace("//Storyboard Sound Samples", "//Storyboard Sound Samples\r\nSample,2000,0,\"Hat.ogg\",70");
    const stems = usedSampleStems([parseBeatmap(text)]);
    expect([...stems].sort()).toEqual(["hat", "kick", "soft-hitnormal", "soft-hitwhistle"]);
  });
});

describe("isSampleUsed", () => {
  it("counts beatmap skin sounds osu! plays without a chart reference", () => {
    const none = new Set<string>();
    for (const file of ["applause.ogg", "combobreak.wav", "soft-slidertick2.wav", "normal-sliderslide.ogg", "spinnerspin.wav",
      "count3s.wav", "sectionpass.ogg", "taiko-drum-hitclap.wav", "comboburst-2.wav"]) {
      expect(isSampleUsed(file, none), file).toBe(true);
    }
  });

  it("matches chart names by stem and leaves other files unused", () => {
    expect(isSampleUsed("Kick.WAV", new Set(["kick"]))).toBe(true);
    expect(isSampleUsed("old-kick.wav", new Set(["kick"]))).toBe(false);
    expect(isSampleUsed("nightcore-kick.wav", new Set())).toBe(false);
    expect(isSampleUsed("my-applause.ogg", new Set())).toBe(false);
  });
});

describe("sizeSummary", () => {
  it("totals every sample and splits used from unreferenced files", () => {
    const rows = [
      { file: "Kick.wav", size: 1000 },
      { file: "soft-hitclap.WAV", size: 300 },
      { file: "old.ogg", size: 200 },
    ];
    expect(sizeSummary(rows, new Set(["kick", "soft-hitclap"]))).toEqual({ count: 3, total: 1500, used: 1300, unused: 200, unusedCount: 1 });
  });
});

describe("formatBytes", () => {
  it("uses binary units with one decimal above a kibibyte", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KiB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MiB");
  });
});
