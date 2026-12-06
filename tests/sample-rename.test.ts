import { describe, expect, it } from "vitest";
import { renameSampleReferences } from "../src/core/sample-rename";

const renames = new Map([["snare.wav", "Snare.ogg"], ["kick.mp3", "Kick.ogg"]]);

describe("renameSampleReferences", () => {
  it("renames a hit object's custom sample, keeping everything else byte for byte", () => {
    const text = [
      "[HitObjects]",
      "64,192,1000,1,0,0:0:0:70:Snare.wav",
      "192,192,1500,128,0,1800:0:0:0:60:snare.WAV",
      "320,192,2000,1,0,0:0:0:0:Other.wav",
      "448,192,2500,1,0,0:0:0:0:",
    ].join("\r\n");
    expect(renameSampleReferences(text, renames)).toBe([
      "[HitObjects]",
      "64,192,1000,1,0,0:0:0:70:Snare.ogg",
      "192,192,1500,128,0,1800:0:0:0:60:Snare.ogg",
      "320,192,2000,1,0,0:0:0:0:Other.wav",
      "448,192,2500,1,0,0:0:0:0:",
    ].join("\r\n"));
  });

  it("renames storyboard Sample events, quoted or not, in .osu and .osb text", () => {
    const text = [
      "[Events]",
      "//Storyboard Sound Samples",
      "Sample,500,0,\"Snare.wav\",80",
      "5,700,0,Kick.mp3,100",
      "Sample,900,0,\"keep.wav\",100",
      "Sprite,Foreground,Centre,\"Snare.wav\",320,240",
    ].join("\n");
    expect(renameSampleReferences(text, renames)).toBe([
      "[Events]",
      "//Storyboard Sound Samples",
      "Sample,500,0,\"Snare.ogg\",80",
      "5,700,0,Kick.ogg,100",
      "Sample,900,0,\"keep.wav\",100",
      "Sprite,Foreground,Centre,\"Snare.wav\",320,240",
    ].join("\n"));
  });

  it("leaves other sections and unmatched text untouched", () => {
    const text = "[General]\nAudioFilename: Snare.wav\n\n[Metadata]\nTitle:Snare.wav\n";
    expect(renameSampleReferences(text, renames)).toBe(text);
  });
});
