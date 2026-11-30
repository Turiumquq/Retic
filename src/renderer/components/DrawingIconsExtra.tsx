import React from 'react';
import type { DrawingIconProps } from './DrawingIcons.js';
import { PixelGridIcon } from './PixelGridIcon.js';

const ANCHOR_FILL = 'var(--rail-anchor-fill, #141415)';

const svgBase = (size: number, className?: string, children?: React.ReactNode) => (
  <PixelGridIcon size={size} className={className}>
    {children}
  </PixelGridIcon>
);

// ===== Lines, Channels & Pitchforks =====

export const InfoLineIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="5" y1="18.5" x2="19" y2="7.5" />
    <rect x="8.5" y="4.5" width="9" height="4.5" rx="1" fill="currentColor" fillOpacity="0.14" strokeWidth="1.2" />
    <circle cx="5" cy="18.5" r="1.8" fill={ANCHOR_FILL} strokeWidth="1.45" />
    <circle cx="19" cy="7.5" r="1.8" fill={ANCHOR_FILL} strokeWidth="1.45" />
  </>);

export const TrendAngleIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="5" y1="18" x2="19.5" y2="6.5" />
    <line x1="5" y1="18" x2="20" y2="18" strokeDasharray="2 2" strokeWidth="1.2" opacity="0.7" />
    <path d="M12.5 18a7.5 7.5 0 0 0-2.1-5.2" strokeWidth="1.3" />
    <circle cx="5" cy="18" r="1.8" fill={ANCHOR_FILL} strokeWidth="1.45" />
    <circle cx="15" cy="10" r="1.8" fill={ANCHOR_FILL} strokeWidth="1.45" />
  </>);

export const CrossLineIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="3" y1="12" x2="21" y2="12" />
    <line x1="12" y1="3" x2="12" y2="21" />
    <circle cx="12" cy="12" r="2" fill={ANCHOR_FILL} strokeWidth="1.45" />
  </>);

export const RegressionTrendIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polygon points="4,13 18,4.5 20,9.5 6,18" fill="currentColor" fillOpacity="0.12" stroke="none" />
    <line x1="4" y1="13" x2="18" y2="4.5" />
    <line x1="5" y1="15.5" x2="19" y2="7" strokeDasharray="2 2" strokeWidth="1.2" />
    <line x1="6" y1="18" x2="20" y2="9.5" />
    <circle cx="5" cy="15.5" r="1.75" fill={ANCHOR_FILL} strokeWidth="1.45" />
    <circle cx="19" cy="7" r="1.75" fill={ANCHOR_FILL} strokeWidth="1.45" />
  </>);

export const FlatTopBottomIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polygon points="4.5,7 19.5,7 19.5,14 4.5,18.5" fill="currentColor" fillOpacity="0.12" stroke="none" />
    <line x1="4.5" y1="7" x2="19.5" y2="7" />
    <line x1="4.5" y1="18.5" x2="19.5" y2="14" />
    <circle cx="4.5" cy="18.5" r="1.75" fill={ANCHOR_FILL} strokeWidth="1.45" />
    <circle cx="19.5" cy="14" r="1.75" fill={ANCHOR_FILL} strokeWidth="1.45" />
    <circle cx="12" cy="7" r="1.75" fill={ANCHOR_FILL} strokeWidth="1.45" />
  </>);

export const DisjointChannelIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polygon points="4.5,11 19.5,5.5 19.5,18.5 4.5,14" fill="currentColor" fillOpacity="0.12" stroke="none" />
    <line x1="4.5" y1="11" x2="19.5" y2="5.5" />
    <line x1="4.5" y1="14" x2="19.5" y2="18.5" />
    <circle cx="4.5" cy="11" r="1.75" fill={ANCHOR_FILL} strokeWidth="1.45" />
    <circle cx="19.5" cy="5.5" r="1.75" fill={ANCHOR_FILL} strokeWidth="1.45" />
    <circle cx="12" cy="16.2" r="1.75" fill={ANCHOR_FILL} strokeWidth="1.45" />
  </>);

