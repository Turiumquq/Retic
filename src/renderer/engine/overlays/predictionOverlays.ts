import { utils, type OverlayFigure } from 'klinecharts';
import { registerOverlay } from './registerDrawingOverlay.js';
import { formatVolumeCompact } from '../../utils/chartFormat.js';
import { fillAlpha, normalizeDrawingConfig } from '../drawingConfig.js';
import {
  computeAnchoredVwap,
  computeArrowHeadPoints,
  computePositionMetrics,
  computePositionSize,
  computeTrendAngleDeg,
  computeVolumeProfile,
  constrainPositionPoints,
  formatCompactDuration,
  formatPositionQty,
  generateGhostCandles,
  hexToRgba,
  resolvePointDataIndex,
  type Point2D,
} from './overlayMath.js';
import { handlesActive, hoveredFigureKey, overlaySelected } from './overlayInteraction.js';

/**
 * Placed with one click; the adapter then fills in the target, stop and right
 * edge from the viewport (see computeDefaultPositionPoints), giving 4 points:
 * [entry, target, stop, right edge]. Drawings saved before that have 3 points
 * [entry, target + right edge, stop] and still render the old way.
 */
const POSITION_HANDLE_KEY = 'position_handle_';

type PositionPoint = { timestamp?: number; dataIndex?: number; value?: number };

/** klinecharts keeps the points from before a drag here; not part of its typings. */
function pointsBeforeDrag(overlay: unknown): PositionPoint[] | null {
  const prev = (overlay as { _prevPressedPoints?: PositionPoint[] })._prevPressedPoints;
  return Array.isArray(prev) ? prev : null;
}

