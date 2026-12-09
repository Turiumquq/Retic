import React from 'react';
import { PixelGridIcon } from './PixelGridIcon.js';

export interface DrawingIconProps {
  size?: number;
  className?: string;
}

const ANCHOR_FILL = 'var(--rail-anchor-fill, #141415)';

/** 十字准星 / 选择工具 */
export const CrosshairToolIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) => (
  <PixelGridIcon size={size} className={className}>
    <line x1="12" y1="3.5" x2="12" y2="9" />
    <line x1="12" y1="15" x2="12" y2="20.5" />
    <line x1="3.5" y1="12" x2="9" y2="12" />
    <line x1="15" y1="12" x2="20.5" y2="12" />
    <circle cx="12" cy="12" r="1.4" strokeWidth="1.25" opacity="0.65" />
  </PixelGridIcon>
);

/** 趋势线段 (segment) */
export const TrendSegmentIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) => (
  <PixelGridIcon size={size} className={className}>
    <line x1="5.5" y1="18.5" x2="18.5" y2="5.5" />
    <circle cx="5.5" cy="18.5" r="2" fill={ANCHOR_FILL} strokeWidth="1.5" />
    <circle cx="18.5" cy="5.5" r="2" fill={ANCHOR_FILL} strokeWidth="1.5" />
  </PixelGridIcon>
);

/** 射线 (rayLine) */
export const RayLineIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) => (
  <PixelGridIcon size={size} className={className}>
    <line x1="5" y1="19" x2="20" y2="4" />
    <polyline points="16.5 4 20 4 20 7.5" strokeWidth="1.35" opacity="0.78" />
    <circle cx="5.5" cy="18.5" r="2" fill={ANCHOR_FILL} strokeWidth="1.5" />
    <circle cx="12" cy="12" r="2" fill={ANCHOR_FILL} strokeWidth="1.5" />
  </PixelGridIcon>
);

/** 无限延长趋势线 (straightLine) */
export const StraightLineIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) => (
  <PixelGridIcon size={size} className={className}>
    <line x1="3.5" y1="20.5" x2="20.5" y2="3.5" />
    <circle cx="8.5" cy="15.5" r="2" fill={ANCHOR_FILL} strokeWidth="1.5" />
    <circle cx="15.5" cy="8.5" r="2" fill={ANCHOR_FILL} strokeWidth="1.5" />
  </PixelGridIcon>
);

/** 水平支撑 / 阻力线 (horizontalStraightLine) */
export const HorizontalLineIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) => (
  <PixelGridIcon size={size} className={className}>
    <line x1="3" y1="12" x2="21" y2="12" />
    <circle cx="12" cy="12" r="2.1" fill={ANCHOR_FILL} strokeWidth="1.5" />
  </PixelGridIcon>
);

/** 水平射线 (horizontalRayLine) */
export const HorizontalRayIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) => (
  <PixelGridIcon size={size} className={className}>
    <line x1="5.5" y1="12" x2="21" y2="12" />
    <circle cx="5.5" cy="12" r="2.1" fill={ANCHOR_FILL} strokeWidth="1.5" />
    <line x1="12" y1="12" x2="12" y2="12" />
  </PixelGridIcon>
);

/** 价格参考线 (priceLine) */
export const PriceLineIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) => (
  <PixelGridIcon size={size} className={className}>
    <line x1="4.5" y1="15" x2="20.5" y2="15" />
    <rect
      x="11"
      y="7"
      width="9"
      height="5"
      rx="1.5"
      fill="currentColor"
      fillOpacity="0.12"
      strokeWidth="1.4"
    />
    <line x1="13.2" y1="9.5" x2="17.8" y2="9.5" strokeWidth="1.25" opacity="0.8" />
    <circle cx="5" cy="15" r="2" fill={ANCHOR_FILL} strokeWidth="1.5" />
  </PixelGridIcon>
);

