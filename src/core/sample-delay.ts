export const DELAY_TARGET_MS = 5;
export const MIN_SAMPLE_MS = 25;

const amplitude = (db: number) => 10 ** (db / 20);
const RELATIVE_PEAK_DB = -26;
const MINIMUM_PEAK_DB = -55;
const QUIET_PEAK = amplitude(-45);

export function analyzeSampleDelay(channels: Float32Array[], sampleRate: number): {
  onsetMs: number;
  cutFrame: number | null;
} | null {
  const frames = channels[0]?.length ?? 0;
  const envelope = new Float32Array(frames);
  for (const channel of channels) {
    for (let i = 0; i < frames; i++) {
      const level = Math.abs(channel[i]!);
      if (Number.isFinite(level) && level > envelope[i]!) envelope[i] = level;
    }
  }

  const framesPerMs = sampleRate / 1000;
  const hop = Math.max(1, Math.round(0.5 * framesPerMs));
  const windows = Math.ceil(frames / hop);
  const peaks = new Float32Array(windows);
  const rms = new Float32Array(windows);
  let peak = 0;
  for (let w = 0; w < windows; w++) {
    const start = w * hop;
    const end = Math.min(start + hop, frames);
    let energy = 0;
    for (let i = start; i < end; i++) {
      const level = envelope[i]!;
      peaks[w] = Math.max(peaks[w]!, level);
      energy += level * level;
    }
    rms[w] = Math.sqrt(energy / (end - start));
    peak = Math.max(peak, peaks[w]!);
  }
  if (peak < QUIET_PEAK) return null;

  const threshold = Math.max(peak * amplitude(RELATIVE_PEAK_DB), amplitude(MINIMUM_PEAK_DB));
  const rmsThreshold = Math.max(peak * amplitude(RELATIVE_PEAK_DB - 8), amplitude(MINIMUM_PEAK_DB - 8));
  const attackWindow = (w: number) => peaks[w]! >= threshold && rms[w]! >= rmsThreshold;
  let anchor = 0;
  for (; anchor < windows; anchor++) {
    if (!attackWindow(anchor)) continue;
    const sustained = [1, 2, 3].some((offset) => attackWindow(anchor + offset));
    const transient = peaks[anchor]! >= 3 * threshold && rms[anchor]! >= 3 * rmsThreshold;
    if (sustained || transient) break;
  }
  if (anchor === windows) return null;

  let onset = anchor * hop;
  while (envelope[onset]! < threshold) onset++;
  const onsetMs = onset / framesPerMs;
  const warning = { onsetMs, cutFrame: null };
  if (onsetMs <= DELAY_TARGET_MS) return warning;

  // Preserve a connected quiet pickup. A separate quiet sound also makes trimming ambiguous.
  const quietThreshold = Math.max(peak * amplitude(RELATIVE_PEAK_DB - 12), amplitude(MINIMUM_PEAK_DB - 10));
  const quietRms = Math.max(peak * amplitude(RELATIVE_PEAK_DB - 20), amplitude(MINIMUM_PEAK_DB - 18));
  const quietActivity = (w: number) => peaks[w]! >= quietThreshold && rms[w]! >= quietRms;
  let attackStart = anchor;
  let gap = 0;
  const lookback = Math.ceil(15 * framesPerMs / hop);
  for (let w = anchor - 1; w >= Math.max(0, anchor - lookback); w--) {
    if (quietActivity(w)) {
      attackStart = w;
      gap = 0;
    } else if (++gap === 2) break;
  }
  let quietRun = 0;
  const separateSound = Math.ceil(2 * framesPerMs / hop);
  for (let w = 0; w < attackStart; w++) {
    quietRun = quietActivity(w) ? quietRun + 1 : 0;
    if (quietRun >= separateSound) return warning;
  }

  const target = attackStart * hop - Math.round(framesPerMs);
  const earliest = Math.max(1, target - Math.ceil(2 * framesPerMs), Math.ceil(onset - DELAY_TARGET_MS * framesPerMs));
  const latest = Math.min(target, Math.floor(frames - MIN_SAMPLE_MS * framesPerMs));
  const safe = Math.min(QUIET_PEAK, quietThreshold);
  for (let cut = latest; cut >= earliest; cut--) {
    if (Math.max(envelope[cut]!, envelope[cut - 1]!) <= safe) return { onsetMs, cutFrame: cut };
  }
  return warning;
}
