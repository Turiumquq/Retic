import React from 'react';

/**
 * 顶栏图标。按物理像素网格绘制（150% 缩放下 1 个 viewBox 单位 = 1 个物理像素）：
 * 16px 图标用 24 格，18px 图标用 27 格；线宽 2，横竖线中心落在整数坐标上。
 * 尺寸是固定的，改尺寸会破坏对齐。
 */
const makeIcon = (grid: 24 | 27, body: React.ReactNode): React.FC => {
  const size = grid === 24 ? 16 : 18;
  const Icon: React.FC = () => (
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
      style={{ flexShrink: 0 }}
    >
      {body}
    </svg>
  );
  return Icon;
};

const LINE_CURVE = 'M4 17C6.5 14 7 10.5 9.5 10.5S12 14 14 14 18.5 9 20 7';
const LAYOUT_FRAME = <rect x="4" y="4" width="16" height="16" rx="4" />;

// ---- 16px · 24 格：图表类型、布局 ----

export const ChartCandleIcon = makeIcon(24, (
  <>
    <path d="M7 4v16M17 5v3M17 16v3" />
    <rect x="14" y="9" width="6" height="6" rx="1.5" />
    <rect x="4" y="7" width="6" height="9" rx="1.5" fill="currentColor" />
  </>
));

export const ChartOhlcIcon = makeIcon(24, (
  <path d="M8 4v16M5 8h3M8 15h3M16 6v12M13 14h3M16 10h3" />
));

export const ChartLineIcon = makeIcon(24, (
  <>
    <path d={LINE_CURVE} />
    <circle cx="20" cy="7" r="2" fill="currentColor" stroke="none" />
  </>
));

export const ChartAreaIcon = makeIcon(24, (
  <>
    <path d={`${LINE_CURVE}V20H4Z`} fill="currentColor" fillOpacity="0.28" stroke="none" />
    <path d={LINE_CURVE} />
  </>
));

// ---- 16px · 24 格：分时时段 ----
// 同一个 24 小时表盘（0 点在正上方，顺时针），实心扇区画出该时段的美东时间；四段拼起来正好一整圈，全天即实心圆。

const SESSION_DIAL = <circle cx="12" cy="12" r="9" />;
const sessionIcon = (fill: React.ReactNode) =>
  makeIcon(24, (
    <>
      {SESSION_DIAL}
      {fill}
    </>
  ));
const sector = (d: string) => <path d={d} fill="currentColor" stroke="none" />;

export const SessionPreIcon = sessionIcon(sector('M12 12L16.76 9.25A5.5 5.5 0 0 1 15.35 16.36Z'));
export const SessionRegularIcon = sessionIcon(sector('M12 12L15.35 16.36A5.5 5.5 0 0 1 7.24 14.75Z'));
export const SessionPostIcon = sessionIcon(sector('M12 12L7.24 14.75A5.5 5.5 0 0 1 7.24 9.25Z'));
export const SessionOvernightIcon = sessionIcon(sector('M12 12L7.24 9.25A5.5 5.5 0 0 1 16.76 9.25Z'));
export const SessionAllIcon = sessionIcon(
  <circle cx="12" cy="12" r="5.5" fill="currentColor" stroke="none" />,
);

export const LayoutSingleIcon = makeIcon(24, LAYOUT_FRAME);

export const LayoutColumnsIcon = makeIcon(24, (
  <>
    {LAYOUT_FRAME}
    <path d="M12 4v16" />
  </>
));

export const LayoutRowsIcon = makeIcon(24, (
  <>
    {LAYOUT_FRAME}
    <path d="M4 12h16" />
  </>
));

export const LayoutGridIcon = makeIcon(24, (
  <>
    {LAYOUT_FRAME}
    <path d="M12 4v16M4 12h16" />
  </>
));

// ---- 18px · 27 格：右侧功能按钮 ----

