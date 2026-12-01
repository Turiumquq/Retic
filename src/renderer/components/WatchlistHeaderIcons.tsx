import React, { useId } from 'react';

/**
 * 自选列表头图标。18px、27 格，按物理像素网格绘制（150% 缩放下 1 个 viewBox 单位 = 1 个物理像素），
 * 线宽 2，横竖线中心落在整数坐标上。尺寸固定，改尺寸会破坏对齐。
 */
interface IconProps {
  className?: string;
}

const Svg: React.FC<{ className?: string; children: React.ReactNode }> = ({ className, children }) => (
  <svg
    width={18}
    height={18}
    viewBox="0 0 27 27"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
    style={{ flexShrink: 0 }}
  >
    {children}
  </svg>
);

/** 用 mask 从底图上切出一圈空隙，再把 top 画在空隙里（加号从轮廓上"切"出来的效果）。 */
const CutOut: React.FC<{ base: React.ReactNode; cut: string; top: React.ReactNode }> = ({ base, cut, top }) => {
  const id = `wlh-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <>
      <defs>
        <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="27" height="27">
          <rect width="27" height="27" fill="#fff" />
          <path d={cut} stroke="#000" strokeWidth="6" fill="none" strokeLinecap="round" />
        </mask>
      </defs>
      <g mask={`url(#${id})`}>{base}</g>
      {top}
    </>
  );
};

export const SearchIcon: React.FC<IconProps> = ({ className }) => (
  <Svg className={className}>
    <circle cx="12" cy="12" r="7.5" />
    <path d="M8.3 12a3.7 3.7 0 0 1 3.7-3.7" />
    <path d="M18.3 18.3 22 22" strokeWidth="2.8" />
  </Svg>
);

const FOLDER =
  'M4 9.5A3.5 3.5 0 0 1 7.5 6H10c1.2 0 2 .6 2.8 1.5.8.9 1.6 1.5 2.8 1.5h3.9a3.5 3.5 0 0 1 3.5 3.5v6a3.5 3.5 0 0 1-3.5 3.5h-12A3.5 3.5 0 0 1 4 18.5Z';
const FOLDER_PLUS = 'M20 16.5v7M16.5 20h7';

export const FolderAddIcon: React.FC<IconProps> = ({ className }) => (
  <Svg className={className}>
    <CutOut
      base={<path d={FOLDER} />}
      cut={FOLDER_PLUS}
      top={<path d={FOLDER_PLUS} />}
    />
  </Svg>
);

/** 全部收起：两个圆头箭头往中间指 */
export const CollapseAllIcon: React.FC<IconProps> = ({ className }) => (
  <Svg className={className}>
    <path d="M8.5 4.5l3.9 3.9q1.1 1.1 2.2 0l3.9-3.9M8.5 22.5l3.9-3.9q1.1-1.1 2.2 0l3.9 3.9" />
  </Svg>
);

/** 全部展开：两个圆头箭头往两边指 */
export const ExpandAllIcon: React.FC<IconProps> = ({ className }) => (
  <Svg className={className}>
    <path d="M8.5 9.5l3.9-3.9q1.1-1.1 2.2 0l3.9 3.9M8.5 17.5l3.9 3.9q1.1 1.1 2.2 0l3.9-3.9" />
  </Svg>
);

export const RefreshIcon: React.FC<IconProps> = ({ className }) => (
  <Svg className={className}>
    <path d="M21.8 13.5A8.3 8.3 0 1 1 18.84 7.14" />
    <path d="M20 3.5V7q0 1-1 1h-3.5" />
  </Svg>
);

const STAR =
  'M11.22 6.15Q12.4 3.95 13.58 6.15L14.84 8.51Q15.31 9.4 16.29 9.57L18.93 10.04Q21.39 10.48 19.65 12.28L17.8 14.21Q17.11 14.93 17.24 15.92L17.61 18.57Q17.95 21.05 15.71 19.95L13.3 18.79Q12.4 18.35 11.5 18.79L9.09 19.95Q6.85 21.05 7.19 18.57L7.56 15.92Q7.69 14.93 7 14.21L5.15 12.28Q3.41 10.48 5.87 10.04L8.51 9.57Q9.49 9.4 9.96 8.51Z';
const STAR_PLUS = 'M21 18v6M18 21h6';

/** 添加品种到自选：圆角星 + 切出来的加号 */
export const AddSymbolIcon: React.FC<IconProps> = ({ className }) => (
  <Svg className={className}>
    <CutOut base={<path d={STAR} />} cut={STAR_PLUS} top={<path d={STAR_PLUS} />} />
  </Svg>
);

/** 美股盘前：地平线日出（琥珀金） */
export const SessionPreIcon: React.FC<IconProps> = ({ className }) => (
  <svg
    width={14}
    height={14}
    viewBox="0 0 16 16"
    fill="none"
    aria-hidden="true"
    className={className}
    style={{ flexShrink: 0 }}
  >
    <path
      d="M4.2 11.2a3.8 3.8 0 0 1 7.6 0Z"
      fill="currentColor"
      fillOpacity="0.22"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinejoin="round"
    />
    <path
      d="M2.2 11.4h11.6M8 3.2v1.6M4.1 5.1l1.1 1.1M11.9 5.1l-1.1 1.1"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
    />
  </svg>
);

/** 美股盘后：暮色弯月（蔚蓝） */
export const SessionPostIcon: React.FC<IconProps> = ({ className }) => (
  <svg
    width={14}
    height={14}
    viewBox="0 0 16 16"
    fill="none"
    aria-hidden="true"
    className={className}
    style={{ flexShrink: 0 }}
  >
    <path
      d="M12.4 10.1a4.7 4.7 0 0 1-6.5-6.5A5.1 5.1 0 1 0 12.4 10.1Z"
      fill="currentColor"
      fillOpacity="0.22"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** 美股夜盘：深夜星月（靛紫） */
export const SessionOvernightIcon: React.FC<IconProps> = ({ className }) => (
  <svg
    width={14}
    height={14}
    viewBox="0 0 16 16"
    fill="none"
    aria-hidden="true"
    className={className}
    style={{ flexShrink: 0 }}
  >
    <path
      d="M11.1 11.1a4.4 4.4 0 0 1-5.8-5.8A4.7 4.7 0 1 0 11.1 11.1Z"
      fill="currentColor"
      fillOpacity="0.22"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M11.7 2.4l.48 1.25 1.25.48-1.25.48-.48 1.25-.48-1.25-1.25-.48 1.25-.48.48-1.25Z"
      fill="currentColor"
    />
  </svg>
);