function registerPositionOverlay(name: 'longPosition' | 'shortPosition'): void {
  const isLong = name === 'longPosition';
  registerOverlay({
    name,
    totalStep: 2,
    // Handles on two corners and the entry line's ends (drawn below), which
    // aren't where the points are, so the default ones are off.
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: true,
    // Own price-axis labels instead: entry, target and stop in their colors.
    needDefaultYAxisFigure: false,
    performEventPressedMove: ({ points, performPointIndex }) => {
      constrainPositionPoints(points, performPointIndex);
    },
    createYAxisFigures: ({ chart, overlay, bounding, yAxis }) => {
      if (!yAxis || overlay.points.length < 3) return [];
      const drawing = (overlay as { isDrawing?: () => boolean }).isDrawing?.() ?? false;
      if (drawing || !handlesActive(chart, overlay.id)) return [];
      const entryVal = overlay.points[0]?.value;
      const targetVal = overlay.points[1]?.value;
      const stopVal = overlay.points[2]?.value;
      if (![entryVal, targetVal, stopVal].every((v) => typeof v === 'number' && Number.isFinite(v))) {
        return [];
      }
      const precision = chart.getSymbol()?.pricePrecision ?? 2;
      const fmt = (v: number) =>
        chart.getDecimalFold().format(chart.getThousandsSeparator().format(v.toFixed(precision)));
      const isFromZero = yAxis.isFromZero();
      const x = isFromZero ? 0 : bounding.width;
      const align = isFromZero ? ('left' as const) : ('right' as const);
      const targetY = yAxis.convertToPixel(targetVal as number);
      const stopY = yAxis.convertToPixel(stopVal as number);
      const entryY = yAxis.convertToPixel(entryVal as number);
      const band = chart.getStyles()?.overlay?.rect?.color || 'rgba(41, 98, 255, 0.13)';
      const label = (v: number, y: number, bg: string): OverlayFigure => ({
        type: 'text',
        ignoreEvent: true,
        attrs: { x, y, text: fmt(v), align, baseline: 'middle' },
        styles: {
          style: 'fill',
          color: '#ffffff',
          backgroundColor: bg,
          borderRadius: 2,
          size: 12,
          paddingLeft: 4,
          paddingRight: 4,
          paddingTop: 3,
          paddingBottom: 3,
        },
      });
      return [
        {
          type: 'rect',
          ignoreEvent: true,
          attrs: {
            x: 0,
            y: Math.min(targetY, stopY),
            width: bounding.width,
            height: Math.abs(stopY - targetY),
          },
          styles: { style: 'fill', color: band },
        },
        label(targetVal as number, targetY, '#12b886'),
        label(stopVal as number, stopY, '#f23645'),
        label(entryVal as number, entryY, '#787b86'),
      ];
    },
    // Handles are ordinary figures, so klinecharts moves the whole box by the
    // drag. Keep only what the dragged handle owns: the top-left corner sets the
    // left edge and the upper level, the bottom-right one the right edge and the
    // lower level. Levels can't cross the entry.
    onPressedMoving: ({ overlay, figure }) => {
      const key = figure?.key ?? '';
      if (!key.startsWith(POSITION_HANDLE_KEY)) return;
      const prev = pointsBeforeDrag(overlay);
      const moved = overlay.points as PositionPoint[];
      if (!prev || prev.length !== moved.length) return;
      const next = prev.map((p) => ({ ...p }));
      const which = key.slice(POSITION_HANDLE_KEY.length);
      const setTime = (i: number) => {
        next[i].timestamp = moved[i].timestamp;
        next[i].dataIndex = moved[i].dataIndex;
      };
      if (which === 'tl' || which === 'br') {
        const entry = prev[0].value ?? 0;
        const upper = (prev[1].value ?? 0) >= (prev[2].value ?? 0) ? 1 : 2;
        const level = which === 'tl' ? upper : 3 - upper;
        const v = moved[level].value ?? entry;
        next[level].value = which === 'tl' ? Math.max(entry, v) : Math.min(entry, v);
        if (which === 'tl') {
          setTime(0);
        } else {
          setTime(3);
          constrainPositionPoints(next, 3);
        }
      } else if (which === 'el' || which === 'er') {
        // Entry-line ends: the entry price (kept between stop and target) and
        // that side's edge.
        const lo = Math.min(prev[1].value ?? 0, prev[2].value ?? 0);
        const hi = Math.max(prev[1].value ?? 0, prev[2].value ?? 0);
        const v = Math.max(lo, Math.min(hi, moved[0].value ?? prev[0].value ?? 0));
        next[0].value = v;
        next[3].value = v;
        if (which === 'el') {
          setTime(0);
        } else {
          setTime(3);
          constrainPositionPoints(next, 3);
        }
      } else {
        // Older 3-point drawings: each handle moves its own point.
        const i = Number(which);
        if (!next[i]) return;
        next[i] = { ...moved[i] };
      }
      (overlay as { points: PositionPoint[] }).points = next;
    },
    createPointFigures: ({ chart, coordinates, overlay, xAxis, yAxis }) => {
      if (coordinates.length < 2) return [];
      const boxed = coordinates.length >= 4;
      const [c0, c1] = coordinates;
      const c2 = coordinates[2] ?? {
        x: c1.x,
        y: c0.y - (c1.y - c0.y) * 0.5,
      };

      const entryVal = overlay.points[0]?.value ?? 0;
      const targetVal = overlay.points[1]?.value ?? entryVal;
      const stopVal =
        overlay.points[2]?.value ?? entryVal - (targetVal - entryVal) * 0.5;

      const defaultColor = isLong ? '#12b886' : '#f23645';
      const cfg = normalizeDrawingConfig(name, overlay.extendData, defaultColor);
      const fillOpacity = fillAlpha(cfg) ?? 0.18;
      const precision = chart.getSymbol()?.pricePrecision ?? 2;

      const leftX = boxed ? c0.x : Math.min(c0.x, c1.x, c2.x);
      const rightX = boxed
        ? Math.max(leftX + 8, coordinates[3].x)
        : Math.max(leftX + 90, Math.max(c0.x, c1.x, c2.x));
      const width = Math.max(1, rightX - leftX);

      const entryY = c0.y;
      const targetY = yAxis ? yAxis.convertToPixel(targetVal) : c1.y;
      const stopY = yAxis ? yAxis.convertToPixel(stopVal) : c2.y;

      const profitColor = '#12b886';
      const lossColor = '#f23645';
      const metrics = computePositionMetrics(
        isLong ? 'long' : 'short',
        entryVal,
        targetVal,
        stopVal,
      );

      const figures: OverlayFigure[] = [];

      // Profit zone
      const profitTop = Math.min(entryY, targetY);
      const profitH = Math.max(1, Math.abs(targetY - entryY));
      figures.push({
        type: 'rect',
        attrs: { x: leftX, y: profitTop, width, height: profitH },
        styles: {
          style: 'stroke_fill',
          color: hexToRgba(profitColor, fillOpacity),
          borderColor: hexToRgba(profitColor, 0.75),
          borderSize: 1,
        },
      });

      // Stop-loss zone
      const lossTop = Math.min(entryY, stopY);
      const lossH = Math.max(1, Math.abs(stopY - entryY));
      figures.push({
        type: 'rect',
        attrs: { x: leftX, y: lossTop, width, height: lossH },
        styles: {
          style: 'stroke_fill',
          color: hexToRgba(lossColor, fillOpacity),
          borderColor: hexToRgba(lossColor, 0.75),
          borderSize: 1,
        },
      });

      // Entry line
      figures.push({
        type: 'line',
        attrs: {
          coordinates: [
            { x: leftX, y: entryY },
            { x: rightX, y: entryY },
          ],
        },
        styles: { style: 'solid', color: cfg.color || '#d4d4d8', size: cfg.lineWidth ?? 1.5 },
      });

      const drawing = (overlay as { isDrawing?: () => boolean }).isDrawing?.() ?? false;
      // Prices, P&L and the middle card only while the drawing is selected:
      // a click shows them, a click elsewhere hides them.
      const showInfo = !drawing && overlaySelected(chart, overlay.id);
      const midX = leftX + width / 2;
      const size = computePositionSize({
        account: cfg.posAccount ?? 0,
        risk: cfg.posRisk ?? 0,
        riskUnit: cfg.posRiskUnit ?? 'percent',
        leverage: cfg.posLeverage ?? 1,
        entry: entryVal,
        target: targetVal,
        stop: stopVal,
      });
      const money = (v: number) =>
        v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const targetText = `止盈 ${targetVal.toFixed(precision)} (${metrics.profitPct >= 0 ? '+' : ''}${metrics.profitPct.toFixed(2)}%) · ${metrics.profitDiff >= 0 ? '+' : '-'}${money(size.profitAmount)}`;
      const stopText = `止损 ${stopVal.toFixed(precision)} (${metrics.riskPct >= 0 ? '-' : '+'}${Math.abs(metrics.riskPct).toFixed(2)}%) · ${metrics.riskDiff >= 0 ? '-' : '+'}${money(size.lossAmount)}`;
      const infoLines = [
        `${isLong ? '多头' : '空头'} · 数量 ${formatPositionQty(size.qty)}`,
        `盈亏比 ${metrics.rr.toFixed(2)}${cfg.text ? ` · ${cfg.text}` : ''}`,
      ];

      // Text is sized to the box: the middle card takes about three quarters
      // of the box's width, so zooming the bars in or out scales it with the
      // box (11 to 14px).
      const family = chart.getStyles()?.overlay?.text?.family || 'sans-serif';
      const MIN_FONT = 11;
      const MAX_FONT = 14;
      const textW12 = Math.max(...infoLines.map((t) => utils.calcTextWidth(t, 12, '500', family)));
      // Card width at font size s: text (scales with s) plus 0.55s padding each side.
      const fitFont = (width * 0.75) / (textW12 / 12 + 1.1);
      const fontSize = Math.round(Math.max(MIN_FONT, Math.min(MAX_FONT, fitFont)) * 2) / 2;
      const labelStyles = (bg: string) => ({
        style: 'fill' as const,
        color: '#ffffff',
        backgroundColor: hexToRgba(bg, 0.9),
        borderRadius: 4,
        size: fontSize,
        paddingLeft: Math.round(fontSize * 0.5),
        paddingRight: Math.round(fontSize * 0.5),
        paddingTop: Math.round(fontSize * 0.2),
        paddingBottom: Math.round(fontSize * 0.2),
      });

      if (showInfo) figures.push(
        {
          type: 'text',
          ignoreEvent: true,
          attrs: {
            x: midX,
            y: targetY <= entryY ? targetY - 4 : targetY + 4,
            text: targetText,
            align: 'center',
            baseline: targetY <= entryY ? 'bottom' : 'top',
          },
          styles: labelStyles(profitColor),
        },
        {
          type: 'text',
          ignoreEvent: true,
          attrs: {
            x: midX,
            y: stopY >= entryY ? stopY + 4 : stopY - 4,
            text: stopText,
            align: 'center',
            baseline: stopY >= entryY ? 'top' : 'bottom',
          },
          styles: labelStyles(lossColor),
        },
      );

      // Two-line card centred on the entry line in the middle of the box. A
      // box too small for it still gets it: it only shows while selected.
      const lineHeight = Math.round(fontSize * 1.35);
      const padX = Math.round(fontSize * 0.55);
      const padY = Math.round(fontSize * 0.3);
      const cardW = Math.ceil((textW12 * fontSize) / 12) + padX * 2;
      const cardH = infoLines.length * lineHeight + padY * 2;
      if (showInfo) {
        const cardX = midX - cardW / 2;
        const cardY = entryY - cardH / 2;
        figures.push({
          type: 'rect',
          ignoreEvent: true,
          attrs: { x: cardX, y: cardY, width: cardW, height: cardH },
          // The side's own color: green for long, red for short.
          styles: { style: 'fill', color: hexToRgba(isLong ? profitColor : lossColor, 0.9), borderRadius: 4 },
        });
        infoLines.forEach((text, i) => {
          figures.push({
            type: 'text',
            ignoreEvent: true,
            attrs: {
              x: midX,
              y: cardY + padY + i * lineHeight + lineHeight / 2,
              text,
              align: 'center',
              baseline: 'middle',
            },
            styles: {
              style: 'fill',
              color: '#ffffff',
              backgroundColor: 'transparent',
              size: fontSize,
              weight: '500',
              family,
              paddingLeft: 0,
              paddingRight: 0,
              paddingTop: 0,
              paddingBottom: 0,
            },
          });
        });
      }

      if (!drawing && handlesActive(chart, overlay.id)) {
        const point = chart.getStyles().overlay.point;
        const topY = Math.min(targetY, stopY);
        const bottomY = Math.max(targetY, stopY);
        // Boxes: top-left and bottom-right corners plus both ends of the entry line.
        // Older 3-point drawings: every point.
        const handles: Array<{ id: string; x: number; y: number }> = boxed
          ? [
              { id: 'tl', x: leftX, y: topY },
              { id: 'br', x: rightX, y: bottomY },
              { id: 'el', x: leftX, y: entryY },
              { id: 'er', x: rightX, y: entryY },
            ]
          : coordinates.map((c, i) => ({ id: String(i), x: c.x, y: c.y }));
        // Same look as klinecharts' own handles: the one under the pointer
        // fills and gains a soft halo.
        const hovered = hoveredFigureKey(chart, overlay.id);
        for (const h of handles) {
          const key = `${POSITION_HANDLE_KEY}${h.id}`;
          const active = hovered === key;
          const r = active ? point.activeRadius : point.radius;
          const ring = active ? point.activeBorderSize : point.borderSize;
          figures.push(
            {
              key,
              type: 'circle',
              attrs: { x: h.x, y: h.y, r: r + ring },
              styles: { style: 'fill', color: active ? point.activeBorderColor : point.borderColor },
            },
            {
              type: 'circle',
              ignoreEvent: true,
              attrs: { x: h.x, y: h.y, r },
              styles: { style: 'fill', color: active ? point.activeColor : point.color },
            },
          );
        }
      }

      return figures;
    },
  });
}