export const PitchforkIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="4.5" y1="19" x2="19.5" y2="4" />
    <line x1="7" y1="10.5" x2="17" y2="3.5" />
    <line x1="12.5" y1="17" x2="20.5" y2="9" />
    <line x1="7" y1="10.5" x2="12.5" y2="17" strokeDasharray="2 2" strokeWidth="1.15" opacity="0.7" />
    <circle cx="4.5" cy="19" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="7" cy="10.5" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="12.5" cy="17" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
  </>);

export const SchiffPitchforkIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="4.5" y1="14.5" x2="19.5" y2="4.5" />
    <line x1="7" y1="10" x2="17.5" y2="3" />
    <line x1="13" y1="17.5" x2="20.5" y2="10" />
    <circle cx="4.5" cy="19" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="7" cy="10" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="13" cy="17.5" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
  </>);

export const ModifiedSchiffPitchforkIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="6" y1="14.5" x2="19.5" y2="4.5" />
    <line x1="7.5" y1="10" x2="17.5" y2="3" />
    <line x1="13" y1="17.5" x2="20.5" y2="10" />
    <line x1="4.5" y1="19" x2="7.5" y2="10" strokeDasharray="2 2" strokeWidth="1.15" opacity="0.6" />
    <circle cx="4.5" cy="19" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="7.5" cy="10" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="13" cy="17.5" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
  </>);

export const InsidePitchforkIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="9" y1="15.5" x2="19.5" y2="5" />
    <line x1="4.5" y1="19" x2="15" y2="8.5" />
    <line x1="13.5" y1="12" x2="20.5" y2="19" strokeWidth="1.2" opacity="0.7" />
    <circle cx="4.5" cy="19" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="13.5" cy="12" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="16.5" cy="8" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
  </>);

// ===== Fibonacci & Gann =====

export const FibExtensionIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polyline points="4.5,18 9,10 13,14.5" strokeDasharray="2 2" strokeWidth="1.25" />
    <line x1="10" y1="5" x2="20.5" y2="5" />
    <line x1="10" y1="9" x2="20.5" y2="9" opacity="0.7" />
    <line x1="10" y1="14.5" x2="20.5" y2="14.5" />
    <circle cx="4.5" cy="18" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="9" cy="10" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="13" cy="14.5" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
  </>);

export const FibChannelIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="4" y1="11.5" x2="16.5" y2="4.5" />
    <line x1="5.5" y1="15" x2="18" y2="8" opacity="0.7" />
    <line x1="7.5" y1="19" x2="20" y2="12" />
    <circle cx="4" cy="11.5" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="16.5" cy="4.5" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="7.5" cy="19" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
  </>);

export const FibTimeZoneIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="4.5" y1="4" x2="4.5" y2="20" />
    <line x1="7.5" y1="4" x2="7.5" y2="20" />
    <line x1="12" y1="4" x2="12" y2="20" />
    <line x1="19" y1="4" x2="19" y2="20" />
    <circle cx="4.5" cy="11" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="12" cy="15" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
  </>);

export const FibSpeedFanIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="4.5" y1="19.5" x2="4.5" y2="5" />
    <line x1="4.5" y1="19.5" x2="20" y2="19.5" />
    <line x1="4.5" y1="19.5" x2="18" y2="6" />
    <line x1="4.5" y1="19.5" x2="20" y2="10.5" opacity="0.75" />
    <line x1="4.5" y1="19.5" x2="20" y2="15" opacity="0.6" />
    <circle cx="4.5" cy="19.5" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="16.5" cy="7.5" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
  </>);

