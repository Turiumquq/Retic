import React from 'react';

/**
 * 标签栏图标。按物理像素网格绘制（150% 缩放下 1 个 viewBox 单位 = 1 个物理像素）：
 * 16px 图标用 24 格，12px 图标用 18 格；线宽 2，横竖线中心落在整数坐标上。尺寸固定。
 */
const makeIcon = (grid: 18 | 24, body: React.ReactNode): React.FC<{ style?: React.CSSProperties }> => {
  const size = grid === 24 ? 16 : 12;
  const Icon: React.FC<{ style?: React.CSSProperties }> = ({ style }) => (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${grid} ${grid}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flexShrink: 0, ...style }}
    >
      {body}
    </svg>
  );
  return Icon;
};

/** 新建标签页 */
export const TabAddIcon = makeIcon(24, <path d="M12 5v14M5 12h14" />);

/** 查看全部标签页：圆头下拉箭头 */
export const TabListIcon = makeIcon(24, <path d="M6.5 9.5l4.4 4.4q1.1 1.1 2.2 0l4.4-4.4" />);

/** 标签上的关闭按钮 */
export const TabCloseIcon = makeIcon(18, <path d="M5 5l8 8M13 5l-8 8" />);

/** 已固定的标签：图钉 */
export const TabPinIcon = makeIcon(18, (
  <path d="M6 3h6M7 3v4l-2 3h8l-2-3V3M9 10v5" />
));
