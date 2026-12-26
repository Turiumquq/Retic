import type { KLineData } from 'klinecharts';
import { APP_FONT_STACK } from '../../../shared/defaults.js';
import type {
  BarColorSpec,
  BgColorSpec,
  CompiledPlotResult,
  MarkerShape,
  PineBoxSpec,
  PineLabelSpec,
  PineLineSpec,
  PineLinefillSpec,
  PinePolylineSpec,
  PineTableSpec,
  PlotCandleSpec,
} from '../scriptEngine.js';

export interface AxisLike {
  convertToPixel: (value: number) => number;
}

export interface PaneRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface BoxRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export function resolveColorWithAlpha(color: string, extraAlpha = 1): string {
  const clean = color.trim();
  if (!clean) return 'transparent';
  const hex = clean.startsWith('#') ? clean.slice(1) : '';
  if (/^[0-9a-fA-F]{8}$/.test(hex)) {
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const a = (parseInt(hex.slice(6, 8), 16) / 255) * extraAlpha;
    return `rgba(${r}, ${g}, ${b}, ${Number(a.toFixed(4))})`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(hex)) {
    if (extraAlpha >= 0.999) return clean;
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${Number(extraAlpha.toFixed(4))})`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(hex)) {
    if (extraAlpha >= 0.999) return clean;
    const r = parseInt(hex[0] + hex[0], 16);
    const g = parseInt(hex[1] + hex[1], 16);
    const b = parseInt(hex[2] + hex[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${Number(extraAlpha.toFixed(4))})`;
  }
  return clean;
}

function sizeToFontPx(size: string | undefined): number {
  switch (size) {
    case 'tiny':
      return 9.5;
    case 'small':
      return 10.5;
    case 'large':
      return 14;
    case 'huge':
      return 17;
    default:
      return 11.5;
  }
}

function sizeToShapeRadius(size: string | undefined): number {
  switch (size) {
    case 'tiny':
      return 3;
    case 'small':
      return 4;
    case 'large':
      return 6.5;
    case 'huge':
      return 8.5;
    default:
      return 5;
  }
}

/** Smallest gap between recent bars: the chart's bar interval, ignoring session gaps. */
function barStepMs(dataList: KLineData[]): number {
  let step = Infinity;
  for (let i = dataList.length - 1; i > 0 && i >= dataList.length - 10; i--) {
    const d = dataList[i].timestamp - dataList[i - 1].timestamp;
    if (d > 0 && d < step) step = d;
  }
  return Number.isFinite(step) ? step : 0;
}

/**
 * Bar index for an `xloc.bar_time` coordinate. Times past the last bar (or before the first)
 * continue at the bar interval, so drawings placed in the future land to the right of the
 * last bar instead of on it.
 */
