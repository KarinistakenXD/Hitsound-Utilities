import { describe, expect, it } from "vitest";
import { estimateOnsetMs } from "../src/core/sample-delay";

describe("estimateOnsetMs", () => {
  it("finds the attack in either channel, before the highest peak", () => {
    const left = new Float32Array(4800);
    const right = new Float32Array(4800);
    right.fill(0.2, 480, 570);
    right[570] = 1;
    expect(estimateOnsetMs([left, right], 48000)).toBe(10);
  });

  it("preserves a short strong attack before a louder sustained part", () => {
    const sample = new Float32Array(4800);
    sample[96] = 0.3;
    sample.fill(0.5, 800, 1000);
    sample[950] = 0.8;
    expect(estimateOnsetMs([sample], 48000)).toBe(2);
  });

  it("reports no onset for silence or quiet noise", () => {
    expect(estimateOnsetMs([new Float32Array(4800).fill(0.0005)], 48000)).toBeNull();
  });
});