export const FibTrendTimeIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polyline points="4,9 8,17.5 11.5,14" strokeDasharray="2 2" strokeWidth="1.25" />
    <line x1="11.5" y1="4" x2="11.5" y2="19.5" />
    <line x1="15.5" y1="4" x2="15.5" y2="19.5" opacity="0.75" />
    <line x1="20" y1="4" x2="20" y2="19.5" />
    <circle cx="8" cy="17.5" r="1.65" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="11.5" cy="14" r="1.65" fill={ANCHOR_FILL} strokeWidth="1.4" />
  </>);

export const FibCirclesIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <circle cx="12" cy="12" r="3.5" />
    <circle cx="12" cy="12" r="6.2" opacity="0.8" />
    <circle cx="12" cy="12" r="9" opacity="0.6" />
    <circle cx="12" cy="12" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="16.5" cy="7.5" r="1.65" fill={ANCHOR_FILL} strokeWidth="1.35" />
  </>);

export const FibSpiralIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <path d="M12.5 12.5c0-1.2 1-2.1 2.2-2.1 1.9 0 3.3 1.5 3.3 3.4 0 2.8-2.3 5-5.1 5-4 0-7.2-3.2-7.2-7.2 0-5.1 4.1-9.2 9.2-9.2" />
    <circle cx="12.5" cy="12.5" r="1.65" fill={ANCHOR_FILL} strokeWidth="1.4" />
  </>);

export const FibSpeedArcsIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <path d="M8.5 10a3.5 3.5 0 0 0 7 0" />
    <path d="M5.5 10a6.5 6.5 0 0 0 13 0" opacity="0.8" />
    <path d="M3 10a9 9 0 0 0 18 0" opacity="0.6" />
    <circle cx="12" cy="10" r="1.65" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="12" cy="19" r="1.65" fill={ANCHOR_FILL} strokeWidth="1.4" />
  </>);

export const FibWedgeIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="4.5" y1="19" x2="4.5" y2="5" />
    <line x1="4.5" y1="19" x2="19.5" y2="19" />
    <path d="M4.5 12a7 7 0 0 1 7 7" />
    <path d="M4.5 7.5a11.5 11.5 0 0 1 11.5 11.5" opacity="0.75" />
    <circle cx="4.5" cy="19" r="1.65" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="19" cy="19" r="1.65" fill={ANCHOR_FILL} strokeWidth="1.4" />
  </>);

export const PitchfanIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="4.5" y1="19" x2="12" y2="4.5" />
    <line x1="4.5" y1="19" x2="17" y2="6.5" />
    <line x1="4.5" y1="19" x2="19.5" y2="11.5" />
    <line x1="4.5" y1="19" x2="19.5" y2="17" opacity="0.7" />
    <circle cx="4.5" cy="19" r="1.65" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="12" cy="11.5" r="1.65" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="16.5" cy="16.5" r="1.65" fill={ANCHOR_FILL} strokeWidth="1.4" />
  </>);

export const GannBoxIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <rect x="4.5" y="4.5" width="15" height="15" fill="currentColor" fillOpacity="0.1" />
    <line x1="4.5" y1="9.5" x2="19.5" y2="9.5" strokeWidth="1.15" />
    <line x1="4.5" y1="14.5" x2="19.5" y2="14.5" strokeWidth="1.15" />
    <line x1="9.5" y1="4.5" x2="9.5" y2="19.5" strokeWidth="1.15" />
    <line x1="14.5" y1="4.5" x2="14.5" y2="19.5" strokeWidth="1.15" />
    <circle cx="4.5" cy="19.5" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="19.5" cy="4.5" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.4" />
  </>);

export const GannSquareFixedIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <rect x="4.5" y="4.5" width="15" height="15" fill="currentColor" fillOpacity="0.1" />
    <line x1="4.5" y1="19.5" x2="19.5" y2="4.5" strokeWidth="1.2" />
    <line x1="4.5" y1="4.5" x2="19.5" y2="19.5" strokeWidth="1.2" />
    <line x1="4.5" y1="19.5" x2="12" y2="4.5" strokeWidth="1.1" opacity="0.7" />
    <line x1="4.5" y1="19.5" x2="19.5" y2="12" strokeWidth="1.1" opacity="0.7" />
    <circle cx="4.5" cy="19.5" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="19.5" cy="4.5" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.4" />
  </>);