export function timeToBarIndex(t: number, dataList: KLineData[]): number {
  const len = dataList.length;
  if (len === 0) return 0;
  const firstTs = dataList[0].timestamp;
  const lastTs = dataList[len - 1].timestamp;
  if (t > lastTs || t < firstTs) {
    const step = barStepMs(dataList);
    if (step <= 0) return t > lastTs ? len - 1 : 0;
    return t > lastTs ? len - 1 + Math.round((t - lastTs) / step) : Math.round((t - firstTs) / step);
  }
  let lo = 0;
  let hi = len - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (dataList[mid].timestamp < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function resolveXToPixel(
  x: number,
  xloc: 'bar_index' | 'bar_time',
  dataList: KLineData[],
  xAxis: AxisLike,
  barSpace: number,
): number {
  const len = dataList.length;
  if (len === 0) return 0;

  const barIdx = xloc === 'bar_time' ? timeToBarIndex(x, dataList) : x;

  if (barIdx >= 0 && barIdx < len) {
    return xAxis.convertToPixel(barIdx);
  }
  if (barIdx >= len) {
    return xAxis.convertToPixel(len - 1) + (barIdx - (len - 1)) * barSpace;
  }
  return xAxis.convertToPixel(0) + barIdx * barSpace;
}

export function trimCompiledPlotResult(
  result: CompiledPlotResult,
  warmupOffset: number,
): CompiledPlotResult {
  if (warmupOffset <= 0) return result;
  const shiftLine = (ln: PineLineSpec): PineLineSpec =>
    ln.xloc === 'bar_index' ? { ...ln, x1: ln.x1 - warmupOffset, x2: ln.x2 - warmupOffset } : ln;
  return {
    ...result,
    plots: result.plots.map((p) => ({
      ...p,
      values: p.values.slice(warmupOffset),
      colors: p.colors ? p.colors.slice(warmupOffset) : undefined,
    })),
    candles: result.candles?.map((c) => ({
      ...c,
      open: c.open.slice(warmupOffset),
      high: c.high.slice(warmupOffset),
      low: c.low.slice(warmupOffset),
      close: c.close.slice(warmupOffset),
      colors: c.colors.slice(warmupOffset),
      wickColors: c.wickColors.slice(warmupOffset),
      borderColors: c.borderColors.slice(warmupOffset),
    })),
    areas: result.areas.map((a) => ({
      ...a,
      a: a.a.slice(warmupOffset),
      b: a.b.slice(warmupOffset),
      colors: a.colors ? a.colors.slice(warmupOffset) : undefined,
    })),
    markers: result.markers.map((m) => ({
      ...m,
      condition: m.condition.slice(warmupOffset),
      texts: m.texts ? m.texts.slice(warmupOffset) : undefined,
      colors: m.colors ? m.colors.slice(warmupOffset) : undefined,
      textColors: m.textColors ? m.textColors.slice(warmupOffset) : undefined,
      values: m.values ? m.values.slice(warmupOffset) : undefined,
    })),
    bgColors: result.bgColors?.map((bg) => ({
      colors: bg.colors.slice(warmupOffset),
    })),
    barColors: result.barColors?.map((bc) => ({
      colors: bc.colors.slice(warmupOffset),
    })),
    labels: result.labels?.map((lb) =>
      lb.xloc === 'bar_index' ? { ...lb, x: lb.x - warmupOffset } : lb,
    ),
    lines: result.lines?.map(shiftLine),
    boxes: result.boxes?.map((bx) =>
      bx.xloc === 'bar_index'
        ? { ...bx, left: bx.left - warmupOffset, right: bx.right - warmupOffset }
        : bx,
    ),
    linefills: result.linefills?.map((lf) => ({
      ...lf,
      line1: shiftLine(lf.line1),
      line2: shiftLine(lf.line2),
    })),
    polylines: result.polylines?.map((pl) => ({
      ...pl,
      points: pl.points.map((pt) =>
        pt.xloc === 'bar_index' ? { ...pt, x: pt.x - warmupOffset } : pt,
      ),
    })),
  };
}

export function drawBgColors(
  ctx: CanvasRenderingContext2D,
  bgColors: BgColorSpec[] | undefined,
  from: number,
  to: number,
  bounding: PaneRect,
  xAxis: AxisLike,
  barStep: number,
): void {
  if (!bgColors || bgColors.length === 0) return;
  const half = Math.max(0.5, barStep / 2);
  for (const bg of bgColors) {
    for (let i = from; i <= to; i++) {
      const c = bg.colors[i];
      if (!c) continue;
      const x = xAxis.convertToPixel(i);
      ctx.fillStyle = resolveColorWithAlpha(c);
      ctx.fillRect(x - half, bounding.top, barStep + 0.5, bounding.height);
    }
  }
}

export function drawPlotCandles(
  ctx: CanvasRenderingContext2D,
  candles: PlotCandleSpec[] | undefined,
  from: number,
  to: number,
  xAxis: AxisLike,
  yAxis: AxisLike,
  barWidth: number,
): void {
  if (!candles || candles.length === 0) return;
  const halfW = Math.max(1, barWidth / 2);
  for (const cs of candles) {
    const hasNonZero = cs.close.some((v) => v !== null && v !== 0);
    for (let i = from; i <= to; i++) {
      const o = cs.open[i];
      const h = cs.high[i];
      const l = cs.low[i];
      const c = cs.close[i];
      if (o === null || h === null || l === null || c === null) continue;
      if (hasNonZero && o === 0 && h === 0 && l === 0 && c === 0) continue;
      const x = xAxis.convertToPixel(i);
      const yO = yAxis.convertToPixel(o);
      const yH = yAxis.convertToPixel(h);
      const yL = yAxis.convertToPixel(l);
      const yC = yAxis.convertToPixel(c);
      const bodyColor = resolveColorWithAlpha(cs.colors[i] ?? (c >= o ? '#26a69a' : '#ef5350'));
      const wickColor = resolveColorWithAlpha(cs.wickColors[i] ?? bodyColor);
      const borderColor = resolveColorWithAlpha(cs.borderColors[i] ?? bodyColor);

      if (cs.kind === 'bar') {
        ctx.strokeStyle = bodyColor;
        ctx.lineWidth = Math.max(1, Math.min(2, barWidth * 0.25));
        ctx.beginPath();
        ctx.moveTo(x, yH);
        ctx.lineTo(x, yL);
        ctx.moveTo(x - halfW, yO);
        ctx.lineTo(x, yO);
        ctx.moveTo(x, yC);
        ctx.lineTo(x + halfW, yC);
        ctx.stroke();
      } else {
        // Wick
        ctx.strokeStyle = wickColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(x) + 0.5, yH);
        ctx.lineTo(Math.round(x) + 0.5, yL);
        ctx.stroke();

        // Body
        const top = Math.min(yO, yC);
        const height = Math.max(1, Math.abs(yC - yO));
        ctx.fillStyle = bodyColor;
        ctx.fillRect(x - halfW, top, barWidth, height);
        if (borderColor && borderColor !== bodyColor) {
          ctx.strokeStyle = borderColor;
          ctx.lineWidth = 1;
          ctx.strokeRect(x - halfW + 0.5, top + 0.5, Math.max(1, barWidth - 1), Math.max(1, height - 1));
        }
      }
    }
  }
}

export function drawBarColors(
  ctx: CanvasRenderingContext2D,
  barColors: BarColorSpec[] | undefined,
  dataList: KLineData[],
  from: number,
  to: number,
  xAxis: AxisLike,
  yAxis: AxisLike,
  barWidth: number,
): void {
  if (!barColors || barColors.length === 0) return;
  const halfW = Math.max(1, barWidth / 2);
  for (const bc of barColors) {
    for (let i = from; i <= to; i++) {
      const c = bc.colors[i];
      if (!c) continue;
      const bar = dataList[i];
      if (!bar) continue;
      const x = xAxis.convertToPixel(i);
      const yO = yAxis.convertToPixel(bar.open);
      const yH = yAxis.convertToPixel(bar.high);
      const yL = yAxis.convertToPixel(bar.low);
      const yC = yAxis.convertToPixel(bar.close);
      const resolved = resolveColorWithAlpha(c);
      ctx.strokeStyle = resolved;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, yH);
      ctx.lineTo(Math.round(x) + 0.5, yL);
      ctx.stroke();

      ctx.fillStyle = resolved;
      const top = Math.min(yO, yC);
      const h = Math.max(1, Math.abs(yC - yO));
      ctx.fillRect(x - halfW, top, barWidth, h);
    }
  }
}

