import { describe, expect, it } from "vitest";
import { checksSampleDelay, isSkinSound } from "../src/core/skin-sounds";

describe("isSkinSound", () => {
  it("knows the beatmap skin sounds osu! plays without a chart reference", () => {
    for (const file of ["applause.ogg", "combobreak.wav", "soft-slidertick2.wav", "spinnerspin.wav", "count3s.wav", "taiko-drum-hitclap.wav"]) {
      expect(isSkinSound(file), file).toBe(true);
    }
    expect(isSkinSound("nightcore-kick.wav")).toBe(false);
    expect(isSkinSound("my-applause.ogg")).toBe(false);
  });
});

describe("checksSampleDelay", () => {
  it("skips sounds that do not play on a beat", () => {
    for (const file of ["applause.ogg", "Combobreak.WAV", "failsound.wav", "sectionpass.ogg", "sectionfail.wav", "comboburst-3.wav",
      "pause-loop.ogg", "soft-sliderslide.wav", "drum-sliderwhistle2.ogg", "spinnerspin.wav", "rank-up.ogg"]) {
      expect(checksSampleDelay(file), file).toBe(false);
    }
  });

  it("keeps checking hitsounds, ticks, countdown and custom samples", () => {
    for (const file of ["soft-hitclap.wav", "normal-hitnormal3.ogg", "soft-slidertick.wav", "spinnerbonus.wav", "count1s.wav", "Kick.wav"]) {
      expect(checksSampleDelay(file), file).toBe(true);
    }
  });
});