export const GannSquareIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <rect x="4.5" y="4.5" width="15" height="15" fill="currentColor" fillOpacity="0.1" />
    <circle cx="12" cy="12" r="7" strokeDasharray="2 2" strokeWidth="1.1" opacity="0.75" />
    <line x1="4.5" y1="19.5" x2="19.5" y2="4.5" strokeWidth="1.2" />
    <line x1="4.5" y1="12" x2="19.5" y2="12" strokeWidth="1.1" />
    <line x1="12" y1="4.5" x2="12" y2="19.5" strokeWidth="1.1" />
    <circle cx="4.5" cy="19.5" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="19.5" cy="4.5" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.4" />
  </>);

export const GannFanIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="4.5" y1="19.5" x2="11" y2="4.5" />
    <line x1="4.5" y1="19.5" x2="18.5" y2="5.5" />
    <line x1="4.5" y1="19.5" x2="20" y2="12.5" />
    <line x1="4.5" y1="19.5" x2="20" y2="17" opacity="0.75" />
    <circle cx="4.5" cy="19.5" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
    <circle cx="15" cy="9" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
  </>);

// ===== Patterns, Elliott Waves & Cycles =====

export const XabcdPatternIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polygon points="4,17 8.5,6 12.5,14" fill="currentColor" fillOpacity="0.12" stroke="none" />
    <polygon points="12.5,14 16,8 20,17" fill="currentColor" fillOpacity="0.12" stroke="none" />
    <polyline points="4,17 8.5,6 12.5,14 16,8 20,17" />
    <circle cx="4" cy="17" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.3" />
    <circle cx="8.5" cy="6" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.3" />
    <circle cx="12.5" cy="14" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.3" />
    <circle cx="16" cy="8" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.3" />
    <circle cx="20" cy="17" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.3" />
  </>);

export const CypherPatternIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polyline points="4,16 8,8 12,15 16.5,5 20,17" />
    <line x1="8" y1="8" x2="16.5" y2="5" strokeDasharray="2 2" strokeWidth="1.15" />
    <circle cx="4" cy="16" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.3" />
    <circle cx="16.5" cy="5" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.3" />
    <circle cx="20" cy="17" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.3" />
  </>);

export const AbcdPatternIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polyline points="4.5,17 10,6.5 14,13.5 19.5,5" />
    <line x1="4.5" y1="17" x2="14" y2="13.5" strokeDasharray="2 2" strokeWidth="1.15" />
    <circle cx="4.5" cy="17" r="1.55" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="10" cy="6.5" r="1.55" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="14" cy="13.5" r="1.55" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="19.5" cy="5" r="1.55" fill={ANCHOR_FILL} strokeWidth="1.35" />
  </>);

export const TrianglePatternIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polygon points="4.5,6.5 19.5,11 19.5,13 4.5,17.5" fill="currentColor" fillOpacity="0.12" stroke="none" />
    <polyline points="4.5,17.5 10,7.5 14.5,15.5 19.5,11" />
    <line x1="4.5" y1="6.5" x2="19.5" y2="11" strokeWidth="1.2" opacity="0.7" />
    <line x1="4.5" y1="17.5" x2="19.5" y2="13" strokeWidth="1.2" opacity="0.7" />
  </>);

export const ThreeDrivesIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polyline points="3.5,18 6.5,11 9.5,15 12.5,8 15.5,12 18.5,5 20.5,10" />
    <circle cx="6.5" cy="11" r="1.4" fill={ANCHOR_FILL} strokeWidth="1.3" />
    <circle cx="12.5" cy="8" r="1.4" fill={ANCHOR_FILL} strokeWidth="1.3" />
    <circle cx="18.5" cy="5" r="1.4" fill={ANCHOR_FILL} strokeWidth="1.3" />
  </>);

