import React, { useEffect, useState } from 'react';

/**
 * 把按 24 格画的图标换算到物理像素网格再渲染：
 * viewBox 直接用物理像素尺寸（size × devicePixelRatio），所有坐标按比例换算后取整，
 * 线宽换成整数物理像素（主线 2、辅助细线 1、粗线 3），这样横竖线都落在整像素上，不发虚。
 * 圆、弧线、斜线本身仍靠抗锯齿，只把圆心和端点对齐。
 *
 * 传入的 size 请用在当前缩放下能得到整数物理像素的值（150% 缩放下用偶数）。
 */

const GRID = 24;

function useDevicePixelRatio(): number {
  const [dpr, setDpr] = useState(() => (typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1));
  useEffect(() => {
    const mq = window.matchMedia(`(resolution: ${dpr}dppx)`);
    const onChange = () => setDpr(window.devicePixelRatio || 1);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [dpr]);
  return dpr;
}

/** 保留原图的主次：粗线 3、主线 2、辅助细线（原线宽 < 1.35，如虚线、刻度）1 个物理像素 */
const physicalStroke = (w: unknown): number => {
  const n = typeof w === 'number' ? w : parseFloat(String(w));
  if (!Number.isFinite(n)) return 2;
  if (n >= 2.2) return 3;
  if (n >= 1.35) return 2;
  return 1;
};

/** 线宽为偶数时中心落在整数坐标，奇数时落在 .5 */
const snapper = (odd: boolean) => (v: number) => (odd ? Math.round(v - 0.5) + 0.5 : Math.round(v));

const num = (v: unknown): number => (typeof v === 'number' ? v : parseFloat(String(v)));

const PATH_TOKEN = /[a-zA-Z]|-?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g;
const ARGC: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** 解析 path，转成绝对坐标，按比例换算并取整 */
function transformPath(d: string, k: number, snap: (v: number) => number): string {
  const tokens = d.match(PATH_TOKEN) ?? [];
  let i = 0;
  let cmd = '';
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  const out: string[] = [];
  const P = (v: number) => +snap(v * k).toFixed(2);
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++];
    const up = cmd.toUpperCase();
    const rel = cmd !== up;
    if (up === 'Z') {
      out.push('Z');
      x = sx;
      y = sy;
      continue;
    }
    const n = ARGC[up];
    if (n === undefined) break;
    const a = tokens.slice(i, i + n).map(Number);
    if (a.length < n || a.some((v) => Number.isNaN(v))) break;
    i += n;
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    switch (up) {
      case 'M':
      case 'L':
      case 'T':
        x = a[0] + ox;
        y = a[1] + oy;
        out.push(`${up}${P(x)} ${P(y)}`);
        if (up === 'M') {
          sx = x;
          sy = y;
          cmd = rel ? 'l' : 'L';
        }
        break;
      case 'H':
        x = a[0] + ox;
        out.push(`H${P(x)}`);
        break;
      case 'V':
        y = a[0] + oy;
        out.push(`V${P(y)}`);
        break;
      case 'C':
        out.push(`C${P(a[0] + ox)} ${P(a[1] + oy)} ${P(a[2] + ox)} ${P(a[3] + oy)} ${P(a[4] + ox)} ${P(a[5] + oy)}`);
        x = a[4] + ox;
        y = a[5] + oy;
        break;
      case 'S':
      case 'Q':
        out.push(`${up}${P(a[0] + ox)} ${P(a[1] + oy)} ${P(a[2] + ox)} ${P(a[3] + oy)}`);
        x = a[2] + ox;
        y = a[3] + oy;
        break;
      case 'A':
        x = a[5] + ox;
        y = a[6] + oy;
        out.push(`A${+(a[0] * k).toFixed(2)} ${+(a[1] * k).toFixed(2)} ${a[2]} ${a[3]} ${a[4]} ${P(x)} ${P(y)}`);
        break;
    }
  }
  return out.join('');
}