/** 垂直时间参考线 (verticalStraightLine) */
export const VerticalLineIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) => (
  <PixelGridIcon size={size} className={className}>
    <line x1="12" y1="3" x2="12" y2="21" />
    <circle cx="12" cy="12" r="2.1" fill={ANCHOR_FILL} strokeWidth="1.5" />
  </PixelGridIcon>
);

/** 平行通道 (parallelStraightLine) */
export const ParallelChannelIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) => (
  <PixelGridIcon size={size} className={className}>
    <polygon
      points="4,13.5 16.5,4.5 20,10.5 7.5,19.5"
      fill="currentColor"
      fillOpacity="0.12"
      stroke="none"
    />
    <line x1="4" y1="13.5" x2="16.5" y2="4.5" />
    <line x1="7.5" y1="19.5" x2="20" y2="10.5" />
    <circle cx="7.5" cy="19.5" r="1.85" fill={ANCHOR_FILL} strokeWidth="1.5" />
    <circle cx="16.5" cy="13" r="1.85" fill={ANCHOR_FILL} strokeWidth="1.5" />
    <circle cx="10.25" cy="9" r="1.85" fill={ANCHOR_FILL} strokeWidth="1.5" />
  </PixelGridIcon>
);

/** 等距价格通道 (priceChannelLine) */
export const PriceChannelIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) => (
  <PixelGridIcon size={size} className={className}>
    <polygon
      points="4,12.5 16,4 20,11 8,19.5"
      fill="currentColor"
      fillOpacity="0.12"
      stroke="none"
    />
    <line x1="4" y1="12.5" x2="16" y2="4" />
    <line
      x1="6"
      y1="16"
      x2="18"
      y2="7.5"
      strokeDasharray="2.2 2.2"
      strokeWidth="1.2"
      opacity="0.75"
    />
    <line x1="8" y1="19.5" x2="20" y2="11" />
    <circle cx="8" cy="19.5" r="1.85" fill={ANCHOR_FILL} strokeWidth="1.5" />
    <circle cx="16.5" cy="13.5" r="1.85" fill={ANCHOR_FILL} strokeWidth="1.5" />
    <circle cx="10" cy="8.25" r="1.85" fill={ANCHOR_FILL} strokeWidth="1.5" />
  </PixelGridIcon>
);

/** 斐波那契回调 (fibonacciLine) */
export const FibonacciIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) => (
  <PixelGridIcon size={size} className={className}>
    <line x1="3.5" y1="4.5" x2="20.5" y2="4.5" />
    <line x1="3.5" y1="9.5" x2="20.5" y2="9.5" opacity="0.6" />
    <line x1="3.5" y1="14.5" x2="20.5" y2="14.5" opacity="0.6" />
    <line x1="3.5" y1="19.5" x2="20.5" y2="19.5" />
    <line x1="7" y1="19.5" x2="17" y2="4.5" strokeDasharray="2 2" strokeWidth="1.25" opacity="0.7" />
    <circle cx="7" cy="19.5" r="1.85" fill={ANCHOR_FILL} strokeWidth="1.5" />
    <circle cx="17" cy="4.5" r="1.85" fill={ANCHOR_FILL} strokeWidth="1.5" />
  </PixelGridIcon>
);

/** 矩形箱体 (rectBox) */
export const RectBoxIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) => (
  <PixelGridIcon size={size} className={className}>
    <rect x="4.5" y="6.5" width="15" height="11" rx="1" fill="currentColor" fillOpacity="0.12" />
    <line
      x1="5.5"
      y1="12"
      x2="18.5"
      y2="12"
      strokeDasharray="2 2"
      strokeWidth="1.2"
      opacity="0.6"
    />
    <circle cx="4.5" cy="6.5" r="1.85" fill={ANCHOR_FILL} strokeWidth="1.5" />
    <circle cx="19.5" cy="17.5" r="1.85" fill={ANCHOR_FILL} strokeWidth="1.5" />
  </PixelGridIcon>
);