export const HeadShouldersIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polyline points="3.5,16.5 6.5,10 9,15 12,5 15,15 17.5,10 20.5,16.5" />
    <line x1="4.5" y1="15" x2="19.5" y2="15" strokeDasharray="2 2" strokeWidth="1.25" />
    <circle cx="12" cy="5" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.3" />
  </>);

export const ElliottImpulseIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polyline points="4,18.5 8,11 11.5,14.5 15.5,5.5 18,9.5 20.5,4" />
    <circle cx="8" cy="11" r="1.35" fill={ANCHOR_FILL} strokeWidth="1.25" />
    <circle cx="15.5" cy="5.5" r="1.35" fill={ANCHOR_FILL} strokeWidth="1.25" />
    <circle cx="20.5" cy="4" r="1.35" fill={ANCHOR_FILL} strokeWidth="1.25" />
  </>);

export const ElliottCorrectionIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polyline points="4.5,6.5 9.5,15.5 14.5,10 19.5,18.5" />
    <circle cx="9.5" cy="15.5" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="14.5" cy="10" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="19.5" cy="18.5" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.35" />
  </>);

export const ElliottTriangleIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polyline points="4,17 7.5,6.5 11,15.5 14.5,8.5 17.5,13.5 20,10.5" />
    <line x1="7.5" y1="6.5" x2="20" y2="10.5" strokeDasharray="2 2" strokeWidth="1.15" />
    <line x1="4" y1="17" x2="17.5" y2="13.5" strokeDasharray="2 2" strokeWidth="1.15" />
  </>);

export const ElliottDoubleComboIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polyline points="4,16 9,8 14.5,14 20,6" />
    <circle cx="9" cy="8" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="14.5" cy="14" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="20" cy="6" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.35" />
  </>);

export const ElliottTripleComboIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polyline points="3.5,17 7,10 10.5,14.5 14,7.5 17.5,12 20.5,5" />
    <circle cx="7" cy="10" r="1.3" fill={ANCHOR_FILL} strokeWidth="1.25" />
    <circle cx="14" cy="7.5" r="1.3" fill={ANCHOR_FILL} strokeWidth="1.25" />
    <circle cx="20.5" cy="5" r="1.3" fill={ANCHOR_FILL} strokeWidth="1.25" />
  </>);

export const CyclicLinesIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="5" y1="4" x2="5" y2="20" />
    <line x1="9.6" y1="4" x2="9.6" y2="20" />
    <line x1="14.3" y1="4" x2="14.3" y2="20" />
    <line x1="19" y1="4" x2="19" y2="20" />
    <circle cx="5" cy="12" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="9.6" cy="12" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.35" />
  </>);

export const TimeCyclesIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <path d="M3.5 16a4.25 4.25 0 0 1 8.5 0" />
    <path d="M12 16a4.25 4.25 0 0 1 8.5 0" />
    <line x1="3" y1="16" x2="21" y2="16" strokeDasharray="2 2" strokeWidth="1.2" opacity="0.65" />
    <circle cx="3.5" cy="16" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="12" cy="16" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.35" />
  </>);

export const SineLineIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <path d="M3 12c2.2-6 4.4-6 6.6 0s4.4 6 6.6 0 2.8-4.5 4.8-4.5" />
    <line x1="3" y1="12" x2="21" y2="12" strokeDasharray="2 2" strokeWidth="1.15" opacity="0.6" />
    <circle cx="6.3" cy="7.5" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="12.9" cy="16.5" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.35" />
  </>);

// ===== Prediction, Volume & Measurement =====

export const LongPositionIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <rect x="4.5" y="4.5" width="15" height="8" fill="currentColor" fillOpacity="0.16" strokeWidth="1.3" />
    <rect x="4.5" y="12.5" width="15" height="6.5" fill="currentColor" fillOpacity="0.06" strokeWidth="1.3" />
    <line x1="3.5" y1="12.5" x2="20.5" y2="12.5" strokeWidth="1.75" />
    <circle cx="4.5" cy="12.5" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="19.5" cy="4.5" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.35" />
  </>);