export function registerPredictionOverlays(): void {
  // 1 & 2. Long / Short Position
  registerPositionOverlay('longPosition');
  registerPositionOverlay('shortPosition');

  // 3. Position Forecast (2-click)
  registerOverlay({
    name: 'forecast',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay, xAxis }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const v0 = overlay.points[0]?.value ?? 0;
      const v1 = overlay.points[1]?.value ?? v0;
      const diff = v1 - v0;
      const pct = Math.abs(v0) > 1e-12 ? (diff / v0) * 100 : 0;
      const isUp = diff >= 0;
      const defaultColor = isUp ? '#12b886' : '#f23645';
      const cfg = normalizeDrawingConfig('forecast', overlay.extendData, defaultColor);
      const accent = cfg.color || defaultColor;
      const fillOpacity = fillAlpha(cfg) ?? 0.14;
      const precision = chart.getSymbol()?.pricePrecision ?? 2;

      const dataList = chart.getDataList();
      const idx0 = resolvePointDataIndex(overlay.points[0], c0, xAxis, dataList);
      const idx1 = resolvePointDataIndex(overlay.points[1], c1, xAxis, dataList);
      const bars = Math.abs(idx1 - idx0);

      const left = Math.min(c0.x, c1.x);
      const top = Math.min(c0.y, c1.y);
      const width = Math.max(1, Math.abs(c1.x - c0.x));
      const height = Math.max(1, Math.abs(c1.y - c0.y));
      const arrowPts = computeArrowHeadPoints(c0, c1, 10, Math.PI / 6);

      const sign = diff >= 0 ? '+' : '';
      const label = `预测 ${v1.toFixed(precision)} (${sign}${pct.toFixed(2)}%) · ${bars}根${cfg.text ? ` · ${cfg.text}` : ''}`;

      return [
        {
          type: 'rect',
          attrs: { x: left, y: top, width, height },
          styles: {
            style: 'stroke_fill',
            color: hexToRgba(accent, fillOpacity),
            borderColor: hexToRgba(accent, 0.65),
            borderSize: 1,
            borderStyle: 'dashed',
            borderDashedValue: [3, 3],
          },
        },
        {
          type: 'line',
          attrs: { coordinates: [c0, c1] },
          styles: { style: cfg.lineStyle ?? 'solid', dashedValue: [4, 4], color: accent, size: cfg.lineWidth ?? 1.5 },
        },
        {
          type: 'polygon',
          ignoreEvent: true,
          attrs: { coordinates: arrowPts },
          styles: { style: 'fill', color: accent, borderSize: 0 },
        },
        {
          type: 'text',
          ignoreEvent: true,
          attrs: {
            x: c1.x,
            y: isUp ? c1.y - 8 : c1.y + 8,
            text: label,
            align: 'center',
            baseline: isUp ? 'bottom' : 'top',
          },
          styles: {
            style: 'fill',
            color: '#ffffff',
            backgroundColor: hexToRgba(accent, 0.92),
            borderRadius: 4,
            size: 11,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
          },
        },
      ];
    },
  });

  // 4. Bars Pattern (3-click: source start, source end, target projection start)
  registerOverlay({
    name: 'barsPattern',
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay, xAxis, yAxis }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('barsPattern', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;

      const left = Math.min(c0.x, c1.x);
      const top = Math.min(c0.y, c1.y);
      const width = Math.max(2, Math.abs(c1.x - c0.x));
      const height = Math.max(2, Math.abs(c1.y - c0.y));

      const figures: OverlayFigure[] = [
        {
          type: 'rect',
          attrs: { x: left, y: top, width, height },
          styles: {
            style: 'stroke_fill',
            color: hexToRgba(lineColor, 0.08),
            borderColor: hexToRgba(lineColor, 0.7),
            borderSize: 1,
            borderStyle: 'dashed',
            borderDashedValue: [3, 3],
          },
        },
      ];

      if (coordinates.length < 3) return figures;
      const c2 = coordinates[2];
      const dataList = chart.getDataList();
      if (dataList.length < 2) return figures;

      const idx0 = resolvePointDataIndex(overlay.points[0], c0, xAxis, dataList);
      const idx1 = resolvePointDataIndex(overlay.points[1], c1, xAxis, dataList);
      const idx2 = resolvePointDataIndex(overlay.points[2], c2, xAxis, dataList);
      const lo = Math.max(0, Math.min(idx0, idx1));
      const hi = Math.min(dataList.length - 1, Math.max(idx0, idx1));
      const slice = dataList.slice(lo, hi + 1);
      if (slice.length === 0) return figures;

      const baseOpen = slice[0].open || slice[0].close || 1;
      const targetPrice0 = overlay.points[2]?.value ?? baseOpen;
      const barSpace = chart.getBarSpace();
      const bodyW = Math.max(2, Math.min(12, barSpace.bar * 0.62));
      const upColor = hexToRgba('#12b886', 0.65);
      const downColor = hexToRgba('#f23645', 0.65);

      for (let i = 0; i < slice.length && i < 120; i++) {
        const src = slice[i];
        const x = xAxis
          ? xAxis.convertToPixel(idx2 + i)
          : c2.x + i * Math.max(3, barSpace.bar);
        const mapVal = (v: number) =>
          targetPrice0 * (1 + (v - baseOpen) / Math.max(1e-9, Math.abs(baseOpen)));
        const yO = yAxis ? yAxis.convertToPixel(mapVal(src.open)) : c2.y;
        const yC = yAxis ? yAxis.convertToPixel(mapVal(src.close)) : c2.y;
        const yH = yAxis ? yAxis.convertToPixel(mapVal(src.high)) : c2.y;
        const yL = yAxis ? yAxis.convertToPixel(mapVal(src.low)) : c2.y;
        const color = src.close >= src.open ? upColor : downColor;

        figures.push({
          type: 'line',
          ignoreEvent: true,
          attrs: { coordinates: [{ x, y: yH }, { x, y: yL }] },
          styles: { style: 'solid', color, size: 1 },
        });
        figures.push({
          type: 'rect',
          ignoreEvent: true,
          attrs: {
            x: x - bodyW / 2,
            y: Math.min(yO, yC),
            width: bodyW,
            height: Math.max(1.5, Math.abs(yC - yO)),
          },
          styles: { style: 'fill', color, borderSize: 0 },
        });
      }

      return figures;
    },
  });

  // 5. Ghost Feed (2-click)
  registerOverlay({
    name: 'ghostFeed',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay, xAxis, yAxis }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('ghostFeed', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;

      const p0Val = overlay.points[0]?.value ?? 100;
      const p1Val = overlay.points[1]?.value ?? p0Val;
      const dataList = chart.getDataList();
      const idx0 = resolvePointDataIndex(overlay.points[0], c0, xAxis, dataList);
      const idx1 = resolvePointDataIndex(overlay.points[1], c1, xAxis, dataList);
      const barCount = Math.max(6, Math.min(48, Math.abs(idx1 - idx0) || 16));
      const seed = Math.round((overlay.points[0]?.timestamp ?? 12345) / 1000) + barCount * 31;
      const ghostBars = generateGhostCandles(p0Val, p1Val, barCount, seed);

      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: { coordinates: [c0, c1] },
          styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.55), size: 1 },
        },
      ];

      const spanX = c1.x - c0.x;
      const barW = Math.max(2, Math.min(10, Math.abs(spanX) / Math.max(1, ghostBars.length) * 0.62));
      const upColor = hexToRgba('#12b886', 0.65);
      const downColor = hexToRgba('#f23645', 0.65);

      for (let i = 0; i < ghostBars.length; i++) {
        const b = ghostBars[i];
        const frac = (i + 0.5) / ghostBars.length;
        const x = c0.x + spanX * frac;
        const yO = yAxis ? yAxis.convertToPixel(b.open) : c0.y + (c1.y - c0.y) * frac;
        const yC = yAxis ? yAxis.convertToPixel(b.close) : c0.y + (c1.y - c0.y) * frac;
        const yH = yAxis ? yAxis.convertToPixel(b.high) : Math.min(yO, yC) - 4;
        const yL = yAxis ? yAxis.convertToPixel(b.low) : Math.max(yO, yC) + 4;
        const color = b.close >= b.open ? upColor : downColor;

        figures.push({
          type: 'line',
          ignoreEvent: true,
          attrs: { coordinates: [{ x, y: yH }, { x, y: yL }] },
          styles: { style: 'solid', color, size: 1 },
        });
        figures.push({
          type: 'rect',
          ignoreEvent: true,
          attrs: {
            x: x - barW / 2,
            y: Math.min(yO, yC),
            width: barW,
            height: Math.max(1.5, Math.abs(yC - yO)),
          },
          styles: { style: 'fill', color, borderSize: 0 },
        });
      }

      return figures;
    },
  });

  // 6. Projection Arc / Sector (3-click)
  registerOverlay({
    name: 'projectionArc',
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('projectionArc', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';
      const fillOpacity = fillAlpha(cfg) ?? 0.14;

      if (coordinates.length === 2) {
        return [
          {
            type: 'line',
            attrs: { coordinates: [c0, c1] },
            styles: { style: lineStyle, color: lineColor, size: lineSize },
          },
        ];
      }

      const c2 = coordinates[2];
      const r1 = Math.hypot(c1.x - c0.x, c1.y - c0.y);
      const r2 = Math.hypot(c2.x - c0.x, c2.y - c0.y);
      const r = Math.max(4, (r1 + r2) / 2);
      const a1 = Math.atan2(c1.y - c0.y, c1.x - c0.x);
      const a2 = Math.atan2(c2.y - c0.y, c2.x - c0.x);
      let diff = a2 - a1;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const startAngle = diff >= 0 ? a1 : a2;
      const endAngle = diff >= 0 ? a2 : a1;

      const sectorPts: Point2D[] = [c0];
      const steps = 28;
      for (let i = 0; i <= steps; i++) {
        const ang = startAngle + ((endAngle - startAngle) * i) / steps;
        sectorPts.push({ x: c0.x + r * Math.cos(ang), y: c0.y + r * Math.sin(ang) });
      }

      const figures: OverlayFigure[] = [];
      if (fillOpacity > 0) {
        figures.push({
          type: 'polygon',
          attrs: { coordinates: sectorPts },
          styles: { style: 'fill', color: hexToRgba(lineColor, fillOpacity), borderSize: 0 },
        });
      }
      figures.push(
        {
          type: 'line',
          attrs: {
            coordinates: [
              c0,
              { x: c0.x + r * Math.cos(a1), y: c0.y + r * Math.sin(a1) },
            ],
          },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
        {
          type: 'line',
          attrs: {
            coordinates: [
              c0,
              { x: c0.x + r * Math.cos(a2), y: c0.y + r * Math.sin(a2) },
            ],
          },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
      );
      if (Number.isFinite(r) && r >= 2) {
        figures.push({
          type: 'arc',
          attrs: { x: c0.x, y: c0.y, r, startAngle, endAngle },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        });
      }

      const deg = Math.abs(diff * (180 / Math.PI));
      figures.push({
        type: 'text',
        ignoreEvent: true,
        attrs: {
          x: c0.x + r * 0.55 * Math.cos((a1 + a2) / 2),
          y: c0.y + r * 0.55 * Math.sin((a1 + a2) / 2),
          text: `${deg.toFixed(1)}°${cfg.text ? ` · ${cfg.text}` : ''}`,
          align: 'center',
          baseline: 'middle',
        },
        styles: {
          style: 'fill',
          color: '#ffffff',
          backgroundColor: hexToRgba(lineColor, 0.88),
          borderRadius: 4,
          size: 10.5,
          paddingLeft: 5,
          paddingRight: 5,
          paddingTop: 2,
          paddingBottom: 2,
        },
      });
      return figures;
    },
  });

  // 7. Anchored VWAP (1-click)
  registerOverlay({
    name: 'anchoredVwap',
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay, xAxis, yAxis }) => {
      if (coordinates.length === 0) return [];
      const [c0] = coordinates;
      const defaultColor = '#e0a629';
      const cfg = normalizeDrawingConfig('anchoredVwap', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.75;
      const lineStyle = cfg.lineStyle ?? 'solid';

      const dataList = chart.getDataList();
      if (dataList.length === 0) return [];
      const startIdx = Math.max(
        0,
        Math.min(dataList.length - 1, resolvePointDataIndex(overlay.points[0], c0, xAxis, dataList)),
      );
      const series = computeAnchoredVwap(dataList, startIdx);
      if (series.length === 0) return [];

      const vwapCoords: Point2D[] = [];
      const upperCoords: Point2D[] = [];
      const lowerCoords: Point2D[] = [];
      for (const pt of series) {
        const x = xAxis ? xAxis.convertToPixel(pt.index) : c0.x;
        const y = yAxis ? yAxis.convertToPixel(pt.vwap) : c0.y;
        const yu = yAxis ? yAxis.convertToPixel(pt.upper1) : y;
        const yl = yAxis ? yAxis.convertToPixel(pt.lower1) : y;
        vwapCoords.push({ x, y });
        upperCoords.push({ x, y: yu });
        lowerCoords.push({ x, y: yl });
      }

      const figures: OverlayFigure[] = [];
      const fillOpacity = fillAlpha(cfg) ?? 0.08;
      if (fillOpacity > 0 && upperCoords.length >= 2) {
        figures.push({
          type: 'polygon',
          ignoreEvent: true,
          attrs: { coordinates: [...upperCoords, ...lowerCoords.slice().reverse()] },
          styles: { style: 'fill', color: hexToRgba(lineColor, fillOpacity), borderSize: 0 },
        });
        figures.push(
          {
            type: 'line',
            ignoreEvent: true,
            attrs: { coordinates: upperCoords },
            styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.5), size: 1 },
          },
          {
            type: 'line',
            ignoreEvent: true,
            attrs: { coordinates: lowerCoords },
            styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.5), size: 1 },
          },
        );
      }

      if (vwapCoords.length >= 2) {
        figures.push({
          type: 'line',
          attrs: { coordinates: vwapCoords },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        });
      }

      const last = series[series.length - 1];
      const lastCoord = vwapCoords[vwapCoords.length - 1];
      const precision = chart.getSymbol()?.pricePrecision ?? 2;
      figures.push({
        type: 'text',
        ignoreEvent: true,
        attrs: {
          x: lastCoord.x + 6,
          y: lastCoord.y,
          text: `${cfg.text || 'AVWAP'} ${last.vwap.toFixed(precision)}`,
          align: 'left',
          baseline: 'middle',
        },
        styles: {
          style: 'fill',
          color: '#ffffff',
          backgroundColor: hexToRgba(lineColor, 0.92),
          borderRadius: 4,
          size: 10.5,
          paddingLeft: 5,
          paddingRight: 5,
          paddingTop: 2,
          paddingBottom: 2,
        },
      });

      return figures;
    },
  });

  // Helper for Volume Profile rendering
  const renderVolumeProfileFigures = (params: {
    chart: Parameters<NonNullable<Parameters<typeof registerOverlay>[0]['createPointFigures']>>[0]['chart'];
    bounding: { width: number; height: number };
    xAxis: Parameters<NonNullable<Parameters<typeof registerOverlay>[0]['createPointFigures']>>[0]['xAxis'];
    yAxis: Parameters<NonNullable<Parameters<typeof registerOverlay>[0]['createPointFigures']>>[0]['yAxis'];
    startIdx: number;
    endIdx: number;
    leftX: number;
    rightX: number;
    fillOpacity: number;
    accentColor: string;
    labelText?: string;
  }): OverlayFigure[] => {
    const { chart, xAxis, yAxis, startIdx, endIdx, leftX, rightX, fillOpacity, accentColor, labelText } = params;
    const dataList = chart.getDataList();
    const vp = computeVolumeProfile(dataList, startIdx, endIdx, 24);
    if (!vp || vp.maxVol <= 0) return [];

    const topY = yAxis ? yAxis.convertToPixel(vp.maxPrice) : 0;
    const botY = yAxis ? yAxis.convertToPixel(vp.minPrice) : 100;
    const rangeW = Math.max(40, rightX - leftX);
    const maxBarW = Math.min(160, rangeW * 0.42);
    const figures: OverlayFigure[] = [
      {
        type: 'rect',
        attrs: {
          x: leftX,
          y: Math.min(topY, botY),
          width: Math.max(1, rightX - leftX),
          height: Math.max(1, Math.abs(botY - topY)),
        },
        styles: {
          style: 'stroke',
          borderColor: hexToRgba(accentColor, 0.45),
          borderSize: 1,
          borderStyle: 'dashed',
          borderDashedValue: [3, 3],
        },
      },
    ];

    const barAlpha = Math.max(0.18, Math.min(0.65, fillOpacity + 0.1));
    const upFill = hexToRgba('#12b886', barAlpha);
    const downFill = hexToRgba('#f23645', barAlpha);

    for (let i = 0; i < vp.bins.length; i++) {
      const bin = vp.bins[i];
      if (bin.totalVol <= 0) continue;
      const y1 = yAxis ? yAxis.convertToPixel(bin.high) : topY;
      const y2 = yAxis ? yAxis.convertToPixel(bin.low) : botY;
      const y = Math.min(y1, y2);
      const h = Math.max(1.5, Math.abs(y2 - y1) - 1);
      const upW = (bin.upVol / vp.maxVol) * maxBarW;
      const downW = (bin.downVol / vp.maxVol) * maxBarW;
      if (upW >= 0.5) {
        figures.push({
          type: 'rect',
          ignoreEvent: true,
          attrs: { x: leftX, y, width: upW, height: h },
          styles: { style: 'fill', color: upFill, borderSize: 0 },
        });
      }
      if (downW >= 0.5) {
        figures.push({
          type: 'rect',
          ignoreEvent: true,
          attrs: { x: leftX + upW, y, width: downW, height: h },
          styles: { style: 'fill', color: downFill, borderSize: 0 },
        });
      }
    }

    // POC line
    const pocY = yAxis ? yAxis.convertToPixel(vp.pocPrice) : (topY + botY) / 2;
    const precision = chart.getSymbol()?.pricePrecision ?? 2;
    figures.push({
      type: 'line',
      ignoreEvent: true,
      attrs: {
        coordinates: [
          { x: leftX, y: pocY },
          { x: rightX, y: pocY },
        ],
      },
      styles: { style: 'solid', color: '#f23645', size: 1.5 },
    });
    figures.push({
      type: 'text',
      ignoreEvent: true,
      attrs: {
        x: rightX - 4,
        y: pocY - 2,
        text: `POC ${vp.pocPrice.toFixed(precision)}${labelText ? ` · ${labelText}` : ''}`,
        align: 'right',
        baseline: 'bottom',
      },
      styles: {
        style: 'fill',
        color: '#ffffff',
        backgroundColor: hexToRgba('#f23645', 0.9),
        borderRadius: 4,
        size: 10,
        paddingLeft: 5,
        paddingRight: 5,
        paddingTop: 1.5,
        paddingBottom: 1.5,
      },
    });
    void xAxis;
    return figures;
  };

  // 8. Fixed Range Volume Profile (2-click)
  registerOverlay({
    name: 'fixedRangeVolumeProfile',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay, xAxis, yAxis }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const cfg = normalizeDrawingConfig('fixedRangeVolumeProfile', overlay.extendData);
      const dataList = chart.getDataList();
      const idx0 = resolvePointDataIndex(overlay.points[0], c0, xAxis, dataList);
      const idx1 = resolvePointDataIndex(overlay.points[1], c1, xAxis, dataList);
      return renderVolumeProfileFigures({
        chart,
        bounding,
        xAxis,
        yAxis,
        startIdx: idx0,
        endIdx: idx1,
        leftX: Math.min(c0.x, c1.x),
        rightX: Math.max(c0.x, c1.x),
        fillOpacity: cfg.fillOpacity ?? 0.35,
        accentColor: cfg.color || '#5e8bff',
        labelText: cfg.text,
      });
    },
  });

  // 9. Anchored Volume Profile (1-click)
  registerOverlay({
    name: 'anchoredVolumeProfile',
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay, xAxis, yAxis }) => {
      if (coordinates.length === 0) return [];
      const [c0] = coordinates;
      const cfg = normalizeDrawingConfig('anchoredVolumeProfile', overlay.extendData);
      const dataList = chart.getDataList();
      if (dataList.length === 0) return [];
      const idx0 = resolvePointDataIndex(overlay.points[0], c0, xAxis, dataList);
      const endIdx = dataList.length - 1;
      const rightX = xAxis ? xAxis.convertToPixel(endIdx) : bounding.width;
      const figs = renderVolumeProfileFigures({
        chart,
        bounding,
        xAxis,
        yAxis,
        startIdx: idx0,
        endIdx,
        leftX: c0.x,
        rightX: Math.max(c0.x + 40, rightX),
        fillOpacity: cfg.fillOpacity ?? 0.35,
        accentColor: cfg.color || '#5e8bff',
        labelText: cfg.text,
      });
      figs.unshift({
        type: 'line',
        attrs: {
          coordinates: [
            { x: c0.x, y: 0 },
            { x: c0.x, y: bounding.height },
          ],
        },
        styles: { style: 'dashed', dashedValue: [4, 4], color: cfg.color || '#5e8bff', size: 1.2 },
      });
      return figs;
    },
  });

  // 10. Price Range (2-click)
  registerOverlay({
    name: 'priceRange',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const v0 = overlay.points[0]?.value ?? 0;
      const v1 = overlay.points[1]?.value ?? 0;
      const diff = v1 - v0;
      const pct = Math.abs(v0) > 1e-12 ? (diff / v0) * 100 : 0;
      const isUp = diff >= 0;
      const barColors = chart.getStyles()?.candle?.bar;
      const barObj = typeof barColors === 'object' && barColors !== null ? barColors : undefined;
      const accent = isUp ? barObj?.upColor || '#12b886' : barObj?.downColor || '#f23645';
      const cfg = normalizeDrawingConfig('priceRange', overlay.extendData, accent);
      const fill = hexToRgba(accent, fillAlpha(cfg) ?? 0.14);
      const precision = chart.getSymbol()?.pricePrecision ?? 2;

      const left = Math.min(c0.x, c1.x);
      const top = Math.min(c0.y, c1.y);
      const width = Math.max(1, Math.abs(c1.x - c0.x));
      const height = Math.max(1, Math.abs(c1.y - c0.y));
      const midX = left + width / 2;
      const arrowFrom: Point2D = { x: midX, y: isUp ? top + height : top };
      const arrowTo: Point2D = { x: midX, y: isUp ? top : top + height };
      const arrowHead = computeArrowHeadPoints(arrowFrom, arrowTo, 8, Math.PI / 6);
      const sign = diff >= 0 ? '+' : '';
      const label = `${sign}${diff.toFixed(precision)} (${sign}${pct.toFixed(2)}%)${cfg.text ? ` · ${cfg.text}` : ''}`;

      return [
        {
          type: 'rect',
          attrs: { x: left, y: top, width, height },
          styles: { style: 'stroke_fill', color: fill, borderColor: accent, borderSize: 1.2 },
        },
        {
          type: 'line',
          ignoreEvent: true,
          attrs: { coordinates: [arrowFrom, arrowTo] },
          styles: { style: 'solid', color: accent, size: 1.3 },
        },
        {
          type: 'polygon',
          ignoreEvent: true,
          attrs: { coordinates: arrowHead },
          styles: { style: 'fill', color: accent, borderSize: 0 },
        },
        {
          type: 'text',
          ignoreEvent: true,
          attrs: {
            x: midX,
            y: isUp ? top - 8 : top + height + 8,
            text: label,
            align: 'center',
            baseline: isUp ? 'bottom' : 'top',
          },
          styles: {
            style: 'fill',
            color: '#ffffff',
            backgroundColor: accent,
            borderRadius: 4,
            size: 11,
            paddingLeft: 7,
            paddingRight: 7,
            paddingTop: 3,
            paddingBottom: 3,
          },
        },
      ];
    },
  });

  // 11. Date Range (2-click)
  registerOverlay({
    name: 'dateRange',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay, xAxis }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor = '#5e8bff';
      const cfg = normalizeDrawingConfig('dateRange', overlay.extendData, defaultColor);
      const accent = cfg.color || defaultColor;
      const fill = hexToRgba(accent, fillAlpha(cfg) ?? 0.14);

      const dataList = chart.getDataList();
      const idx0 = resolvePointDataIndex(overlay.points[0], c0, xAxis, dataList);
      const idx1 = resolvePointDataIndex(overlay.points[1], c1, xAxis, dataList);
      const bars = Math.abs(idx1 - idx0);
      const ts0 = overlay.points[0]?.timestamp ?? dataList[Math.max(0, Math.min(dataList.length - 1, idx0))]?.timestamp ?? 0;
      const ts1 = overlay.points[1]?.timestamp ?? dataList[Math.max(0, Math.min(dataList.length - 1, idx1))]?.timestamp ?? 0;
      const dur = ts0 && ts1 ? ` · ${formatCompactDuration(ts1 - ts0)}` : '';

      const left = Math.min(c0.x, c1.x);
      const top = Math.min(c0.y, c1.y);
      const width = Math.max(1, Math.abs(c1.x - c0.x));
      const height = Math.max(1, Math.abs(c1.y - c0.y));
      const midX = left + width / 2;
      const midY = top + height / 2;
      const arrowFrom: Point2D = { x: c0.x, y: midY };
      const arrowTo: Point2D = { x: c1.x, y: midY };
      const arrowHead = computeArrowHeadPoints(arrowFrom, arrowTo, 8, Math.PI / 6);
      const label = `${bars}根 K线${dur}${cfg.text ? ` · ${cfg.text}` : ''}`;

      return [
        {
          type: 'rect',
          attrs: { x: left, y: top, width, height },
          styles: { style: 'stroke_fill', color: fill, borderColor: accent, borderSize: 1.2 },
        },
        {
          type: 'line',
          ignoreEvent: true,
          attrs: { coordinates: [arrowFrom, arrowTo] },
          styles: { style: 'solid', color: accent, size: 1.3 },
        },
        {
          type: 'polygon',
          ignoreEvent: true,
          attrs: { coordinates: arrowHead },
          styles: { style: 'fill', color: accent, borderSize: 0 },
        },
        {
          type: 'text',
          ignoreEvent: true,
          attrs: {
            x: midX,
            y: top + height + 8,
            text: label,
            align: 'center',
            baseline: 'top',
          },
          styles: {
            style: 'fill',
            color: '#ffffff',
            backgroundColor: accent,
            borderRadius: 4,
            size: 11,
            paddingLeft: 7,
            paddingRight: 7,
            paddingTop: 3,
            paddingBottom: 3,
          },
        },
      ];
    },
  });

  // 12. Measure: price change, bar count, duration and volume in one box
  registerOverlay({
    name: 'measureRange',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay, xAxis, bounding }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const p0 = overlay.points[0];
      const p1 = overlay.points[1];
      const v0 = typeof p0?.value === 'number' ? p0.value : 0;
      const v1 = typeof p1?.value === 'number' ? p1.value : 0;
      const diff = v1 - v0;
      const pct = v0 !== 0 ? (diff / v0) * 100 : 0;

      const dataList = chart.getDataList();
      const idx0 = resolvePointDataIndex(p0, c0, xAxis, dataList);
      const idx1 = resolvePointDataIndex(p1, c1, xAxis, dataList);
      const bars = Math.abs(idx1 - idx0);
      const clampIdx = (i: number) => Math.max(0, Math.min(dataList.length - 1, i));
      const ts0 = p0?.timestamp ?? dataList[clampIdx(idx0)]?.timestamp ?? 0;
      const ts1 = p1?.timestamp ?? dataList[clampIdx(idx1)]?.timestamp ?? 0;
      let volume = 0;
      if (dataList.length > 0) {
        const from = clampIdx(Math.min(idx0, idx1));
        const to = clampIdx(Math.max(idx0, idx1));
        for (let i = from; i <= to; i++) volume += dataList[i]?.volume ?? 0;
      }

      const precision = chart.getSymbol()?.pricePrecision ?? 2;
      const isUp = diff >= 0;
      const barStyles = chart.getStyles()?.candle?.bar;
      const barColors =
        typeof barStyles === 'object' && barStyles !== null ? barStyles : undefined;
      const accent = isUp ? barColors?.upColor || '#12b886' : barColors?.downColor || '#f23645';
      const cfg = normalizeDrawingConfig('measureRange', overlay.extendData, accent);

      const left = Math.min(c0.x, c1.x);
      const top = Math.min(c0.y, c1.y);
      const width = Math.abs(c1.x - c0.x);
      const height = Math.abs(c1.y - c0.y);
      const midX = left + width / 2;
      const midY = top + height / 2;

      const figures: OverlayFigure[] = [
        {
          type: 'rect',
          attrs: { x: left, y: top, width, height },
          styles: { style: 'fill', color: hexToRgba(accent, 0.12) },
        },
      ];
      const pushArrow = (from: Point2D, to: Point2D, length: number) => {
        figures.push({
          type: 'line',
          ignoreEvent: true,
          attrs: { coordinates: [from, to] },
          styles: { style: 'solid', color: accent, size: 1 },
        });
        if (length >= 10) {
          figures.push({
            type: 'polygon',
            ignoreEvent: true,
            attrs: { coordinates: computeArrowHeadPoints(from, to, 6, Math.PI / 6) },
            styles: { style: 'fill', color: accent, borderSize: 0 },
          });
        }
      };
      pushArrow({ x: midX, y: c0.y }, { x: midX, y: c1.y }, height);
      pushArrow({ x: c0.x, y: midY }, { x: c1.x, y: midY }, width);

      // The card is clamped into the pane below so it stays readable near an
      // edge. Once the box itself has left the pane (scrolled or dragged past
      // the axis), clamping would leave an orphan card pinned to the edge, so
      // draw no card at all.
      const offPane =
        left + width < 0 || left > bounding.width || top + height < 0 || top > bounding.height;
      if (offPane) return figures;

      const sign = isUp ? '+' : '';
      const lines = [
        `${sign}${diff.toFixed(precision)} (${sign}${pct.toFixed(2)}%)`,
        ts0 && ts1 ? `${bars} 根 K 线 · ${formatCompactDuration(ts1 - ts0)}` : `${bars} 根 K 线`,
        `成交量 ${formatVolumeCompact(volume)}`,
      ];
      if (cfg.text) lines.push(cfg.text);

      const textStyles = chart.getStyles()?.overlay?.text;
      const family = textStyles?.family || 'sans-serif';
      const fontSize = 12;
      const lineHeight = 17;
      const padX = 10;
      const padY = 6;
      const textW = Math.max(
        ...lines.map((t) => utils.calcTextWidth(t, fontSize, '500', family)),
      );
      const cardW = Math.ceil(textW) + padX * 2;
      const cardH = lines.length * lineHeight + padY * 2;
      const gap = 6;
      const cardX = Math.max(2, Math.min(bounding.width - cardW - 2, midX - cardW / 2));
      const above = top - gap - cardH;
      const below = top + height + gap;
      // Prefer the side the move points to; flip when that side is off-pane.
      let cardY = isUp ? above : below;
      if (isUp && cardY < 2) cardY = below;
      if (!isUp && cardY + cardH > bounding.height - 2) cardY = above;
      cardY = Math.max(2, Math.min(bounding.height - cardH - 2, cardY));

      figures.push({
        type: 'rect',
        ignoreEvent: true,
        attrs: { x: cardX, y: cardY, width: cardW, height: cardH },
        styles: { style: 'fill', color: accent, borderRadius: 4 },
      });
      lines.forEach((text, i) => {
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: {
            x: cardX + cardW / 2,
            y: cardY + padY + i * lineHeight + lineHeight / 2,
            text,
            align: 'center',
            baseline: 'middle',
          },
          styles: {
            style: 'fill',
            color: '#ffffff',
            backgroundColor: 'transparent',
            size: fontSize,
            weight: i === 0 ? '600' : '500',
            family,
            paddingLeft: 0,
            paddingRight: 0,
            paddingTop: 0,
            paddingBottom: 0,
          },
        });
      });
      return figures;
    },
  });
}
