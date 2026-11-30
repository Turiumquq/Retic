import React, { useId } from 'react';

/**
 * 图表指标行图标。12px、18 格，按物理像素网格绘制（150% 缩放下 1 个 viewBox 单位 = 1 个物理像素），
 * 线宽 2，横竖线中心落在整数坐标上。尺寸固定。
 */
const Svg: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <svg
    width={12}
    height={12}
    viewBox="0 0 18 18"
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

const EYE = 'M1.5 9Q9 1.5 16.5 9 9 16.5 1.5 9Z';

/** 指标可见 */
export const EyeIcon: React.FC = () => (
  <Svg>
    <path d={EYE} />
    <circle cx="9" cy="9" r="2" fill="currentColor" stroke="none" />
  </Svg>
);

/** 指标已隐藏：眼睛被一道斜线切开 */
export const EyeOffIcon: React.FC = () => {
  const id = `ind-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const slash = 'M3.5 14.5 14.5 3.5';
  return (
    <Svg>
      <defs>
        <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="18" height="18">
          <rect width="18" height="18" fill="#fff" />
          <path d={slash} stroke="#000" strokeWidth="5" strokeLinecap="round" />
        </mask>
      </defs>
      <path d={EYE} mask={`url(#${id})`} />
      <path d={slash} />
    </Svg>
  );
};

/** 指标参数：两根滑杆 */
export const SlidersIcon: React.FC = () => (
  <Svg>
    <path d="M3 5h12M3 13h12" />
    <circle cx="11" cy="5" r="2.5" fill="currentColor" stroke="none" />
    <circle cx="7" cy="13" r="2.5" fill="currentColor" stroke="none" />
  </Svg>
);

/** 编辑脚本代码：圆头尖括号 */
export const CodeIcon: React.FC = () => (
  <Svg>
    <path d="M6.5 4.5 3.6 7.4q-1.6 1.6 0 3.2l2.9 2.9M11.5 4.5l2.9 2.9q1.6 1.6 0 3.2l-2.9 2.9" />
  </Svg>
);

/** 移除指标 */
export const RemoveIcon: React.FC = () => (
  <Svg>
    <path d="M5 5l8 8M13 5l-8 8" />
  </Svg>
);

/** 展开 / 收起用的圆头箭头 */
export const ChevronRightSmallIcon: React.FC = () => (
  <Svg>
    <path d="M7 4.5l3.6 3.6q.9.9 0 1.8L7 13.5" />
  </Svg>
);

export const ChevronDownSmallIcon: React.FC = () => (
  <Svg>
    <path d="M4.5 7l3.6 3.6q.9.9 1.8 0L13.5 7" />
  </Svg>
);