export const ShortPositionIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <rect x="4.5" y="5" width="15" height="6.5" fill="currentColor" fillOpacity="0.06" strokeWidth="1.3" />
    <rect x="4.5" y="11.5" width="15" height="8" fill="currentColor" fillOpacity="0.16" strokeWidth="1.3" />
    <line x1="3.5" y1="11.5" x2="20.5" y2="11.5" strokeWidth="1.75" />
    <circle cx="4.5" cy="11.5" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="19.5" cy="19.5" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.35" />
  </>);

export const ForecastIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="5" y1="6" x2="5" y2="18" strokeWidth="1.4" />
    <line x1="9.5" y1="8" x2="9.5" y2="16" strokeWidth="1.4" />
    <line x1="14" y1="5" x2="14" y2="14" strokeWidth="1.4" />
    <line x1="18.5" y1="7" x2="18.5" y2="17" strokeWidth="1.4" />
    <polyline points="16,15 18.5,17.5 21,15" strokeWidth="1.35" />
  </>);

export const BarsPatternIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="6" y1="7" x2="6" y2="17" />
    <rect x="4.8" y="9.5" width="2.4" height="5" fill="currentColor" fillOpacity="0.2" />
    <line x1="12" y1="5.5" x2="12" y2="16" />
    <rect x="10.8" y="7.5" width="2.4" height="6" fill="currentColor" fillOpacity="0.2" />
    <line x1="18" y1="8" x2="18" y2="18" />
    <rect x="16.8" y="10" width="2.4" height="5" fill="currentColor" fillOpacity="0.2" />
  </>);

export const GhostFeedIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="4" y1="18" x2="19.5" y2="6" strokeDasharray="2 2" strokeWidth="1.2" />
    <line x1="9" y1="10" x2="9" y2="17" />
    <line x1="13" y1="7" x2="13" y2="14" />
    <line x1="17" y1="4.5" x2="17" y2="11.5" />
    <circle cx="4.5" cy="17.5" r="1.65" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="19" cy="6.5" r="1.65" fill={ANCHOR_FILL} strokeWidth="1.35" />
  </>);

export const ProjectionArcIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <path d="M6 6v12h12A12 12 0 0 0 6 6z" fill="currentColor" fillOpacity="0.14" />
    <circle cx="6" cy="6" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.3" />
    <circle cx="18" cy="18" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.3" />
  </>);

export const AnchoredVwapIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="6" y1="5" x2="6" y2="19" strokeDasharray="2 2" strokeWidth="1.2" />
    <path d="M6 15c3.5-4.5 7.5-1.5 14-8" strokeWidth="1.75" />
    <circle cx="6" cy="15" r="1.8" fill={ANCHOR_FILL} strokeWidth="1.45" />
  </>);

export const FixedRangeVPIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="5" y1="4" x2="5" y2="20" />
    <line x1="19" y1="4" x2="19" y2="20" strokeDasharray="2 2" strokeWidth="1.2" />
    <rect x="5" y="6.5" width="6" height="2.4" fill="currentColor" fillOpacity="0.25" />
    <rect x="5" y="10.5" width="10.5" height="2.6" fill="currentColor" fillOpacity="0.35" />
    <rect x="5" y="15" width="7.5" height="2.4" fill="currentColor" fillOpacity="0.25" />
  </>);

export const AnchoredVPIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="6" y1="4" x2="6" y2="20" />
    <rect x="6" y="6.5" width="6.5" height="2.4" fill="currentColor" fillOpacity="0.25" />
    <rect x="6" y="10.5" width="12" height="2.6" fill="currentColor" fillOpacity="0.35" />
    <rect x="6" y="15" width="8.5" height="2.4" fill="currentColor" fillOpacity="0.25" />
    <circle cx="6" cy="12" r="1.7" fill={ANCHOR_FILL} strokeWidth="1.4" />
  </>);

