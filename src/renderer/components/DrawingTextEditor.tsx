import React, { useLayoutEffect, useRef, useState } from 'react';
import type { DrawingTextFigure } from '../engine/overlays/textEditing.js';

interface DrawingTextEditorProps {
  /** The drawing's text figure, in chart-host pixels. */
  figure: DrawingTextFigure;
  initialText: string;
  fontFamily: string;
  fontWeight: string | number;
  placeholder: string;
  /** Each change while typing. */
  onInput?: (text: string) => void;
  onCommit: (text: string) => void;
  onCancel: () => void;
}

let measureCtx: CanvasRenderingContext2D | null = null;
function measureText(text: string, font: string): number {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * 8;
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
}

/** An input laid exactly over a drawing's text, so placing a text tool means typing into it. */
export const DrawingTextEditor: React.FC<DrawingTextEditorProps> = ({
  figure,
  initialText,
  fontFamily,
  fontWeight,
  placeholder,
  onInput,
  onCommit,
  onCancel,
}) => {
  const [value, setValue] = useState(initialText);
  const inputRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef(false);

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, []);

  const finish = (commit: boolean) => {
    if (doneRef.current) return;
    doneRef.current = true;
    if (commit) onCommit(value.trim());
    else onCancel();
  };

  const { attrs, styles } = figure;
  const padL = styles.paddingLeft ?? 0;
  const padR = styles.paddingRight ?? 0;
  const padT = styles.paddingTop ?? 0;
  const padB = styles.paddingBottom ?? 0;
  const font = `${fontWeight} ${styles.size}px ${fontFamily}`;
  // Room for the caret past the last character.
  const textWidth = Math.ceil(measureText(value || placeholder, font)) + 2;
  const width = textWidth + padL + padR;
  const height = styles.size + padT + padB;
  const left = attrs.align === 'center' ? attrs.x - width / 2 : attrs.x;
  const top = attrs.baseline === 'middle' ? attrs.y - height / 2 : attrs.y - height;
  const hasBox = styles.backgroundColor !== 'transparent';

  return (
    <input
      ref={inputRef}
      className={hasBox ? 'drawing-text-editor drawing-text-editor--boxed' : 'drawing-text-editor'}
      aria-label="文字"
      value={value}
      placeholder={placeholder}
      spellCheck={false}
      style={{
        left,
        top,
        width,
        height,
        font,
        color: styles.color,
        caretColor: styles.color,
        background: hasBox ? styles.backgroundColor : 'transparent',
        border: styles.borderSize ? `${styles.borderSize}px solid ${styles.borderColor}` : 'none',
        borderRadius: styles.borderRadius ?? 0,
        padding: `${padT}px ${padR}px ${padB}px ${padL}px`,
        outlineColor: hasBox ? styles.backgroundColor : styles.color,
        // A bubble's own outline already frames the text.
        ...(figure.framed ? { outline: 'none' } : {}),
      }}
      onChange={(e) => {
        setValue(e.target.value);
        onInput?.(e.target.value);
      }}
      onBlur={() => finish(true)}
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          finish(true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finish(false);
        }
      }}
    />
  );
};
