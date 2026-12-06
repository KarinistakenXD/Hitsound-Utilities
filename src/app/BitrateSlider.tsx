import { Slider } from "@mantine/core";
import { useEffect, useState } from "react";

/**
 * A plain slider for a custom bitrate, drawn like a recessed track with an apricot knob. The
 * value shows live while dragging and is committed on release, so estimates start once.
 */
export function BitrateSlider({ value, min, max, label, onChange }: {
  value: number;
  min: number;
  max: number;
  label: string;
  onChange: (value: number) => void;
}) {
  const [shown, setShown] = useState(value);
  useEffect(() => setShown(value), [value]);
  const clamped = Math.min(max, Math.max(min, shown));
  return (
    <div className="bitrate-slider">
      <span key={clamped} className="bitrate-slider-value" aria-hidden>{clamped}<span className="bitrate-slider-unit"> kbps</span></span>
      {/* The range ends sit outside the track, where the knob can't cover them. */}
      <span className="bitrate-slider-end" aria-hidden>{min}</span>
      <Slider className="bitrate-slider-track" thumbLabel={label} min={min} max={max} step={1} value={clamped}
        label={null} size="lg" w={180} onChange={setShown} onChangeEnd={onChange} />
      <span className="bitrate-slider-end" aria-hidden>{max}</span>
    </div>
  );
}