/** 自由画笔 (brush) */
export const BrushToolIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) => (
  <PixelGridIcon size={size} className={className}>
    <path
      d="M16.2 3.8l4 4L10.5 17.5l-4.6.6.6-4.6z"
      fill="currentColor"
      fillOpacity="0.12"
    />
    <line x1="13.8" y1="6.2" x2="17.8" y2="10.2" strokeWidth="1.35" />
    <path d="M4 20.2c2.5-1.4 4.8.8 7.5-.4 1.6-.7 3.1-1.3 5.2-1.1" strokeWidth="1.4" opacity="0.85" />
  </PixelGridIcon>
);

/** 文字气泡标注 (simpleAnnotation) */
export const AnnotationIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) => (
  <PixelGridIcon size={size} className={className}>
    <rect x="4" y="4" width="16" height="10" rx="2.5" fill="currentColor" fillOpacity="0.12" />
    <line x1="7.5" y1="7.8" x2="16.5" y2="7.8" strokeWidth="1.35" />
    <line x1="7.5" y1="10.6" x2="13.5" y2="10.6" strokeWidth="1.35" />
    <line x1="12" y1="14" x2="12" y2="18.2" strokeDasharray="1.8 1.8" strokeWidth="1.35" />
    <circle cx="12" cy="19.5" r="1.85" fill={ANCHOR_FILL} strokeWidth="1.5" />
  </PixelGridIcon>
);

/** 价格标签 (simpleTag) */
export const PriceTagIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) => (
  <PixelGridIcon size={size} className={className}>
    <line x1="3.5" y1="12" x2="9.5" y2="12" strokeDasharray="2 2" strokeWidth="1.4" />
    <path
      d="M9.5 12L12.5 8h7.2a1.3 1.3 0 0 1 1.3 1.3v5.4a1.3 1.3 0 0 1-1.3 1.3H12.5z"
      fill="currentColor"
      fillOpacity="0.12"
    />
    <circle cx="13.2" cy="12" r="0.9" fill="currentColor" stroke="none" />
  </PixelGridIcon>
);

/** 涨跌幅测距尺 (measureRange) */
export const MeasureRulerIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) => (
  <PixelGridIcon size={size} className={className}>
    <g transform="rotate(-45 12 12)">
      <rect
        x="2.5"
        y="8.5"
        width="19"
        height="7"
        rx="1.5"
        fill="currentColor"
        fillOpacity="0.12"
      />
      <line x1="6.5" y1="8.5" x2="6.5" y2="11.5" strokeWidth="1.35" />
      <line x1="10" y1="8.5" x2="10" y2="12.5" strokeWidth="1.35" />
      <line x1="14" y1="8.5" x2="14" y2="11.5" strokeWidth="1.35" />
      <line x1="17.5" y1="8.5" x2="17.5" y2="12.5" strokeWidth="1.35" />
    </g>
  </PixelGridIcon>
);

/** 磁铁吸附工具 (弱/强状态) */
export const MagnetToolIcon: React.FC<DrawingIconProps & { strong?: boolean }> = ({
  size = 24,
  className,
  strong = false,
}) => (
  <PixelGridIcon size={size} className={className}>
    <path
      d="M6.5 6.5V13a5.5 5.5 0 0 0 11 0V6.5h-3V13a2.5 2.5 0 0 1-5 0V6.5z"
      fill="currentColor"
      fillOpacity="0.12"
    />
    <line x1="6.5" y1="9.2" x2="9.5" y2="9.2" strokeWidth="1.4" />
    <line x1="14.5" y1="9.2" x2="17.5" y2="9.2" strokeWidth="1.4" />
    {strong && (
      <>
        <path d="M9.5 4.2a3.5 3.5 0 0 1 5 0" strokeWidth="1.3" />
        <path d="M7.5 2.5a6.2 6.2 0 0 1 9 0" strokeWidth="1.25" opacity="0.7" />
      </>
    )}
  </PixelGridIcon>
);