export function drawPineBoxes(
  ctx: CanvasRenderingContext2D,
  boxes: PineBoxSpec[] | undefined,
  dataList: KLineData[],
  bounding: PaneRect,
  xAxis: AxisLike,
  yAxis: AxisLike,
  barSpace: number,
): void {
  if (!boxes || boxes.length === 0) return;
  for (const bx of boxes) {
    let x1 = resolveXToPixel(bx.left, bx.xloc, dataList, xAxis, barSpace);
    let x2 = resolveXToPixel(bx.right, bx.xloc, dataList, xAxis, barSpace);
    if (bx.extend === 'left' || bx.extend === 'both') x1 = bounding.left;
    if (bx.extend === 'right' || bx.extend === 'both') x2 = bounding.left + bounding.width;

    const y1 = yAxis.convertToPixel(bx.top);
    const y2 = yAxis.convertToPixel(bx.bottom);
    const left = Math.min(x1, x2);
    const top = Math.min(y1, y2);
    const width = Math.max(1, Math.abs(x2 - x1));
    const height = Math.max(1, Math.abs(y2 - y1));

    if (left + width < bounding.left || left > bounding.left + bounding.width) continue;

    ctx.save();
    if (bx.bgColor) {
      ctx.fillStyle = resolveColorWithAlpha(bx.bgColor);
      ctx.fillRect(left, top, width, height);
    }
    if (bx.borderWidth > 0 && bx.borderColor) {
      ctx.strokeStyle = resolveColorWithAlpha(bx.borderColor);
      ctx.lineWidth = bx.borderWidth;
      if (bx.borderStyle === 'dashed') ctx.setLineDash([5, 4]);
      else if (bx.borderStyle === 'dotted') ctx.setLineDash([2, 2]);
      ctx.strokeRect(left + 0.5, top + 0.5, width, height);
    }
    if (bx.text) {
      const fontSize = sizeToFontPx(bx.textSize);
      ctx.font = `500 ${fontSize}px ${APP_FONT_STACK.sans}`;
      ctx.fillStyle = resolveColorWithAlpha(bx.textColor);
      ctx.textAlign = bx.textHAlign;
      ctx.textBaseline =
        bx.textVAlign === 'top' ? 'top' : bx.textVAlign === 'bottom' ? 'bottom' : 'middle';
      const tx =
        bx.textHAlign === 'left'
          ? left + 5
          : bx.textHAlign === 'right'
            ? left + width - 5
            : left + width / 2;
      const ty =
        bx.textVAlign === 'top'
          ? top + 4
          : bx.textVAlign === 'bottom'
            ? top + height - 4
            : top + height / 2;
      ctx.fillText(bx.text, tx, ty);
    }
    ctx.restore();
  }
}

