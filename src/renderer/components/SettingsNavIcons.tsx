import React from 'react';
import { ChartCandleIcon } from './ToolbarIcons.js';

/**
 * 设置左侧大类图标（顶栏同款圆润线性风格）。16px、24 格，按物理像素网格绘制
 * （150% 缩放下 1 个 viewBox 单位 = 1 个物理像素），线宽 2，横竖线中心落在整数坐标上，
 * 主体落在 4–20 区间内。尺寸固定，改尺寸会破坏对齐。
 */
const Svg: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <svg
    width={16}
    height={16}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    style={{ flexShrink: 0 }}
  >
    {children}
  </svg>
);

/** 外观与主题：调色盘 */
export const SettingsAppearanceIcon: React.FC = () => (
  <Svg>
    <path d="M12 4a8 8 0 1 0 0 16c1 0 1.6-.7 1.6-1.6 0-.45-.17-.8-.43-1.07-.26-.27-.42-.62-.42-1.03 0-.88.72-1.6 1.6-1.6h1.75A3.9 3.9 0 0 0 20 10.8C20 7.05 16.4 4 12 4Z" />
    <g fill="currentColor" stroke="none">
      <circle cx="8.2" cy="12.4" r="1.3" />
      <circle cx="9.2" cy="8.4" r="1.3" />
      <circle cx="13.2" cy="7.4" r="1.3" />
      <circle cx="16.3" cy="9.8" r="1.3" />
    </g>
  </Svg>
);

/** 图表与 K 线：与顶栏蜡烛图图标同款 */
export const SettingsChartIcon: React.FC = ChartCandleIcon;

/** 交易与交互：圆角鼠标指针 */
export const SettingsInteractionIcon: React.FC = () => (
  <Svg>
    <path d="M5.1 5.8a.55.55 0 0 1 .7-.7l13.4 5.4a.55.55 0 0 1-.07 1.04l-5.1 1.3a2 2 0 0 0-1.44 1.44l-1.3 5.1a.55.55 0 0 1-1.04.07Z" />
  </Svg>
);

/** 数据源与备份：数据库 */
export const SettingsDataIcon: React.FC = () => (
  <Svg>
    <ellipse cx="12" cy="7" rx="7" ry="3" />
    <path d="M5 7v10c0 1.66 3.13 3 7 3s7-1.34 7-3V7" />
    <path d="M5 12c0 1.66 3.13 3 7 3s7-1.34 7-3" />
  </Svg>
);

/** 快捷键：键盘 */
export const SettingsAboutIcon: React.FC = () => (
  <Svg>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 11v5" />
    <path d="M12 8h0" strokeWidth="2.4" />
  </Svg>
);

export const SettingsShortcutsIcon: React.FC = () => (
  <Svg>
    <rect x="4" y="6" width="16" height="12" rx="3.5" />
    <path d="M8 10h0M12 10h0M16 10h0" strokeWidth="2.4" />
    <path d="M9 14h6" />
  </Svg>
);
