import { SegmentedControl, type SegmentedControlProps } from "@mantine/core";
import { type PointerEvent, useRef, useState } from "react";
import { reducedMotion } from "./motion";

// How far past an end the pill can be pulled before it stops squashing, and how thin it gets.
const SQUEEZE_RANGE = 90;
const SQUEEZE_MIN = 0.62;

/** The pill's width scale when pulled `over` pixels past an end; shared with the tool tab strip. */
export const squeezeFor = (over: number) => 1 - (1 - SQUEEZE_MIN) * Math.min(over, SQUEEZE_RANGE) / SQUEEZE_RANGE;
// Matches the indicator's slide in workbench.css.
const SETTLE_MS = 240;
const DRAG_VARS = ["--drag-x", "--drag-y", "--drag-w", "--drag-h", "--squeeze-x", "--squeeze-y"];

/**
 * Lights only the part of each label the pill is over while it is dragged: text through a
 * gradient between `--lit-from` and `--lit-to`, and each icon by how much of it is covered.
 * `from` and `to` are the pill's edges within the container.
 */
export function lightUnderPill(container: HTMLElement, labels: Iterable<HTMLElement>, from: number, to: number) {
  const origin = container.getBoundingClientRect().left + container.clientLeft;
  const left = origin + from;
  const right = origin + to;
  for (const label of labels) {
    const box = label.getBoundingClientRect();
    const clamp = (x: number) => Math.max(0, Math.min(box.width, x - box.left));
    label.style.setProperty("--lit-from", `${clamp(left)}px`);
    label.style.setProperty("--lit-to", `${clamp(right)}px`);
    for (const icon of label.querySelectorAll<SVGElement>("svg")) {
      const art = icon.getBoundingClientRect();
      const covered = Math.min(art.right, right) - Math.max(art.left, left);
      icon.style.setProperty("--lit", (Math.max(0, covered) / (art.width || 1)).toFixed(3));
    }
  }
}

export function clearLight(labels: Iterable<HTMLElement>) {
  for (const label of labels) {
    label.style.removeProperty("--lit-from");
    label.style.removeProperty("--lit-to");
    for (const icon of label.querySelectorAll<SVGElement>("svg")) icon.style.removeProperty("--lit");
  }
}

/**
 * The pill's visible edges: it is drawn `grow` times wider while held, around its center, or
 * around the end it is squashed against, which stays in place.
 */
export function squeezedEdges(left: number, width: number, squeeze: number, side: "start" | "end" | undefined, grow: number) {
  const drawn = width * grow * squeeze;
  if (side === "start") return [left, left + drawn] as const;
  if (side === "end") return [left + width - drawn, left + width] as const;
  return [left + (width - drawn) / 2, left + (width + drawn) / 2] as const;
}

// The held pill's width scale in workbench.css.
const HELD_GROW = 1.06;

const labelsOf = (root: HTMLElement) => root.querySelectorAll<HTMLElement>(".mantine-SegmentedControl-label");

interface Slot {
  left: number;
  width: number;
  center: number;
}

interface Drag {
  pointerId: number;
  startX: number;
  startCenter: number;
  slots: Slot[];
}

/** The pill's width at a center position, blended between the two nearest options. */
function pillAt(slots: Slot[], center: number) {
  const first = slots[0]!;
  const last = slots.at(-1)!;
  if (center <= first.center) return first.width;
  if (center >= last.center) return last.width;
  const next = slots.findIndex((slot) => slot.center >= center);
  const a = slots[next - 1]!;
  const b = slots[next]!;
  return a.width + (b.width - a.width) * (center - a.center) / (b.center - a.center);
}

/**
 * A segmented picker whose highlighted option can be held and slid like the tool tab strip.
 * The pill follows the pointer, squashes against either end like liquid, and the choice is
 * committed on release, so passing over options changes nothing.
 */