export function drawPineLines(
  ctx: CanvasRenderingContext2D,
  lines: PineLineSpec[] | undefined,
  dataList: KLineData[],
  bounding: PaneRect,
  xAxis: AxisLike,
  yAxis: AxisLike,
  barSpace: number,
): void {
  if (!lines || lines.length === 0) return;
  for (const ln of lines) {
    const { x1, y1, x2, y2 } = linePixels(ln, dataList, bounding, xAxis, yAxis, barSpace);
    ctx.save();
    ctx.strokeStyle = resolveColorWithAlpha(ln.color);
    ctx.lineWidth = ln.width;
    if (ln.style === 'dashed') ctx.setLineDash([5, 4]);
    else if (ln.style === 'dotted') ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  }
}

/** Pixel endpoints of a line.new(), with extend applied up to the pane edges. */
function linePixels(
  ln: PineLineSpec,
  dataList: KLineData[],
  bounding: PaneRect,
  xAxis: AxisLike,
  yAxis: AxisLike,
  barSpace: number,
): { x1: number; y1: number; x2: number; y2: number } {
  let x1 = resolveXToPixel(ln.x1, ln.xloc, dataList, xAxis, barSpace);
  let y1 = yAxis.convertToPixel(ln.y1);
  let x2 = resolveXToPixel(ln.x2, ln.xloc, dataList, xAxis, barSpace);
  let y2 = yAxis.convertToPixel(ln.y2);

  const dx = x2 - x1;
  const dy = y2 - y1;
  if (Math.abs(dx) > 1e-6) {
    const slope = dy / dx;
    const leftEdge = bounding.left;
    const rightEdge = bounding.left + bounding.width;
    if (ln.extend === 'right' || ln.extend === 'both') {
      if (dx > 0) {
        y2 = y1 + slope * (rightEdge - x1);
        x2 = rightEdge;
      } else {
        y2 = y1 + slope * (leftEdge - x1);
        x2 = leftEdge;
      }
    }
    if (ln.extend === 'left' || ln.extend === 'both') {
      if (dx > 0) {
        y1 = y2 + slope * (leftEdge - x2);
        x1 = leftEdge;
      } else {
        y1 = y2 + slope * (rightEdge - x2);
        x1 = rightEdge;
      }
    }
  }
  return { x1, y1, x2, y2 };
}

