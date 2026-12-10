import React from 'react';
import { SelectBox } from './SelectBox.js';
import { lineWidthChoices, StrokeGlyph } from './StrokeGlyph.js';

/** Line width picker: each option drawn at its own width. */
export const LineWidthSelect: React.FC<{
  value: number;
  onChange: (width: number) => void;
  choices?: number[];
}> = ({ value, onChange, choices }) => (
  <SelectBox
    fit
    mono
    className="stroke-select"
    ariaLabel="线宽"
    value={value}
    onChange={onChange}
    options={(choices ?? lineWidthChoices(value)).map((w) => ({
      value: w,
      label: `${w}px`,
      icon: <StrokeGlyph width={w} length={28} />,
    }))}
  />
);

/** Solid / dashed picker: each option drawn in its own pattern. */
export const LineStyleSelect: React.FC<{
  value: 'solid' | 'dashed';
  onChange: (style: 'solid' | 'dashed') => void;
}> = ({ value, onChange }) => (
  <SelectBox
    fit
    className="stroke-select"
    ariaLabel="线型"
    value={value}
    onChange={onChange}
    options={[
      { value: 'solid' as const, label: '实线', icon: <StrokeGlyph width={2} length={28} /> },
      { value: 'dashed' as const, label: '虚线', icon: <StrokeGlyph width={2} dashed length={28} /> },
    ]}
  />
);