/** lucide 原造型放大到 27 格，线宽补回 2 个物理像素 */
const fromLucide24 = (body: React.ReactNode) => (
  <g transform="scale(1.125)" strokeWidth={2 / 1.125}>
    {body}
  </g>
);

export const CameraIcon = makeIcon(27, (
  <>
    <path d="M4 11.5A3.5 3.5 0 0 1 7.5 8h1.6l1.3-2.1a2 2 0 0 1 1.7-.9h2.8a2 2 0 0 1 1.7.9l1.3 2.1h1.6a3.5 3.5 0 0 1 3.5 3.5v7a3.5 3.5 0 0 1-3.5 3.5h-12A3.5 3.5 0 0 1 4 18.5Z" />
    <circle cx="13.5" cy="15" r="3.8" />
    <path d="M20 11h0" strokeWidth="2.4" />
  </>
));

export const SunIcon = makeIcon(27, (
  <>
    {/* 中心 13.5 与同排图标一致；圆点中心放在整数坐标上，横竖距中心 9.5、斜向 6.5（≈9.2） */}
    <circle cx="13.5" cy="13.5" r="4.5" />
    <path
      d="M13.5 4h0M13.5 23h0M4 13.5h0M23 13.5h0M20 7h0M20 20h0M7 20h0M7 7h0"
      strokeWidth="2.4"
    />
  </>
));

export const MoonIcon = makeIcon(27, fromLucide24(
  <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
));

export const FocusIcon = makeIcon(27, (
  <>
    <path d="M4 10V7.5A3.5 3.5 0 0 1 7.5 4H10M17 4h2.5A3.5 3.5 0 0 1 23 7.5V10M23 17v2.5a3.5 3.5 0 0 1-3.5 3.5H17M10 23H7.5A3.5 3.5 0 0 1 4 19.5V17" />
    <circle cx="13.5" cy="13.5" r="2.2" fill="currentColor" stroke="none" />
  </>
));

export const FocusExitIcon = makeIcon(27, (
  <path d="M4 10h4a2 2 0 0 0 2-2V4M17 4v4a2 2 0 0 0 2 2h4M23 17h-4a2 2 0 0 0-2 2v4M10 23v-4a2 2 0 0 0-2-2H4" />
));

export const SidebarIcon = makeIcon(27, (
  <>
    <rect x="4" y="5" width="19" height="17" rx="3.5" />
    <path d="M17 5v17" />
    <path d="M20 10h0M20 14h0M20 18h0" />
  </>
));

export const SettingsIcon = makeIcon(27, fromLucide24(
  <>
    <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
    <circle cx="12" cy="12" r="3" />
  </>
));

export const UndoIcon = makeIcon(27, (
  <path d="M9 6 5 10l4 4M5 10h10.5a5.5 5.5 0 0 1 0 11H11" />
));

export const RedoIcon = makeIcon(27, (
  <path d="M18 6l4 4-4 4M22 10H11.5a5.5 5.5 0 0 0 0 11H16" />
));

// ---- 16px · 24 格：带文字的顶栏按钮（指标 / 警报 / 回放） ----

export const IndicatorIcon = makeIcon(24, (
  <>
    <path d="M13 4.5h-.5c-1.9 0-2.9 1.1-3.3 3L7.3 17c-.4 1.9-1.4 3-3.3 3" />
    <path d="M7 10h5M14 11l5.5 7M19.5 11 14 18" />
  </>
));

export const AlertIcon = makeIcon(24, (
  <>
    <path d="M4.5 17.5c1.5-1 2.5-2.6 2.5-5V11a5 5 0 0 1 10 0v1.5c0 2.4 1 4 2.5 5Z" />
    <path d="M10 20.5a2 2 0 0 0 4 0" />
    <circle cx="12" cy="4" r="1.6" fill="currentColor" stroke="none" />
  </>
));

export const ReplayIcon = makeIcon(24, (
  <>
    <path d="M11.5 7.5 5 12l6.5 4.5Z" fill="currentColor" />
    <path d="M19.5 7.5 13 12l6.5 4.5Z" />
  </>
));