export function drawPineLinefills(
  ctx: CanvasRenderingContext2D,
  linefills: PineLinefillSpec[] | undefined,
  dataList: KLineData[],
  bounding: PaneRect,
  xAxis: AxisLike,
  yAxis: AxisLike,
  barSpace: number,
): void {
  if (!linefills || linefills.length === 0) return;
  for (const lf of linefills) {
    const a = linePixels(lf.line1, dataList, bounding, xAxis, yAxis, barSpace);
    const b = linePixels(lf.line2, dataList, bounding, xAxis, yAxis, barSpace);
    ctx.save();
    ctx.fillStyle = resolveColorWithAlpha(lf.color);
    ctx.beginPath();
    ctx.moveTo(a.x1, a.y1);
    ctx.lineTo(a.x2, a.y2);
    ctx.lineTo(b.x2, b.y2);
    ctx.lineTo(b.x1, b.y1);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

export function drawPinePolylines(
  ctx: CanvasRenderingContext2D,
  polylines: PinePolylineSpec[] | undefined,
  dataList: KLineData[],
  xAxis: AxisLike,
  yAxis: AxisLike,
  barSpace: number,
): void {
  if (!polylines || polylines.length === 0) return;
  for (const pl of polylines) {
    const pts = pl.points.map((pt) => ({
      x: resolveXToPixel(pt.x, pt.xloc, dataList, xAxis, barSpace),
      y: yAxis.convertToPixel(pt.y),
    }));
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    if (pl.curved && pts.length > 2) {
      // Quadratic curve through segment midpoints, using each point as the control point.
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) / 2;
        const my = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x, last.y);
    } else {
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    }
    if (pl.closed) ctx.closePath();
    if (pl.fillColor) {
      ctx.fillStyle = resolveColorWithAlpha(pl.fillColor);
      ctx.fill();
    }
    if (pl.lineColor && pl.lineWidth > 0) {
      ctx.strokeStyle = resolveColorWithAlpha(pl.lineColor);
      ctx.lineWidth = pl.lineWidth;
      if (pl.lineStyle === 'dashed') ctx.setLineDash([5, 4]);
      else if (pl.lineStyle === 'dotted') ctx.setLineDash([2, 2]);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export function drawPineLabels(
  ctx: CanvasRenderingContext2D,
  labels: PineLabelSpec[] | undefined,
  dataList: KLineData[],
  bounding: PaneRect,
  xAxis: AxisLike,
  yAxis: AxisLike,
  barSpace: number,
  isOverlay: boolean,
  isLineSeries: boolean,
  extremeBoxes: BoxRect[],
): void {
  if (!labels || labels.length === 0 || dataList.length === 0) return;

  const MARKER_GAP_PX = 4;
  // Separate dense style_none labels for overlap suppression (like Bar Count)
  let lastNoneRight = -Infinity;

  for (const lb of labels) {
    const x = resolveXToPixel(lb.x, lb.xloc, dataList, xAxis, barSpace);
    if (x < bounding.left - 120 || x > bounding.left + bounding.width + 120) continue;

    const barIdx = lb.xloc === 'bar_time' ? timeToBarIndex(lb.x, dataList) : lb.x;

    const clampedIdx = Math.max(0, Math.min(dataList.length - 1, Math.round(barIdx)));
    const bar = dataList[clampedIdx];
    let anchorY: number;
    if (lb.yloc === 'abovebar' && bar && isOverlay) {
      anchorY = yAxis.convertToPixel(isLineSeries ? bar.close : bar.high) - 6;
    } else if (lb.yloc === 'belowbar' && bar && isOverlay) {
      anchorY = yAxis.convertToPixel(isLineSeries ? bar.close : bar.low) + 6;
    } else {
      anchorY = yAxis.convertToPixel(lb.y);
    }

    const fontSize = sizeToFontPx(lb.size);
    const style = lb.style.toLowerCase();
    const isStyleNone = style === 'style_none' || style === 'none';

    ctx.save();
    ctx.font = `600 ${fontSize}px ${APP_FONT_STACK.num}`;
    const lines = lb.text.split('\n');
    let maxW = 0;
    for (const line of lines) {
      const w = ctx.measureText(line).width;
      if (w > maxW) maxW = w;
    }
    const lineH = fontSize * 1.3;
    const totalH = lines.length * lineH;

    if (isStyleNone) {
      const halfW = maxW / 2;
      if (lb.text) {
        if (x - halfW < lastNoneRight + MARKER_GAP_PX) {
          ctx.restore();
          continue;
        }
        // Keep inside pane edges
        if (x - halfW < bounding.left || x + halfW > bounding.left + bounding.width) {
          ctx.restore();
          continue;
        }
        const textTop = lb.yloc === 'abovebar' ? anchorY - totalH : anchorY;
        const textBottom = textTop + totalH;
        if (
          extremeBoxes.some(
            (b) =>
              x + halfW > b.left &&
              x - halfW < b.right &&
              textBottom > b.top &&
              textTop < b.bottom,
          )
        ) {
          ctx.restore();
          continue;
        }
        lastNoneRight = x + halfW;
      }

      ctx.fillStyle = resolveColorWithAlpha(lb.textColor);
      ctx.textAlign = lb.textAlign;
      ctx.textBaseline =
        lb.yloc === 'abovebar' ? 'bottom' : lb.yloc === 'belowbar' ? 'top' : 'middle';
      for (let li = 0; li < lines.length; li++) {
        const yOff =
          lb.yloc === 'abovebar'
            ? anchorY - (lines.length - 1 - li) * lineH
            : lb.yloc === 'belowbar'
              ? anchorY + li * lineH
              : anchorY + (li - (lines.length - 1) / 2) * lineH;
        ctx.fillText(lines[li], x, yOff);
      }
      ctx.restore();
      continue;
    }

    // Bubble / directional label styles
    const padX = 6;
    const padY = 3;
    const boxW = Math.max(14, maxW + padX * 2);
    const boxH = Math.max(16, totalH + padY * 2);
    const pointer = 5;

    let bx = x - boxW / 2;
    let by = anchorY - boxH / 2;
    if (style.includes('label_up') || lb.yloc === 'belowbar') {
      by = anchorY + pointer;
    } else if (style.includes('label_down') || lb.yloc === 'abovebar') {
      by = anchorY - boxH - pointer;
    } else if (style.includes('label_left')) {
      bx = x + pointer;
      by = anchorY - boxH / 2;
    } else if (style.includes('label_right')) {
      bx = x - boxW - pointer;
      by = anchorY - boxH / 2;
    }

    if (lb.color) {
      const bgResolved = resolveColorWithAlpha(lb.color);
      // Skip invisible background (e.g. color.new(color.black, 100) -> alpha 0)
      if (!bgResolved.endsWith(', 0)') && bgResolved !== 'transparent') {
        ctx.fillStyle = bgResolved;
        drawRoundedRect(ctx, bx, by, boxW, boxH, 3);
        ctx.fill();
      }
    }

    if (lb.text) {
      ctx.fillStyle = resolveColorWithAlpha(lb.textColor);
      ctx.textAlign = lb.textAlign;
      ctx.textBaseline = 'middle';
      const tx =
        lb.textAlign === 'left'
          ? bx + padX
          : lb.textAlign === 'right'
            ? bx + boxW - padX
            : bx + boxW / 2;
      for (let li = 0; li < lines.length; li++) {
        const ty = by + padY + lineH * (li + 0.5);
        ctx.fillText(lines[li], tx, ty);
      }
    }
    ctx.restore();
  }
}

/** Table text runs a step larger than chart labels: it is read, not glanced at. */
function tableFont(size: string): { px: number; css: string } {
  const heading = size === 'large' || size === 'huge';
  const px = heading ? sizeToFontPx(size) : size === 'tiny' ? 11 : size === 'small' ? 11.5 : 12.5;
  return { px, css: `${heading ? 600 : 400} ${px}px ${APP_FONT_STACK.num}` };
}

const TABLE_RADIUS = 6;

export function drawPineTables(
  ctx: CanvasRenderingContext2D,
  tables: PineTableSpec[] | undefined,
  bounding: PaneRect,
): void {
  if (!tables || tables.length === 0) return;

  for (const tbl of tables) {
    // Filter to non-empty rows & columns
    const activeRows: number[] = [];
    const activeCols = new Set<number>();
    let hasCellFill = false;
    for (let r = 0; r < tbl.cells.length; r++) {
      const row = tbl.cells[r];
      if (!row) continue;
      let rowHas = false;
      for (let c = 0; c < row.length; c++) {
        const cell = row[c];
        if (cell && (cell.text !== '' || cell.bgColor !== '')) {
          rowHas = true;
          activeCols.add(c);
          if (cell.bgColor !== '') hasCellFill = true;
        }
      }
      if (rowHas) activeRows.push(r);
    }
    if (activeRows.length === 0 || activeCols.size === 0) continue;

    const sortedCols = Array.from(activeCols).sort((a, b) => a - b);
    const padX = 8;
    const padY = 4;
    // Plain text tables get some air inside the frame; filled or ruled cells reach the edge
    const inset = hasCellFill || tbl.borderWidth > 0 ? 0 : 4;

    // How many shown columns / rows the cell at (r, c) covers
    const spanOf = (r: number, c: number): { cols: number; rows: number } => {
      const m = tbl.merges?.find((x) => x.startCol === c && x.startRow === r);
      if (!m) return { cols: 1, rows: 1 };
      return {
        cols: Math.max(1, sortedCols.filter((x) => x >= c && x <= m.endCol).length),
        rows: Math.max(1, activeRows.filter((x) => x >= r && x <= m.endRow).length),
      };
    };
    const sum = (arr: number[], from: number, count: number) =>
      arr.slice(from, from + count).reduce((a, b) => a + b, 0);

    // Measure each column width and each row height; a merged cell widens its last column or
    // row only by what the others leave over, so it goes after the single cells
    const colWidths = new Array<number>(sortedCols.length).fill(28);
    const rowHeights = new Array<number>(activeRows.length).fill(20);

    ctx.save();
    for (const merged of tbl.merges ? [false, true] : [false]) {
      for (let ri = 0; ri < activeRows.length; ri++) {
        const r = activeRows[ri];
        for (let ci = 0; ci < sortedCols.length; ci++) {
          const cell = tbl.cells[r]?.[sortedCols[ci]];
          if (!cell) continue;
          const span = spanOf(r, sortedCols[ci]);
          if (span.cols * span.rows > 1 !== merged) continue;
          const font = tableFont(cell.textSize);
          ctx.font = font.css;
          const lines = cell.text.split('\n');
          let w = 0;
          for (const l of lines) w = Math.max(w, ctx.measureText(l).width);
          const lastCol = ci + span.cols - 1;
          const lastRow = ri + span.rows - 1;
          colWidths[lastCol] = Math.max(
            colWidths[lastCol],
            Math.ceil(w + padX * 2) - sum(colWidths, ci, span.cols - 1),
          );
          rowHeights[lastRow] = Math.max(
            rowHeights[lastRow],
            Math.ceil(lines.length * font.px * 1.3 + padY * 2) - sum(rowHeights, ri, span.rows - 1),
          );
        }
      }
    }

    const totalW = sum(colWidths, 0, colWidths.length) + inset * 2;
    const totalH = sum(rowHeights, 0, rowHeights.length) + inset * 2;
    const margin = 10;

    let originX = bounding.left + bounding.width - totalW - margin;
    let originY = bounding.top + margin;
    const pos = tbl.position.toLowerCase();
    if (pos.includes('left')) originX = bounding.left + margin;
    else if (pos.includes('center') && !pos.includes('middle_left') && !pos.includes('middle_right')) {
      originX = bounding.left + (bounding.width - totalW) / 2;
    }
    if (pos.includes('bottom')) originY = bounding.top + bounding.height - totalH - margin;
    else if (pos.includes('middle')) originY = bounding.top + (bounding.height - totalH) / 2;

    // Clamp into pane, on whole pixels so the frame stays crisp
    originX = Math.round(Math.max(bounding.left + 4, Math.min(originX, bounding.left + bounding.width - totalW - 4)));
    originY = Math.round(Math.max(bounding.top + 4, Math.min(originY, bounding.top + bounding.height - totalH - 4)));

    // Table background; cell fills are cut to the same rounded shape
    ctx.save();
    drawRoundedRect(ctx, originX, originY, totalW, totalH, TABLE_RADIUS);
    ctx.fillStyle = resolveColorWithAlpha(tbl.bgColor);
    ctx.fill();
    ctx.clip();

    // Cells
    let curY = originY + inset;
    for (let ri = 0; ri < activeRows.length; ri++) {
      const r = activeRows[ri];
      let curX = originX + inset;
      for (let ci = 0; ci < sortedCols.length; ci++) {
        const cell = tbl.cells[r]?.[sortedCols[ci]];
        if (cell) {
          const span = spanOf(r, sortedCols[ci]);
          const cw = sum(colWidths, ci, span.cols);
          const rh = sum(rowHeights, ri, span.rows);
          if (cell.bgColor) {
            ctx.fillStyle = resolveColorWithAlpha(cell.bgColor);
            ctx.fillRect(curX, curY, cw, rh);
          }
          if (tbl.borderWidth > 0 && tbl.borderColor) {
            ctx.strokeStyle = resolveColorWithAlpha(tbl.borderColor);
            ctx.lineWidth = tbl.borderWidth;
            ctx.strokeRect(curX + 0.5, curY + 0.5, cw, rh);
          }
          if (cell.text) {
            const font = tableFont(cell.textSize);
            ctx.font = font.css;
            ctx.fillStyle = resolveColorWithAlpha(cell.textColor);
            ctx.textAlign = cell.textHAlign;
            ctx.textBaseline = 'middle';
            const tx =
              cell.textHAlign === 'left'
                ? curX + padX
                : cell.textHAlign === 'right'
                  ? curX + cw - padX
                  : curX + cw / 2;
            const lines = cell.text.split('\n');
            const lh = font.px * 1.3;
            for (let li = 0; li < lines.length; li++) {
              const ty = curY + rh / 2 + (li - (lines.length - 1) / 2) * lh;
              ctx.fillText(lines[li], tx, ty);
            }
          }
        }
        curX += colWidths[ci];
      }
      curY += rowHeights[ri];
    }
    ctx.restore();

    // Outer frame
    if (tbl.frameWidth > 0 && tbl.frameColor) {
      ctx.strokeStyle = resolveColorWithAlpha(tbl.frameColor);
      ctx.lineWidth = tbl.frameWidth;
      drawRoundedRect(ctx, originX + 0.5, originY + 0.5, totalW - 1, totalH - 1, TABLE_RADIUS);
      ctx.stroke();
    }

    ctx.restore();
  }
}

export function drawRichMarkerShape(
  ctx: CanvasRenderingContext2D,
  shape: MarkerShape,
  x: number,
  y: number,
  color: string,
  textColor: string,
  text: string,
  position: 'aboveBar' | 'belowBar',
  fontSize = 11,
  size?: string,
): void {
  const resolved = resolveColorWithAlpha(color);
  ctx.fillStyle = resolved;
  ctx.strokeStyle = resolved;
  ctx.lineWidth = 1.5;

  const r = sizeToShapeRadius(size);
  switch (shape) {
    case 'none':
      break;
    case 'circle': {
      ctx.beginPath();
      ctx.arc(x, y, Math.max(2.5, r * 0.85), 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'square': {
      ctx.fillRect(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6);
      break;
    }
    case 'diamond': {
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r, y);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'cross': {
      ctx.beginPath();
      ctx.moveTo(x - r, y);
      ctx.lineTo(x + r, y);
      ctx.moveTo(x, y - r);
      ctx.lineTo(x, y + r);
      ctx.stroke();
      break;
    }
    case 'xcross': {
      const d = r * 0.75;
      ctx.beginPath();
      ctx.moveTo(x - d, y - d);
      ctx.lineTo(x + d, y + d);
      ctx.moveTo(x + d, y - d);
      ctx.lineTo(x - d, y + d);
      ctx.stroke();
      break;
    }
    case 'flag': {
      ctx.beginPath();
      ctx.moveTo(x - r * 0.5, y + r);
      ctx.lineTo(x - r * 0.5, y - r);
      ctx.lineTo(x + r, y - r * 0.4);
      ctx.lineTo(x - r * 0.5, y + r * 0.2);
      ctx.stroke();
      ctx.fill();
      break;
    }
    case 'triangleUp':
    case 'arrowUp':
    case 'labelUp': {
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x - r, y + r);
      ctx.lineTo(x + r, y + r);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'triangleDown':
    case 'arrowDown':
    case 'labelDown': {
      ctx.beginPath();
      ctx.moveTo(x, y + r);
      ctx.lineTo(x - r, y - r);
      ctx.lineTo(x + r, y - r);
      ctx.closePath();
      ctx.fill();
      break;
    }
  }

  if (text) {
    ctx.font = `600 ${fontSize}px ${APP_FONT_STACK.num}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = position === 'aboveBar' ? 'bottom' : 'top';
    const textY =
      shape === 'none' ? y : position === 'aboveBar' ? y - r - 2 : y + r + 2;
    ctx.fillStyle = resolveColorWithAlpha(textColor || color);
    ctx.fillText(text, x, textY);
  }
}
