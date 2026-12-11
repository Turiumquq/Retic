import React from 'react';

/* Floating drawing bar icons: v3 style, 27 grid at 18px (1 unit = 1 physical px at 150%). */

const Svg: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 27 27"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);

/** Line color: a rounded pencil. */
export const LineColorIcon: React.FC = () => (
  <Svg>
    <path d="M17.5 5.5a2.5 2.5 0 0 1 3.5 0l.5.5a2.5 2.5 0 0 1 0 3.5L10 21l-5 1 1-5Z" />
    <path d="M15 8l4 4" />
  </Svg>
);

/** Fill color (bubbles, pins, flags): a tipped paint bucket with a drop. */
export const FillColorIcon: React.FC = () => (
  <Svg>
    <path d="M11.5 4.5l8.5 8.5-7 7a2 2 0 0 1-2.8 0l-5.7-5.7a2 2 0 0 1 0-2.8Z" />
    <path d="M5 13h14" />
    <path d="M22.5 17.5c0 1.2-.8 2-1.75 2S19 18.7 19 17.5c0-1.1 1.75-3.2 1.75-3.2s1.75 2.1 1.75 3.2Z" />
  </Svg>
);

/** Text color: a T. */
export const TextColorIcon: React.FC = () => (
  <Svg>
    <path d="M7 8V6.5h13V8" />
    <path d="M13.5 6.5V21" />
    <path d="M11 21h5" />
  </Svg>
);

/** Extend right: an anchored segment carried past its end with an arrow. */
export const ExtendRightIcon: React.FC = () => (
  <Svg>
    <circle cx="5" cy="14" r="2" />
    <circle cx="13" cy="14" r="2" />
    <path d="M7 14h4" />
    <path d="M15 14h7" />
    <path d="M19 10.5l3.5 3.5-3.5 3.5" />
  </Svg>
);
