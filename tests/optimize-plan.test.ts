import { describe, expect, it } from "vitest";
import { currentKbps, planEncode, wavSize } from "../src/core/optimize-plan";
import type { SampleInfo } from "../src/core/sample-size";

const ogg = (kbps: number): SampleInfo => ({ file: "Kick.ogg", size: kbps * 1000 / 8 * 2, format: "ogg", rate: 44100, channels: 2, durationMs: 2000 });
const wav: SampleInfo = { file: "Snare.WAV", size: 176_444, format: "wav", encoding: "pcm", bits: 16, rate: 44100, channels: 2, durationMs: 1000 };
const mp3: SampleInfo = { file: "Hat.mp3", size: 8_000, format: "mp3" };
const files = new Set(["kick.ogg", "snare.wav", "hat.mp3"]);
const keep = { ogg: "keep" as const, convert: null };

describe("currentKbps", () => {
  it("measures an Ogg's average bitrate from its size and length", () => {
    expect(currentKbps(ogg(192))).toBe(192);
    expect(currentKbps({ ...ogg(192), durationMs: undefined })).toBeUndefined();
    expect(currentKbps(wav)).toBeUndefined();
  });
});

describe("wavSize", () => {
  it("predicts a 16-bit WAV's size from the length, rate and channels", () => {
    expect(wavSize(ogg(192))).toBe(44 + 88200 * 2 * 2);
    expect(wavSize(mp3)).toBeUndefined();
  });
});

describe("planEncode", () => {
  it("leaves every sample alone by default", () => {
    for (const sample of [ogg(192), wav, mp3]) expect(planEncode(sample, keep, files)).toBeNull();
  });

  it("re-encodes an Ogg only at a lower bitrate", () => {
    expect(planEncode(ogg(192), { ...keep, ogg: 128 }, files)).toEqual({ to: "ogg", kbps: 128, output: "Kick.ogg" });
    expect(planEncode(ogg(128), { ...keep, ogg: 128 }, files)).toEqual({ skip: "not-lower" });
    expect(planEncode(ogg(96), { ...keep, ogg: 128 }, files)).toEqual({ skip: "not-lower" });
  });

  it("converts WAV and MP3 to OGG, keeping each name's stem", () => {
    const toOgg = { ...keep, convert: { to: "ogg" as const, kbps: 128 } };
    expect(planEncode(wav, toOgg, files)).toEqual({ to: "ogg", kbps: 128, output: "Snare.ogg" });
    expect(planEncode(mp3, toOgg, files)).toEqual({ to: "ogg", kbps: 128, output: "Hat.ogg" });
    expect(planEncode(ogg(192), toOgg, files)).toBeNull();
  });

  it("converts OGG and MP3 to WAV, which overrides the OGG quality", () => {
    const toWav = { ogg: 128, convert: { to: "wav" as const } };
    expect(planEncode(ogg(192), toWav, files)).toEqual({ to: "wav", output: "Kick.wav" });
    expect(planEncode(mp3, toWav, files)).toEqual({ to: "wav", output: "Hat.wav" });
    expect(planEncode(wav, toWav, files)).toBeNull();
  });

  it("won't convert onto an existing file of the same name", () => {
    const toOgg = { ...keep, convert: { to: "ogg" as const, kbps: 128 } };
    expect(planEncode(wav, toOgg, new Set([...files, "snare.ogg"]))).toEqual({ skip: "name-taken" });
  });

  it("never converts the 44-byte blank WAV, which silent samples must use", () => {
    const blank: SampleInfo = { file: "soft-hitnormal.wav", size: 44, format: "wav", blank: true, durationMs: 0 };
    expect(planEncode(blank, { ...keep, convert: { to: "ogg", kbps: 128 } }, files)).toBeNull();
  });

  it("skips files it can't read", () => {
    expect(planEncode({ file: "x.wav", size: 10, format: "unknown" }, { ogg: 128, convert: { to: "ogg", kbps: 128 } }, files)).toBeNull();
  });
});