function transformElement(node: React.ReactNode, k: number, inheritedStroke: number, key?: React.Key): React.ReactNode {
  if (Array.isArray(node)) return node.map((c, i) => transformElement(c, k, inheritedStroke, i));
  if (!React.isValidElement(node)) return node;
  const el = node as React.ReactElement<Record<string, unknown>>;
  const props = el.props;

  if (el.type === React.Fragment) {
    return <React.Fragment key={key ?? el.key ?? undefined}>{transformElement(props.children as React.ReactNode, k, inheritedStroke)}</React.Fragment>;
  }

  const next: Record<string, unknown> = { key: key ?? el.key ?? undefined };
  const stroke = props.strokeWidth !== undefined ? physicalStroke(props.strokeWidth) : inheritedStroke;
  if (props.strokeWidth !== undefined) next.strokeWidth = stroke;
  const snap = snapper(stroke % 2 === 1);
  const P = (v: unknown) => +snap(num(v) * k).toFixed(2);
  const S = (v: unknown) => +(num(v) * k).toFixed(2);

  switch (el.type) {
    case 'line':
      for (const a of ['x1', 'y1', 'x2', 'y2']) if (props[a] !== undefined) next[a] = P(props[a]);
      break;
    case 'circle':
      if (props.cx !== undefined) next.cx = P(props.cx);
      if (props.cy !== undefined) next.cy = P(props.cy);
      if (props.r !== undefined) next.r = S(props.r);
      break;
    case 'ellipse':
      if (props.cx !== undefined) next.cx = P(props.cx);
      if (props.cy !== undefined) next.cy = P(props.cy);
      if (props.rx !== undefined) next.rx = S(props.rx);
      if (props.ry !== undefined) next.ry = S(props.ry);
      break;
    case 'rect': {
      const x0 = P(props.x ?? 0);
      const y0 = P(props.y ?? 0);
      next.x = x0;
      next.y = y0;
      if (props.width !== undefined) next.width = P(num(props.x ?? 0) + num(props.width)) - x0;
      if (props.height !== undefined) next.height = P(num(props.y ?? 0) + num(props.height)) - y0;
      if (props.rx !== undefined) next.rx = S(props.rx);
      if (props.ry !== undefined) next.ry = S(props.ry);
      break;
    }
    case 'polyline':
    case 'polygon': {
      const pts = String(props.points ?? '').trim().split(/[\s,]+/).map(Number);
      const out: string[] = [];
      for (let i = 0; i + 1 < pts.length; i += 2) out.push(`${P(pts[i])},${P(pts[i + 1])}`);
      next.points = out.join(' ');
      break;
    }
    case 'path':
      if (typeof props.d === 'string') next.d = transformPath(props.d, k, snap);
      break;
    default:
      break;
  }

  if (typeof props.transform === 'string') {
    // rotate(a cx cy) 的旋转中心也在 24 格坐标里，要一起换算
    next.transform = props.transform.replace(
      /rotate\(\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([-\d.]+)\s*\)/g,
      (_m, a: string, cx: string, cy: string) => `rotate(${a} ${S(cx)} ${S(cy)})`,
    );
  }
  if (props.strokeDasharray !== undefined) {
    next.strokeDasharray = String(props.strokeDasharray)
      .split(/[\s,]+/)
      .map((v) => Math.max(1, Math.round(num(v) * k)))
      .join(' ');
  }
  if (props.children !== undefined) {
    next.children = transformElement(props.children as React.ReactNode, k, stroke);
  }
  return React.cloneElement(el, next);
}

export const PixelGridIcon: React.FC<{
  size: number;
  className?: string;
  children: React.ReactNode;
}> = ({ size, className, children }) => {
  const dpr = useDevicePixelRatio();
  const dev = Math.max(1, Math.round(size * dpr));
  const k = dev / GRID;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${dev} ${dev}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {transformElement(children, k, 2)}
    </svg>
  );
};