export const PriceRangeIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="5" y1="5.5" x2="19" y2="5.5" />
    <line x1="5" y1="18.5" x2="19" y2="18.5" />
    <line x1="12" y1="6.5" x2="12" y2="17.5" />
    <polyline points="9.5,9 12,6.5 14.5,9" />
    <circle cx="19" cy="5.5" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.3" />
    <circle cx="5" cy="18.5" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.3" />
  </>);

export const DateRangeIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="5.5" y1="5" x2="5.5" y2="19" />
    <line x1="18.5" y1="5" x2="18.5" y2="19" />
    <line x1="6.5" y1="12" x2="17.5" y2="12" />
    <polyline points="15,9.5 17.5,12 15,14.5" />
    <circle cx="5.5" cy="19" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.3" />
    <circle cx="18.5" cy="5" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.3" />
  </>);

// ===== Brushes, Arrows & Geometric Shapes =====

export const HighlighterIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <path d="M14.5 4.5l5 5-8.5 8.5-5-5z" fill="currentColor" fillOpacity="0.18" />
    <path d="M6 13l-1.5 4.5L9 16z" />
    <line x1="4" y1="20" x2="20" y2="20" strokeWidth="2.6" opacity="0.4" />
  </>);

export const ArrowLineIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="5" y1="19" x2="18.5" y2="5.5" />
    <polyline points="12.5,5.5 18.5,5.5 18.5,11.5" />
    <circle cx="5" cy="19" r="1.75" fill={ANCHOR_FILL} strokeWidth="1.45" />
  </>);

export const ArrowMarkerIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polygon points="4.5,16 13,7.5 11,5.5 19.5,4.5 18.5,13 16.5,11 8,19.5" fill="currentColor" fillOpacity="0.18" />
  </>);

export const ArrowMarkUpIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polygon points="12,4.5 18.5,11.5 14.5,11.5 14.5,19.5 9.5,19.5 9.5,11.5 5.5,11.5" fill="currentColor" fillOpacity="0.2" />
  </>);

export const ArrowMarkDownIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polygon points="12,19.5 18.5,12.5 14.5,12.5 14.5,4.5 9.5,4.5 9.5,12.5 5.5,12.5" fill="currentColor" fillOpacity="0.2" />
  </>);

export const ArrowMarkLeftIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polygon points="4.5,12 11.5,5.5 11.5,9.5 19.5,9.5 19.5,14.5 11.5,14.5 11.5,18.5" fill="currentColor" fillOpacity="0.2" />
  </>);

export const ArrowMarkRightIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polygon points="19.5,12 12.5,5.5 12.5,9.5 4.5,9.5 4.5,14.5 12.5,14.5 12.5,18.5" fill="currentColor" fillOpacity="0.2" />
  </>);

export const RotatedRectIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polygon points="4.5,12.5 13.5,4.5 19.5,11.5 10.5,19.5" fill="currentColor" fillOpacity="0.12" />
    <circle cx="4.5" cy="12.5" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="13.5" cy="4.5" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.35" />
  </>);

export const PathToolIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polyline points="4.5,17 9,8 14,15.5 19.5,6" />
    <polyline points="15.5,6 19.5,6 19.5,10" />
    <circle cx="4.5" cy="17" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.3" />
    <circle cx="9" cy="8" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.3" />
    <circle cx="14" cy="15.5" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.3" />
  </>);

export const CircleShapeIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <circle cx="12" cy="12" r="7.5" fill="currentColor" fillOpacity="0.12" />
    <circle cx="12" cy="12" r="1.65" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="17.5" cy="7" r="1.65" fill={ANCHOR_FILL} strokeWidth="1.35" />
  </>);