export function DragSegmented({ value, onChange, ...props }: Omit<SegmentedControlProps, "value" | "onChange"> & {
  value: string;
  onChange: (value: string) => void;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const drag = useRef<Drag | null>(null);
  const settle = useRef<number | undefined>(undefined);
  const values = (props.data as (string | { value: string })[]).map((item) => (typeof item === "string" ? item : item.value));

  function slotsOf(root: HTMLElement): Slot[] {
    const origin = root.getBoundingClientRect().left + root.clientLeft;
    return [...labelsOf(root)].map((label) => {
      const box = label.getBoundingClientRect();
      return { left: box.left - origin, width: box.width, center: box.left - origin + box.width / 2 };
    });
  }

  function place(root: HTMLElement, current: Drag, clientX: number) {
    const { slots } = current;
    const center = current.startCenter + clientX - current.startX;
    const width = pillAt(slots, center);
    const min = slots[0]!.left;
    const max = slots.at(-1)!.left + slots.at(-1)!.width;
    let left = center - width / 2;
    // Past an end the pill stays pinned there and squashes, harder the further it is pulled.
    const over = left < min ? min - left : left + width > max ? left + width - max : 0;
    const squeeze = squeezeFor(over);
    left = Math.max(min, Math.min(max - width, left));
    root.style.setProperty("--drag-x", `${left}px`);
    root.style.setProperty("--drag-w", `${width}px`);
    root.style.setProperty("--squeeze-x", String(squeeze));
    root.style.setProperty("--squeeze-y", String(1 + (1 - squeeze) * 0.45));
    const side = over === 0 ? undefined : center < (min + max) / 2 ? "start" : "end";
    root.dataset.squeeze = side ?? "";
    lightUnderPill(root, labelsOf(root), ...squeezedEdges(left, width, squeeze, side, HELD_GROW));
    // The option nearest the pill's center is the one a release would choose.
    let nearest = 0;
    slots.forEach((slot, i) => { if (Math.abs(slot.center - center) < Math.abs(slots[nearest]!.center - center)) nearest = i; });
    return values[nearest];
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (props.disabled || !event.isPrimary || event.button !== 0 || drag.current) return;
    const label = event.target instanceof Element && event.target.closest(".mantine-SegmentedControl-label[data-active]");
    if (!label) return;
    const root = event.currentTarget;
    const slots = slotsOf(root);
    const index = values.indexOf(value);
    if (index < 0 || !slots[index]) return;
    window.clearTimeout(settle.current);
    delete root.dataset.settling;
    root.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, startX: event.clientX, startCenter: slots[index].center, slots };
    const box = label.getBoundingClientRect();
    root.style.setProperty("--drag-y", `${box.top - root.getBoundingClientRect().top - root.clientTop}px`);
    root.style.setProperty("--drag-h", `${box.height}px`);
    place(root, drag.current, event.clientX);
    root.dataset.dragging = "";
    setPreview(value);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    const next = place(event.currentTarget, current, event.clientX);
    if (next !== undefined) setPreview(next);
  }

  function end(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    drag.current = null;
    const root = event.currentTarget;
    const committed = event.type === "pointerup";
    const chosen = committed ? preview ?? value : value;
    // The drawn pill springs onto the chosen option, then Mantine's own indicator takes over.
    const slot = current.slots[values.indexOf(chosen)];
    if (slot) {
      root.style.setProperty("--drag-x", `${slot.left}px`);
      root.style.setProperty("--drag-w", `${slot.width}px`);
    }
    root.style.setProperty("--squeeze-x", "1");
    root.style.setProperty("--squeeze-y", "1");
    delete root.dataset.squeeze;
    delete root.dataset.dragging;
    clearLight(labelsOf(root));
    root.dataset.settling = "";
    settle.current = window.setTimeout(() => {
      delete root.dataset.settling;
      for (const name of DRAG_VARS) root.style.removeProperty(name);
    }, reducedMotion() ? 0 : SETTLE_MS);
    setPreview(null);
    if (committed && chosen !== value) onChange(chosen);
  }

  return (
    <SegmentedControl {...props} value={preview ?? value} onChange={onChange}
      onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} />
  );
}
