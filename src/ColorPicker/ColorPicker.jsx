import { useEffect, useRef, useState } from 'react';
import { hexToHsv, hsvToHex, normalizeHex } from './color.js';
import './ColorPicker.css';

const SWATCHES = [
  '#a855f7', '#7c3aed', '#6366f1', '#3b82f6', '#06b6d4',
  '#10b981', '#84cc16', '#eab308', '#f97316', '#ef4444',
  '#ec4899', '#f43f5e', '#ffffff', '#94a3b8', '#000000',
];

const clamp = (value) => Math.min(1, Math.max(0, value));

// color code field: applies the value on Enter or on blur
function HexInput({ value, label, onCommit }) {
  const [draft, setDraft] = useState(null);

  const apply = () => {
    const hex = draft === null ? null : normalizeHex(draft);
    if (hex) onCommit(hex);
    setDraft(null);
  };

  return (
    <input
      className="picker__hex"
      type="text"
      aria-label={label}
      spellCheck={false}
      autoComplete="off"
      value={draft ?? value}
      onFocus={(event) => event.target.select()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={apply}
      onKeyDown={(event) => {
        if (event.key === 'Enter') apply();
      }}
    />
  );
}

export default function ColorPicker({ label, value, onChange }) {
  const [open, setOpen] = useState(false);
  // HSV is kept separately so the hue is not lost on gray and black
  const [stored, setHsv] = useState(() => hexToHsv(value));
  // use the new color if it was changed from outside (a saved pair)
  const hsv = hsvToHex(stored) === value ? stored : hexToHsv(value);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const closeIfOutside = (event) => {
      if (!rootRef.current.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      triggerRef.current.focus();
    };
    document.addEventListener('pointerdown', closeIfOutside, true);
    document.addEventListener('focusin', closeIfOutside);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', closeIfOutside, true);
      document.removeEventListener('focusin', closeIfOutside);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const setFromHsv = (next) => {
    setHsv(next);
    onChange(hsvToHex(next));
  };

  const setFromHex = (hex) => {
    setHsv(hexToHsv(hex));
    onChange(hex);
  };

  const pickInArea = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setFromHsv({
      h: hsv.h,
      s: clamp((event.clientX - rect.left) / rect.width),
      v: 1 - clamp((event.clientY - rect.top) / rect.height),
    });
  };

  const moveInArea = (event) => {
    const move = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, 1],
      ArrowDown: [0, -1],
    }[event.key];
    if (!move) return;
    event.preventDefault();
    const step = event.shiftKey ? 0.1 : 0.01;
    setFromHsv({
      h: hsv.h,
      s: clamp(hsv.s + move[0] * step),
      v: clamp(hsv.v + move[1] * step),
    });
  };

  return (
    <div className="picker" ref={rootRef}>
      <span className="picker__label">{label}</span>
      <button
        ref={triggerRef}
        type="button"
        className="picker__swatch"
        style={{ background: value }}
        aria-label={`${label}: open palette`}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      />
      <HexInput value={value} label={`${label}: color code`} onCommit={setFromHex} />

      {open && (
        <div className="picker__popover" role="dialog" aria-label={label}>
          <div
            className="picker__area"
            style={{ backgroundColor: hsvToHex({ h: hsv.h, s: 1, v: 1 }) }}
            role="slider"
            tabIndex={0}
            aria-label="Saturation and brightness"
            aria-valuenow={Math.round(hsv.s * 100)}
            aria-valuetext={`saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              pickInArea(event);
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) pickInArea(event);
            }}
            onKeyDown={moveInArea}
          >
            <span
              className="picker__thumb"
              style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: value }}
            />
          </div>

          <input
            className="picker__hue"
            type="range"
            min="0"
            max="360"
            aria-label="Hue"
            value={Math.round(hsv.h)}
            onChange={(event) => setFromHsv({ ...hsv, h: Number(event.target.value) })}
          />

          <HexInput value={value} label="Color code" onCommit={setFromHex} />

          <div className="picker__presets">
            {SWATCHES.map((swatch) => (
              <button
                key={swatch}
                type="button"
                className="picker__preset"
                style={{ background: swatch }}
                aria-label={swatch}
                aria-pressed={swatch === value}
                onClick={() => setFromHex(swatch)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