/** 保持连续画线模式 (pencil + pin loop) */
export const StayDrawingIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) => (
  <PixelGridIcon size={size} className={className}>
    <path
      d="M14.2 4.5l3.3 3.3-8.6 8.6-4.1.8.8-4.1z"
      fill="currentColor"
      fillOpacity="0.12"
    />
    <rect
      x="13.5"
      y="14.8"
      width="6.5"
      height="5"
      rx="1.2"
      fill={ANCHOR_FILL}
      strokeWidth="1.4"
    />
    <path d="M15 14.8v-1.5a1.75 1.75 0 0 1 3.5 0v1.5" strokeWidth="1.35" />
  </PixelGridIcon>
);

/** 锁定 / 解锁全部画线 */
export const LockDrawingsIcon: React.FC<DrawingIconProps & { locked?: boolean }> = ({
  size = 24,
  className,
  locked = false,
}) => (
  <PixelGridIcon size={size} className={className}>
    <rect
      x="5.5"
      y="10.5"
      width="13"
      height="9.5"
      rx="2"
      fill="currentColor"
      fillOpacity={locked ? '0.2' : '0.08'}
    />
    {locked ? (
      <path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3" />
    ) : (
      <path d="M8.5 10.5V7.2a3.5 3.5 0 0 1 6.8-1.1" />
    )}
    <circle cx="12" cy="15.2" r="1.1" fill="currentColor" stroke="none" />
  </PixelGridIcon>
);

/** 隐藏 / 显示全部画线 */
export const VisibilityDrawingsIcon: React.FC<DrawingIconProps & { visible?: boolean }> = ({
  size = 24,
  className,
  visible = true,
}) => (
  <PixelGridIcon size={size} className={className}>
    <path
      d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"
      fill="currentColor"
      fillOpacity={visible ? '0.1' : '0.04'}
    />
    <circle cx="12" cy="12" r="2.6" />
    {!visible && <line x1="4" y1="20" x2="20" y2="4" strokeWidth="1.6" />}
  </PixelGridIcon>
);

/** 清空画线图标 */
export const ClearDrawingsIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) => (
  <PixelGridIcon size={size} className={className}>
    <line x1="4.5" y1="6.5" x2="19.5" y2="6.5" />
    <path d="M9.5 6.5V4.8a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.7" />
    <path
      d="M6.5 6.5l1 12.2a1.5 1.5 0 0 0 1.5 1.3h6a1.5 1.5 0 0 0 1.5-1.3l1-12.2"
      fill="currentColor"
      fillOpacity="0.09"
    />
    <line x1="10" y1="10.2" x2="10.3" y2="16.2" strokeWidth="1.35" />
    <line x1="14" y1="10.2" x2="13.7" y2="16.2" strokeWidth="1.35" />
  </PixelGridIcon>
);

/** 收藏工具栏（显示 / 隐藏） */
export const FavoriteToolsIcon: React.FC<DrawingIconProps> = ({ size = 24, className }) => (
  <PixelGridIcon size={size} className={className}>
    <path
      d="M12 3.8l2.5 5.1 5.6.8-4.05 3.95.95 5.6L12 16.6l-5 2.65.95-5.6L3.9 9.7l5.6-.8z"
      fill="currentColor"
      fillOpacity="0.1"
      strokeLinejoin="round"
    />
  </PixelGridIcon>
);

/** 分组工具栏右侧小展开三角 */
export const FlyoutArrowIcon: React.FC<{ size?: number; className?: string }> = ({
  size = 8,
  className,
}) => (
  <svg width={size} height={size} viewBox="0 0 6 6" fill="currentColor" className={className}>
    <path d="M1.5 0.7L4.9 3L1.5 5.3Z" />
  </svg>
);

export * from './DrawingIconsExtra.js';