export const EllipseShapeIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <ellipse cx="12" cy="12" rx="8.5" ry="5" transform="rotate(-22 12 12)" fill="currentColor" fillOpacity="0.12" />
    <circle cx="5" cy="15" r="1.55" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="19" cy="9" r="1.55" fill={ANCHOR_FILL} strokeWidth="1.35" />
  </>);

export const PolylineShapeIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polygon points="12,4 19.5,9.5 16.5,19 7.5,19 4.5,9.5" fill="currentColor" fillOpacity="0.12" />
    <circle cx="12" cy="4" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.3" />
    <circle cx="19.5" cy="9.5" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.3" />
  </>);

export const TriangleShapeIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <polygon points="12,5 19.5,18.5 4.5,18.5" fill="currentColor" fillOpacity="0.12" />
    <circle cx="12" cy="5" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="4.5" cy="18.5" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="19.5" cy="18.5" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.35" />
  </>);

export const ArcShapeIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <path d="M4.5 17.5Q12 4 19.5 17.5" fill="currentColor" fillOpacity="0.08" />
    <circle cx="4.5" cy="17.5" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="12" cy="10.7" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="19.5" cy="17.5" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.35" />
  </>);

export const CurveShapeIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <path d="M4.5 17.5Q10 5 19.5 8.5" />
    <circle cx="4.5" cy="17.5" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="11" cy="8.8" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="19.5" cy="8.5" r="1.6" fill={ANCHOR_FILL} strokeWidth="1.35" />
  </>);

export const DoubleCurveShapeIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <path d="M4 17C8 5 16 19 20 7" />
    <circle cx="4" cy="17" r="1.55" fill={ANCHOR_FILL} strokeWidth="1.35" />
    <circle cx="20" cy="7" r="1.55" fill={ANCHOR_FILL} strokeWidth="1.35" />
  </>);

// ===== Text & Annotations =====

export const TextNoteIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="6" y1="5.5" x2="18" y2="5.5" strokeWidth="1.8" />
    <line x1="12" y1="5.5" x2="12" y2="18.5" strokeWidth="1.8" />
    <line x1="9" y1="18.5" x2="15" y2="18.5" strokeWidth="1.5" />
  </>);

export const NotePinIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <path d="M5 4.5h14v11h-4.5l-2.5 3.5-2.5-3.5H5z" fill="currentColor" fillOpacity="0.12" />
    <line x1="8" y1="8.5" x2="16" y2="8.5" strokeWidth="1.3" />
    <line x1="8" y1="11.5" x2="13.5" y2="11.5" strokeWidth="1.3" />
  </>);

export const SignpostIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <rect x="4.5" y="4.5" width="15" height="8" rx="1.5" fill="currentColor" fillOpacity="0.12" />
    <line x1="12" y1="12.5" x2="12" y2="19.5" />
    <circle cx="12" cy="19.5" r="1.5" fill={ANCHOR_FILL} strokeWidth="1.35" />
  </>);

export const CalloutIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <rect x="7" y="4.5" width="13" height="9" rx="2" fill="currentColor" fillOpacity="0.12" />
    <line x1="10" y1="13.5" x2="5.5" y2="18.5" />
    <circle cx="5.5" cy="18.5" r="1.65" fill={ANCHOR_FILL} strokeWidth="1.35" />
  </>);

export const PriceLabelIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <path d="M4.5 12l4-4.5h11v9h-11z" fill="currentColor" fillOpacity="0.14" />
    <line x1="10.5" y1="12" x2="16.5" y2="12" strokeWidth="1.35" />
    <circle cx="4.5" cy="12" r="1.55" fill={ANCHOR_FILL} strokeWidth="1.35" />
  </>);

export const FlagMarkIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) =>
  svgBase(size, className, <>
    <line x1="6.5" y1="4.5" x2="6.5" y2="19.5" />
    <polygon points="6.5,5 18.5,8.5 6.5,12.5" fill="currentColor" fillOpacity="0.2" />
    <circle cx="6.5" cy="19.5" r="1.55" fill={ANCHOR_FILL} strokeWidth="1.35" />
  </>);
