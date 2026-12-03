export const DELAY_TARGET_MS = 5;

export function estimateOnsetMs(channels: Float32Array[], sampleRate: number): number | null {
  const frames = channels[0]?.length ?? 0;
  let peak = 0;
  const envelope = new Float32Array(frames);
  for (const channel of channels) {
    for (let i = 0; i < frames; i++) {
      const level = Math.abs(channel[i]!);
      if (level > envelope[i]!) envelope[i] = level;
      if (level > peak) peak = level;
    }
  }
  if (peak < 0.001) return null;
  const threshold = Math.max(0.001, peak * 0.03);
  const strongTransient = Math.max(threshold, peak * 0.2);
  const minRise = Math.max(1, Math.ceil(sampleRate * 0.0002));
  let run = 0;
  for (let i = 0; i < frames; i++) {
    run = envelope[i]! >= threshold ? run + 1 : 0;
    if (run >= minRise || envelope[i]! >= strongTransient) return (i - run + 1) * 1000 / sampleRate;
  }
  return null;
}
