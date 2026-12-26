import { describe, expect, it } from "vitest";
import { analyzeSampleDelay } from "../src/core/sample-delay";

describe("analyzeSampleDelay", () => {
  it("finds the attack in either channel, before the highest peak", () => {
    const left = new Float32Array(4800);
    const right = new Float32Array(4800);
    right.fill(0.2, 480, 570);
    right[570] = 1;
    expect(analyzeSampleDelay([left, right], 48000)).toEqual({ onsetMs: 10, cutFrame: 432 });
  });

  it("preserves a short strong attack before a louder sustained part", () => {
    const sample = new Float32Array(4800);
    sample[96] = 0.3;
    sample.fill(0.5, 800, 1000);
    sample[950] = 0.8;
    expect(analyzeSampleDelay([sample], 48000)).toEqual({ onsetMs: 2, cutFrame: null });
  });

  it("reports no onset for silence or quiet noise", () => {
    expect(analyzeSampleDelay([new Float32Array(4800).fill(0.0005)], 48000)).toBeNull();
  });

  it("skips weak oscillation and leaves a quiet millisecond before the attack", () => {
    const sample = new Float32Array(4800);
    for (let i = 0; i < 552; i++) sample[i] = 0.004 * Math.sin(i * Math.PI / 12);
    sample.fill(0.8, 552, 650);
    sample[660] = 1;

    const delay = analyzeSampleDelay([sample], 48000);
    expect(delay).toEqual({ onsetMs: 11.5, cutFrame: 504 });
    expect(analyzeSampleDelay([sample.subarray(504)], 48000)).toEqual({ onsetMs: 1, cutFrame: null });
  });

  it("offers a cut to check by ear when a quieter sound comes before the hit", () => {
    const sample = new Float32Array(4800);
    sample.fill(0.035, 48, 192);
    sample.fill(0.8, 528, 720);

    expect(analyzeSampleDelay([sample], 48000)).toEqual({ onsetMs: 11, cutFrame: 480, needsListening: true });
  });

  it("preserves a gradual connected attack that begins early", () => {
    const sample = new Float32Array(4800);
    sample.fill(0.025, 24, 480);
    sample.fill(0.7, 480, 720);
    sample[719] = 1;

    expect(analyzeSampleDelay([sample], 48000)).toEqual({ onsetMs: 10, cutFrame: null });
  });

  it("offers no trim that would leave less than 25 ms of audio", () => {
    const sample = new Float32Array(1680);
    sample.fill(0.7, 960, 1080);

    expect(analyzeSampleDelay([sample], 48000)).toEqual({ onsetMs: 20, cutFrame: null });
  });

  it("removes a small oscillation up to just before the wave gets tall", () => {
    const wave = (level: number, i: number) => level * Math.sin(i * Math.PI / 12);
    const left = new Float32Array(4800);
    for (let i = 240; i < 576; i++) left[i] = wave(0.02, i);
    for (let i = 576; i < 672; i++) left[i] = wave(0.1, i);
    for (let i = 672; i < 960; i++) left[i] = wave(0.9, i);
    const right = left.map((level, i) => i >= 550 && i < 576 ? 0.01 : level);

    // The hit is at 14 ms. The cut is a zero crossing 1 to 3 ms before it.
    const delay = analyzeSampleDelay([left], 48000)!;
    expect(delay.needsListening).toBe(true);
    expect(delay.onsetMs).toBeCloseTo(12, 0);
    expect(delay.cutFrame).toBeGreaterThanOrEqual(528);
    expect(delay.cutFrame).toBeLessThanOrEqual(624);

    // Both channels must be quiet at the boundary.
    const stereo = analyzeSampleDelay([left, right], 48000)!.cutFrame!;
    expect(Math.max(Math.abs(right[stereo]!), Math.abs(right[stereo - 1]!))).toBeLessThan(0.006);
  });
});
