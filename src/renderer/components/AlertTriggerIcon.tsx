import React from 'react';
import type { AlertChangeTrigger, AlertCloseTrigger, AlertPriceTrigger } from '../../shared/types.js';

export type TriggerShape = AlertPriceTrigger | `change-${AlertChangeTrigger}` | `close-${AlertCloseTrigger}`;

const LEVEL = <path d="M1 9.5h16" strokeDasharray="2 2" opacity="0.6" />;
const CHANNEL = <path d="M1 5h16 M1 13h16" strokeDasharray="2 2" opacity="0.6" />;

const SHAPES: Record<TriggerShape, React.ReactNode> = {
  crossUp: (
    <>
      {LEVEL}
      <path d="M2 15 L7 13 L11 6 L15.5 3.5" />
      <path d="M12.5 3 L15.5 3.5 L14.6 6.4" />
    </>
  ),
  crossDown: (
    <>
      {LEVEL}
      <path d="M2 3 L7 5 L11 12 L15.5 14.5" />
      <path d="M12.5 15 L15.5 14.5 L14.6 11.6" />
    </>
  ),
  cross: (
    <>
      {LEVEL}
      <path d="M1.5 14 L5.5 4.5 L10 14 L14.5 4.5 L16.5 7" />
    </>
  ),
  gte: (
    <>
      <rect x="1" y="2" width="16" height="7.5" fill="currentColor" stroke="none" opacity="0.18" />
      <path d="M1 9.5h16" />
    </>
  ),
  lte: (
    <>
      <rect x="1" y="9.5" width="16" height="7.5" fill="currentColor" stroke="none" opacity="0.18" />
      <path d="M1 9.5h16" />
    </>
  ),
  enter: (
    <>
      {CHANNEL}
      <path d="M2 16.5 L6 15 L9.5 9 L16 8" />
    </>
  ),
  exit: (
    <>
      {CHANNEL}
      <path d="M2 9 L8.5 10 L12 3 L16 1.5" />
    </>
  ),
  inside: (
    <>
      <rect x="1" y="5" width="16" height="8" fill="currentColor" stroke="none" opacity="0.18" />
      <path d="M1 5h16 M1 13h16" />
    </>
  ),
  outside: (
    <>
      <rect x="1" y="1" width="16" height="4" fill="currentColor" stroke="none" opacity="0.18" />
      <rect x="1" y="13" width="16" height="4" fill="currentColor" stroke="none" opacity="0.18" />
      <path d="M1 5h16 M1 13h16" />
    </>
  ),
  'change-up': <path d="M4 14 L14 4 M8 4 H14 V10" />,
  'change-down': <path d="M4 4 L14 14 M8 14 H14 V8" />,
  'change-either': <path d="M9 2 V16 M5.5 5.5 L9 2 L12.5 5.5 M5.5 12.5 L9 16 L12.5 12.5" />,
  'close-above': (
    <>
      {LEVEL}
      <rect x="6.5" y="2.5" width="5" height="5" />
      <path d="M9 1 V2.5 M9 7.5 V9" />
    </>
  ),
  'close-below': (
    <>
      {LEVEL}
      <rect x="6.5" y="11" width="5" height="5" />
      <path d="M9 10 V11 M9 16 V17.5" />
    </>
  ),
};

/** Small diagram of what an alert trigger looks like on a chart. */
export const AlertTriggerIcon: React.FC<{ shape: TriggerShape }> = ({ shape }) => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 18 18"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {SHAPES[shape]}
  </svg>
);
