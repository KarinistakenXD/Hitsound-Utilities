export const DELAY_TARGET_MS = 5;
export const MIN_SAMPLE_MS = 25;

const amplitude = (db: number) => 10 ** (db / 20);
const RELATIVE_PEAK_DB = -26;
const MINIMUM_PEAK_DB = -55;
const QUIET_PEAK = amplitude(-45);
const HIT_SEARCH_MS = 15;

export function analyzeSampleDelay(channels: Float32Array[], sampleRate: number): {
  onsetMs: number;
  cutFrame: number | null;
  /** The cut removes quiet sound, not only silence, so the mapper has to listen first. */
  needsListening?: true;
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
  const strongWindow = (w: number) => peaks[w]! >= 3 * threshold && rms[w]! >= 3 * rmsThreshold;
  let anchor = 0;
  for (; anchor < windows; anchor++) {
    if (!attackWindow(anchor)) continue;
    const sustained = [1, 2, 3].some((offset) => attackWindow(anchor + offset));
    if (sustained || strongWindow(anchor)) break;
  }
  if (anchor === windows) return null;

  let onset = anchor * hop;
  while (envelope[onset]! < threshold) onset++;
  const onsetMs = onset / framesPerMs;
  const warning = { onsetMs, cutFrame: null };
  if (onsetMs <= DELAY_TARGET_MS) return warning;

  // Everything before the wave gets tall counts as quiet lead-in, even when it moves a little.
  let hit = anchor;
  const searchEnd = Math.min(windows, anchor + Math.ceil(HIT_SEARCH_MS * framesPerMs / hop));
  while (hit < searchEnd && !strongWindow(hit)) hit++;
  if (hit === searchEnd) hit = anchor;

  // Cut at the quietest point 1 to 3 ms before the hit, where every channel is near zero.
  const quietThreshold = Math.max(peak * amplitude(RELATIVE_PEAK_DB - 12), amplitude(MINIMUM_PEAK_DB - 10));
  const quietRms = Math.max(peak * amplitude(RELATIVE_PEAK_DB - 20), amplitude(MINIMUM_PEAK_DB - 18));
  const earliest = Math.max(1, Math.ceil(hit * hop - 3 * framesPerMs));
  const latest = Math.floor(Math.min(hit * hop - framesPerMs, frames - MIN_SAMPLE_MS * framesPerMs));
  let level = Math.min(QUIET_PEAK, quietThreshold);
  let cutFrame: number | null = null;
  for (let cut = earliest; cut <= latest; cut++) {
    const boundary = Math.max(envelope[cut]!, envelope[cut - 1]!);
    if (boundary <= level) {
      level = boundary;
      cutFrame = cut;
    }
  }
  if (cutFrame === null) return warning;
  for (let w = 0; w * hop < cutFrame; w++) {
    if (peaks[w]! >= quietThreshold && rms[w]! >= quietRms) return { onsetMs, cutFrame, needsListening: true };
  }
  return { onsetMs, cutFrame };
}
