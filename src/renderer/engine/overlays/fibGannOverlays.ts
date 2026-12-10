import type { OverlayFigure } from 'klinecharts';
import { registerOverlay } from './registerDrawingOverlay.js';
import {
  computeFibLevelPrices,
  DEFAULT_FIB_EXT_LEVELS,
  DEFAULT_FIB_LEVELS,
  fibLevelColor,
  fillAlpha,
  normalizeDrawingConfig,
  type DrawingConfig,
} from '../drawingConfig.js';
import {
  clipRayToBounding,
  computeFibExtensionPrices,
  hexToRgba,
  resolvePointDataIndex,
  sampleFibSpiralPoints,
  type Point2D,
} from './overlayMath.js';
import { handlesActive } from './overlayInteraction.js';

const FIB_TIMEZONE_SEQ = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144];
const FIB_TREND_TIME_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618, 2.618];
const FIB_CIRCLE_RATIOS = [
  { r: 0.236, color: '#f44336' },
  { r: 0.382, color: '#ff9800' },
  { r: 0.5, color: '#4caf50' },
  { r: 0.618, color: '#009688' },
  { r: 0.786, color: '#2196f3' },
  { r: 1, color: '#787b86' },
  { r: 1.618, color: '#2962ff' },
  { r: 2.618, color: '#e91e63' },
];
const FIB_FAN_RATIOS = [0.25, 0.382, 0.5, 0.618, 0.75, 1];
const GANN_GRID_RATIOS = [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1];
const GANN_FAN_SPECS = [
  { label: '1×8', ratio: 1 / 8, color: '#787b86' },
  { label: '1×4', ratio: 1 / 4, color: '#f44336' },
  { label: '1×3', ratio: 1 / 3, color: '#ff9800' },
  { label: '1×2', ratio: 1 / 2, color: '#4caf50' },
  { label: '1×1', ratio: 1, color: '#2962ff' },
  { label: '2×1', ratio: 2, color: '#009688' },
  { label: '3×1', ratio: 3, color: '#2196f3' },
  { label: '4×1', ratio: 4, color: '#a855f7' },
  { label: '8×1', ratio: 8, color: '#e91e63' },
];

/** Label for a level line from `a` to `b`, placed per the drawing's label settings. */
function fibLabelFigure(
  cfg: DrawingConfig,
  text: string,
  color: string,
  a: Point2D,
  b: Point2D,
): OverlayFigure {
  const [l, r] = a.x <= b.x ? [a, b] : [b, a];
  const align = cfg.fibLabelAlign ?? 'left';
  const x = align === 'right' ? r.x - 6 : align === 'center' ? (l.x + r.x) / 2 : l.x + 6;
  const span = r.x - l.x;
  const yOnLine = Math.abs(span) < 1e-6 ? l.y : l.y + ((r.y - l.y) * (x - l.x)) / span;
  const vAlign = cfg.fibLabelVAlign ?? 'top';
  return {
    type: 'text',
    ignoreEvent: true,
    attrs: {
      x,
      y: vAlign === 'top' ? yOnLine - 2 : vAlign === 'bottom' ? yOnLine + 2 : yOnLine,
      text,
      align,
      baseline: vAlign === 'top' ? 'bottom' : vAlign === 'bottom' ? 'top' : 'middle',
    },
    styles: {
      style: 'fill',
      color,
      backgroundColor: 'transparent',
      borderSize: 0,
      size: cfg.fibFontSize ?? 11,
    },
  };
}

function fibValueText(cfg: DrawingConfig, value: number): string {
  return cfg.fibPercentMode === 'percent'
    ? `${Number((value * 100).toFixed(2))}%`
    : `${Number(value.toFixed(4))}`;
}

function fibTrendStyles(cfg: DrawingConfig) {
  return {
    style: cfg.fibTrendStyle ?? 'dashed',
    dashedValue: [4, 4],
    color: cfg.color || '#787b86',
    size: cfg.fibTrendWidth ?? 1,
  } as const;
}

export function registerFibGannOverlays(): void {
  // 1. TradingView-style bounded 2D Fibonacci Retracement
  registerOverlay({
    name: 'fibonacciLine',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 2) return [];
      const p0Val = overlay.points[0]?.value;
      const p1Val = overlay.points[1]?.value;
      if (
        typeof p0Val !== 'number' ||
        !Number.isFinite(p0Val) ||
        typeof p1Val !== 'number' ||
        !Number.isFinite(p1Val)
      ) {
        return [];
      }

      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('fibonacciLine', overlay.extendData, defaultColor);

      const rawMinX = Math.min(c0.x, c1.x);
      const rawMaxX = Math.max(c0.x, c1.x);
      const minX = rawMinX;
      const maxX = Math.max(rawMinX + 4, rawMaxX);
      const startX = cfg.extendLeft ? 0 : minX;
      const endX = cfg.extendRight ? bounding.width : maxX;
      const precision = chart.getSymbol()?.pricePrecision ?? 2;

      const levelPrices = computeFibLevelPrices(
        p0Val,
        p1Val,
        cfg.fibLevels ?? DEFAULT_FIB_LEVELS,
        Boolean(cfg.fibReverse),
        Boolean(cfg.fibLogScale) && yAxis?.name === 'logarithm',
      );

      const withY = levelPrices.map((lv) => ({
        ...lv,
        color: fibLevelColor(cfg, lv.color),
        y: yAxis ? yAxis.convertToPixel(lv.price) : c1.y + (c0.y - c1.y) * lv.value,
      }));

      const figures: OverlayFigure[] = [];
      const fillOpacity = fillAlpha(cfg) ?? 0.1;

      if (fillOpacity > 0 && withY.length >= 2) {
        const sortedByVal = [...withY].sort((a, b) => a.value - b.value);
        for (let i = 0; i < sortedByVal.length - 1; i++) {
          const a = sortedByVal[i];
          const b = sortedByVal[i + 1];
          const topY = Math.min(a.y, b.y);
          const height = Math.abs(b.y - a.y);
          if (height < 0.5) continue;
          figures.push({
            type: 'rect',
            attrs: {
              x: startX,
              y: topY,
              width: Math.max(1, endX - startX),
              height,
            },
            styles: {
              style: 'fill',
              color: hexToRgba(b.color, fillOpacity),
              borderSize: 0,
            },
          });
        }
      }

      // The diagonal only marks the two anchors: shown while drawing, hovered
      // or selected, hidden once the pointer leaves and nothing is selected.
      const drawing = (overlay as { isDrawing?: () => boolean }).isDrawing?.() ?? false;
      if (cfg.fibShowTrendline !== false && (drawing || handlesActive(chart, overlay.id))) {
        figures.push({
          type: 'line',
          attrs: { coordinates: [c0, c1] },
          styles: fibTrendStyles(cfg),
        });
      }

      const lineSize = cfg.lineWidth ?? 1.25;
      const lineStyle = cfg.lineStyle ?? 'solid';
      const showPrices = cfg.fibShowPrices !== false;
      const showPercents = cfg.fibShowPercents !== false;

      for (const lv of withY) {
        const a = { x: startX, y: lv.y };
        const b = { x: endX, y: lv.y };
        figures.push({
          type: 'line',
          attrs: { coordinates: [a, b] },
          styles: {
            style: lineStyle,
            dashedValue: [4, 4],
            color: lv.color,
            size: lineSize,
          },
        });

        const parts: string[] = [];
        if (showPercents) parts.push(fibValueText(cfg, lv.value));
        if (showPrices) {
          const formatted = chart
            .getDecimalFold()
            .format(chart.getThousandsSeparator().format(lv.price.toFixed(precision)));
          parts.push(parts.length > 0 ? `(${formatted})` : formatted);
        }
        if (parts.length > 0) figures.push(fibLabelFigure(cfg, parts.join(' '), lv.color, a, b));
      }

      return figures;
    },
  });

  // 2. Trend-Based Fib Extension (3-click)
  registerOverlay({
    name: 'fibExtension',
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 2) return [];
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('fibExtension', overlay.extendData, defaultColor);

      if (coordinates.length === 2) {
        return [
          {
            type: 'line',
            attrs: { coordinates: [coordinates[0], coordinates[1]] },
            styles: fibTrendStyles(cfg),
          },
        ];
      }

      const [c0, c1, c2] = coordinates;
      const p0Val = overlay.points[0]?.value;
      const p1Val = overlay.points[1]?.value;
      const p2Val = overlay.points[2]?.value;
      if (
        typeof p0Val !== 'number' ||
        typeof p1Val !== 'number' ||
        typeof p2Val !== 'number'
      ) {
        return [];
      }

      const rawMinX = Math.min(c0.x, c1.x, c2.x);
      const rawMaxX = Math.max(c0.x, c1.x, c2.x);
      const baseStartX = c2.x;
      const baseEndX = Math.max(baseStartX + 80, rawMaxX + 40);
      const startX = cfg.extendLeft ? 0 : Math.min(rawMinX, baseStartX);
      const endX = cfg.extendRight ? bounding.width : baseEndX;
      const precision = chart.getSymbol()?.pricePrecision ?? 2;

      const levels = computeFibExtensionPrices(
        p0Val,
        p1Val,
        p2Val,
        cfg.fibLevels ?? DEFAULT_FIB_EXT_LEVELS,
        Boolean(cfg.fibReverse),
        Boolean(cfg.fibLogScale) && yAxis?.name === 'logarithm',
      );

      const withY = levels.map((lv) => ({
        ...lv,
        color: fibLevelColor(cfg, lv.color),
        y: yAxis ? yAxis.convertToPixel(lv.price) : c2.y + (c1.y - c0.y) * lv.value,
      }));

      const figures: OverlayFigure[] = [];
      const fillOpacity = fillAlpha(cfg) ?? 0.09;
      if (fillOpacity > 0 && withY.length >= 2) {
        const sorted = [...withY].sort((a, b) => a.value - b.value);
        for (let i = 0; i < sorted.length - 1; i++) {
          const a = sorted[i];
          const b = sorted[i + 1];
          const topY = Math.min(a.y, b.y);
          const height = Math.abs(b.y - a.y);
          if (height < 0.5) continue;
          figures.push({
            type: 'rect',
            attrs: { x: startX, y: topY, width: Math.max(1, endX - startX), height },
            styles: { style: 'fill', color: hexToRgba(b.color, fillOpacity), borderSize: 0 },
          });
        }
      }

      if (cfg.fibShowTrendline !== false) {
        figures.push({
          type: 'line',
          attrs: { coordinates: [c0, c1, c2] },
          styles: fibTrendStyles(cfg),
        });
      }

      const lineSize = cfg.lineWidth ?? 1.25;
      const lineStyle = cfg.lineStyle ?? 'solid';
      const showPrices = cfg.fibShowPrices !== false;
      const showPercents = cfg.fibShowPercents !== false;

      for (const lv of withY) {
        const a = { x: startX, y: lv.y };
        const b = { x: endX, y: lv.y };
        figures.push({
          type: 'line',
          attrs: { coordinates: [a, b] },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lv.color, size: lineSize },
        });
        const parts: string[] = [];
        if (showPercents) parts.push(fibValueText(cfg, lv.value));
        if (showPrices) {
          const formatted = lv.price.toFixed(precision);
          parts.push(parts.length > 0 ? `(${formatted})` : formatted);
        }
        if (parts.length > 0) figures.push(fibLabelFigure(cfg, parts.join(' '), lv.color, a, b));
      }

      return figures;
    },
  });

  // 3. Fib Channel (3-click)
  registerOverlay({
    name: 'fibChannel',
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('fibChannel', overlay.extendData, defaultColor);

      if (coordinates.length === 2) {
        return [
          {
            type: 'line',
            attrs: { coordinates: [coordinates[0], coordinates[1]] },
            styles: { style: 'solid', color: cfg.color || defaultColor, size: cfg.lineWidth ?? 1.25 },
          },
        ];
      }

      const [c0, c1, c2] = coordinates;
      const levels = (cfg.fibLevels ?? DEFAULT_FIB_LEVELS)
        .filter((lv) => lv.enabled)
        .map((lv) => ({ ...lv, color: fibLevelColor(cfg, lv.color) }));
      const fillOpacity = fillAlpha(cfg) ?? 0.09;
      const lineSize = cfg.lineWidth ?? 1.25;
      const lineStyle = cfg.lineStyle ?? 'solid';

      const dx = c1.x - c0.x;
      const dy = c1.y - c0.y;
      let offsetY = c2.y - c0.y;
      let offsetX = 0;
      if (Math.abs(dx) > 1e-6) {
        const k = dy / dx;
        offsetY = c2.y - (c0.y + k * (c2.x - c0.x));
      } else {
        offsetX = c2.x - c0.x;
        offsetY = 0;
      }

      const leftPt = c0.x <= c1.x ? c0 : c1;
      const rightPt = c0.x <= c1.x ? c1 : c0;
      const drawLeftX = cfg.extendLeft ? 0 : leftPt.x;
      const drawRightX = cfg.extendRight ? bounding.width : rightPt.x;

      const makeSpan = (ratio: number): [Point2D, Point2D] => {
        if (Math.abs(dx) > 1e-6) {
          const k = dy / dx;
          const shift = offsetY * ratio;
          return [
            { x: drawLeftX, y: c0.y + k * (drawLeftX - c0.x) + shift },
            { x: drawRightX, y: c0.y + k * (drawRightX - c0.x) + shift },
          ];
        }
        return [
          { x: c0.x + offsetX * ratio, y: c0.y },
          { x: c1.x + offsetX * ratio, y: c1.y },
        ];
      };

      const lines = levels.map((lv) => ({
        lv,
        span: makeSpan(cfg.fibReverse ? 1 - lv.value : lv.value),
      }));

      const figures: OverlayFigure[] = [];
      if (fillOpacity > 0 && lines.length >= 2) {
        for (let i = 0; i < lines.length - 1; i++) {
          const [a0, a1] = lines[i].span;
          const [b0, b1] = lines[i + 1].span;
          figures.push({
            type: 'polygon',
            ignoreEvent: true,
            attrs: { coordinates: [a0, a1, b1, b0] },
            styles: {
              style: 'fill',
              color: hexToRgba(lines[i + 1].lv.color, fillOpacity),
              borderSize: 0,
            },
          });
        }
      }

      for (const { lv, span } of lines) {
        figures.push({
          type: 'line',
          attrs: { coordinates: span },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lv.color, size: lineSize },
        });
        if (cfg.fibShowPercents !== false) {
          figures.push(fibLabelFigure(cfg, fibValueText(cfg, lv.value), lv.color, span[0], span[1]));
        }
      }

      return figures;
    },
  });

  // 4. Fib Time Zone (2-click)
  registerOverlay({
    name: 'fibTimeZone',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay, xAxis }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('fibTimeZone', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.25;
      const lineStyle = cfg.lineStyle ?? 'solid';

      const dataList = chart.getDataList();
      const idx0 = resolvePointDataIndex(overlay.points[0], c0, xAxis, dataList);
      const idx1 = resolvePointDataIndex(overlay.points[1], c1, xAxis, dataList);
      const barStep = idx1 - idx0;
      const pxStep = c1.x - c0.x;
      const useBars = Math.abs(barStep) >= 1 && Boolean(xAxis);

      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: { coordinates: [c0, c1] },
          styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.5), size: 1 },
        },
      ];

      for (const fib of FIB_TIMEZONE_SEQ) {
        const x = useBars
          ? xAxis!.convertToPixel(idx0 + fib * barStep)
          : c0.x + fib * pxStep;
        if (!Number.isFinite(x) || x < -40 || x > bounding.width + 40) continue;
        figures.push({
          type: 'line',
          attrs: {
            coordinates: [
              { x, y: 0 },
              { x, y: bounding.height },
            ],
          },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        });
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: {
            x: x + 3,
            y: 12,
            text: String(fib),
            align: 'left',
            baseline: 'top',
          },
          styles: {
            style: 'fill',
            color: lineColor,
            backgroundColor: 'transparent',
            borderSize: 0,
            size: 10.5,
          },
        });
      }

      if (cfg.text) {
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: { x: c0.x + 6, y: bounding.height - 14, text: cfg.text, align: 'left', baseline: 'bottom' },
          styles: { style: 'fill', color: lineColor, backgroundColor: 'transparent', borderSize: 0, size: 11 },
        });
      }

      return figures;
    },
  });

  // 5. Fib Speed Resistance Fan (2-click)
  registerOverlay({
    name: 'fibSpeedFan',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('fibSpeedFan', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.2;
      const lineStyle = cfg.lineStyle ?? 'solid';
      const fillOpacity = fillAlpha(cfg) ?? 0.08;

      const left = Math.min(c0.x, c1.x);
      const top = Math.min(c0.y, c1.y);
      const width = Math.abs(c1.x - c0.x);
      const height = Math.abs(c1.y - c0.y);

      const figures: OverlayFigure[] = [
        {
          type: 'rect',
          attrs: { x: left, y: top, width: Math.max(1, width), height: Math.max(1, height) },
          styles: {
            style: fillOpacity > 0 ? 'stroke_fill' : 'stroke',
            color: hexToRgba(lineColor, fillOpacity),
            borderColor: hexToRgba(lineColor, 0.55),
            borderSize: 1,
            borderStyle: 'dashed',
            borderDashedValue: [3, 3],
          },
        },
        {
          type: 'line',
          attrs: { coordinates: [c0, c1] },
          styles: { style: 'dashed', dashedValue: [4, 4], color: hexToRgba(lineColor, 0.7), size: 1 },
        },
      ];

      for (const ratio of FIB_FAN_RATIOS) {
        const ptV: Point2D = { x: c1.x, y: c0.y + (c1.y - c0.y) * ratio };
        const endV = clipRayToBounding(c0, ptV, bounding) ?? ptV;
        figures.push({
          type: 'line',
          attrs: { coordinates: [c0, endV] },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        });
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: { x: ptV.x + 4, y: ptV.y, text: String(ratio), align: 'left', baseline: 'middle' },
          styles: { style: 'fill', color: lineColor, backgroundColor: 'transparent', borderSize: 0, size: 10 },
        });

        if (ratio < 1) {
          const ptH: Point2D = { x: c0.x + (c1.x - c0.x) * ratio, y: c1.y };
          const endH = clipRayToBounding(c0, ptH, bounding) ?? ptH;
          figures.push({
            type: 'line',
            attrs: { coordinates: [c0, endH] },
            styles: { style: lineStyle, dashedValue: [4, 4], color: hexToRgba(lineColor, 0.8), size: lineSize },
          });
          figures.push({
            type: 'text',
            ignoreEvent: true,
            attrs: { x: ptH.x, y: ptH.y + 4, text: String(ratio), align: 'center', baseline: 'top' },
            styles: { style: 'fill', color: lineColor, backgroundColor: 'transparent', borderSize: 0, size: 10 },
          });
        }
      }

      return figures;
    },
  });

  // 6. Trend-Based Fib Time (3-click)
  registerOverlay({
    name: 'fibTrendTime',
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay, xAxis }) => {
      if (coordinates.length < 2) return [];
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('fibTrendTime', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.2;
      const lineStyle = cfg.lineStyle ?? 'solid';

      if (coordinates.length === 2) {
        return [
          {
            type: 'line',
            attrs: { coordinates: [coordinates[0], coordinates[1]] },
            styles: { style: 'dashed', dashedValue: [4, 4], color: lineColor, size: 1 },
          },
        ];
      }

      const [c0, c1, c2] = coordinates;
      const dataList = chart.getDataList();
      const idx0 = resolvePointDataIndex(overlay.points[0], c0, xAxis, dataList);
      const idx1 = resolvePointDataIndex(overlay.points[1], c1, xAxis, dataList);
      const idx2 = resolvePointDataIndex(overlay.points[2], c2, xAxis, dataList);
      const barSpan = idx1 - idx0;
      const pxSpan = c1.x - c0.x;
      const useBars = Math.abs(barSpan) >= 1 && Boolean(xAxis);

      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: { coordinates: [c0, c1, c2] },
          styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.55), size: 1 },
        },
      ];

      for (const ratio of FIB_TREND_TIME_RATIOS) {
        const x = useBars
          ? xAxis!.convertToPixel(idx2 + ratio * barSpan)
          : c2.x + ratio * pxSpan;
        if (!Number.isFinite(x) || x < -40 || x > bounding.width + 40) continue;
        figures.push({
          type: 'line',
          attrs: {
            coordinates: [
              { x, y: 0 },
              { x, y: bounding.height },
            ],
          },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        });
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: { x: x + 3, y: 12, text: String(ratio), align: 'left', baseline: 'top' },
          styles: { style: 'fill', color: lineColor, backgroundColor: 'transparent', borderSize: 0, size: 10 },
        });
      }

      return figures;
    },
  });

  // 7. Fib Circles (2-click)
  registerOverlay({
    name: 'fibCircles',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('fibCircles', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.2;
      const lineStyle = cfg.lineStyle ?? 'solid';
      const fillOpacity = fillAlpha(cfg) ?? 0.06;

      const baseR = Math.hypot(c1.x - c0.x, c1.y - c0.y);
      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: { coordinates: [c0, c1] },
          styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.7), size: 1 },
        },
      ];

      for (const item of FIB_CIRCLE_RATIOS) {
        const r = baseR * item.r;
        if (!Number.isFinite(r) || r < 1 || r > 4000) continue;
        figures.push({
          type: 'circle',
          attrs: { x: c0.x, y: c0.y, r },
          styles: {
            style: fillOpacity > 0 ? 'stroke_fill' : 'stroke',
            color: hexToRgba(item.color, fillOpacity * 0.4),
            borderColor: item.color,
            borderSize: lineSize,
            borderStyle: lineStyle,
            borderDashedValue: [4, 4],
          },
        });
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: { x: c0.x, y: c0.y - r - 2, text: String(item.r), align: 'center', baseline: 'bottom' },
          styles: { style: 'fill', color: item.color, backgroundColor: 'transparent', borderSize: 0, size: 10 },
        });
      }

      return figures;
    },
  });

  // 8. Fib Spiral (2-click)
  registerOverlay({
    name: 'fibSpiral',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('fibSpiral', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.4;
      const lineStyle = cfg.lineStyle ?? 'solid';

      const pts = sampleFibSpiralPoints(c0, c1, 2.5, 160);
      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: { coordinates: [c0, c1] },
          styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.55), size: 1 },
        },
      ];
      if (pts.length >= 2) {
        figures.push({
          type: 'line',
          attrs: { coordinates: pts },
          styles: {
            style: lineStyle,
            dashedValue: [4, 4],
            color: lineColor,
            size: lineSize,
            smooth: true,
          },
        });
      }
      if (cfg.text) {
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: { x: c0.x + 8, y: c0.y - 8, text: cfg.text, align: 'left', baseline: 'bottom' },
          styles: { style: 'fill', color: lineColor, backgroundColor: 'transparent', borderSize: 0, size: 11 },
        });
      }
      return figures;
    },
  });

  // 9. Fib Speed Resistance Arcs (2-click)
  registerOverlay({
    name: 'fibSpeedArcs',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('fibSpeedArcs', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.25;
      const lineStyle = cfg.lineStyle ?? 'solid';

      const baseR = Math.hypot(c1.x - c0.x, c1.y - c0.y);
      const dirToStart = Math.atan2(c0.y - c1.y, c0.x - c1.x);
      const startAngle = dirToStart - Math.PI / 2;
      const endAngle = dirToStart + Math.PI / 2;

      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: { coordinates: [c0, c1] },
          styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.65), size: 1 },
        },
      ];

      for (const item of FIB_CIRCLE_RATIOS) {
        const r = baseR * item.r;
        if (!Number.isFinite(r) || r < 1 || r > 4000) continue;
        figures.push({
          type: 'arc',
          attrs: { x: c1.x, y: c1.y, r, startAngle, endAngle },
          styles: { style: lineStyle, dashedValue: [4, 4], color: item.color, size: lineSize },
        });
        const labelX = c1.x + r * Math.cos(dirToStart);
        const labelY = c1.y + r * Math.sin(dirToStart);
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: { x: labelX, y: labelY - 2, text: String(item.r), align: 'center', baseline: 'bottom' },
          styles: { style: 'fill', color: item.color, backgroundColor: 'transparent', borderSize: 0, size: 10 },
        });
      }
      return figures;
    },
  });

  // 10. Fib Wedge (3-click)
  registerOverlay({
    name: 'fibWedge',
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('fibWedge', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.2;
      const lineStyle = cfg.lineStyle ?? 'solid';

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
      const a1 = Math.atan2(c1.y - c0.y, c1.x - c0.x);
      const a2 = Math.atan2(c2.y - c0.y, c2.x - c0.x);
      let diff = a2 - a1;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const startAngle = diff >= 0 ? a1 : a2;
      const endAngle = diff >= 0 ? a2 : a1;
      const maxR = Math.max(Math.hypot(c1.x - c0.x, c1.y - c0.y), Math.hypot(c2.x - c0.x, c2.y - c0.y));

      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: { coordinates: [c0, c1] },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
        {
          type: 'line',
          attrs: { coordinates: [c0, c2] },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
      ];

      for (const frac of [0.25, 0.5, 0.75]) {
        const ang = a1 + diff * frac;
        figures.push({
          type: 'line',
          ignoreEvent: true,
          attrs: {
            coordinates: [c0, { x: c0.x + maxR * Math.cos(ang), y: c0.y + maxR * Math.sin(ang) }],
          },
          styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.5), size: 1 },
        });
      }

      for (const ratio of [0.236, 0.382, 0.5, 0.618, 0.786, 1]) {
        const r = maxR * ratio;
        if (!Number.isFinite(r) || r < 2 || r > 4000) continue;
        figures.push({
          type: 'arc',
          attrs: { x: c0.x, y: c0.y, r, startAngle, endAngle },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        });
        const midAng = (startAngle + endAngle) / 2;
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: {
            x: c0.x + r * Math.cos(midAng),
            y: c0.y + r * Math.sin(midAng),
            text: String(ratio),
            align: 'center',
            baseline: 'bottom',
          },
          styles: { style: 'fill', color: lineColor, backgroundColor: 'transparent', borderSize: 0, size: 10 },
        });
      }

      return figures;
    },
  });

  // 11. Pitchfan (3-click)
  registerOverlay({
    name: 'pitchfan',
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('pitchfan', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.2;
      const lineStyle = cfg.lineStyle ?? 'solid';
      const fillOpacity = fillAlpha(cfg) ?? 0.08;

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
      const end1 = clipRayToBounding(c0, c1, bounding) ?? c1;
      const end2 = clipRayToBounding(c0, c2, bounding) ?? c2;

      const figures: OverlayFigure[] = [];
      if (fillOpacity > 0) {
        figures.push({
          type: 'polygon',
          ignoreEvent: true,
          attrs: { coordinates: [c0, end1, end2] },
          styles: { style: 'fill', color: hexToRgba(lineColor, fillOpacity), borderSize: 0 },
        });
      }

      figures.push({
        type: 'line',
        attrs: { coordinates: [c1, c2] },
        styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.6), size: 1 },
      });

      for (const ratio of [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1]) {
        const pt: Point2D = {
          x: c1.x + (c2.x - c1.x) * ratio,
          y: c1.y + (c2.y - c1.y) * ratio,
        };
        const end = clipRayToBounding(c0, pt, bounding) ?? pt;
        const isOuter = ratio === 0 || ratio === 1 || ratio === 0.5;
        figures.push({
          type: 'line',
          attrs: { coordinates: [c0, end] },
          styles: {
            style: isOuter ? lineStyle : 'dashed',
            dashedValue: [4, 4],
            color: isOuter ? lineColor : hexToRgba(lineColor, 0.75),
            size: isOuter ? lineSize : 1,
          },
        });
      }

      return figures;
    },
  });

  // 12. Gann Box (2-click)
  registerOverlay({
    name: 'gannBox',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('gannBox', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.15;
      const fillOpacity = fillAlpha(cfg) ?? 0.09;

      const x0 = Math.min(c0.x, c1.x);
      const y0 = Math.min(c0.y, c1.y);
      const w = Math.max(1, Math.abs(c1.x - c0.x));
      const h = Math.max(1, Math.abs(c1.y - c0.y));

      const figures: OverlayFigure[] = [
        {
          type: 'rect',
          attrs: { x: x0, y: y0, width: w, height: h },
          styles: {
            style: fillOpacity > 0 ? 'stroke_fill' : 'stroke',
            color: hexToRgba(lineColor, fillOpacity),
            borderColor: lineColor,
            borderSize: lineSize,
          },
        },
      ];

      const reverse = Boolean(cfg.gannReverse);
      const gridStyle = (r: number) =>
        ({
          style: r === 0.5 ? 'solid' : 'dashed',
          dashedValue: [3, 3],
          color: hexToRgba(lineColor, 0.65),
          size: 1,
        }) as const;
      const labelStyle = {
        style: 'fill',
        color: lineColor,
        backgroundColor: 'transparent',
        borderSize: 0,
        size: 11,
      } as const;
      for (const r of GANN_GRID_RATIOS) {
        // Price levels: 0 at the bottom (top when reversed). Time levels: 0 at the left (right).
        const gy = y0 + h * (reverse ? r : 1 - r);
        const gx = x0 + w * (reverse ? 1 - r : r);
        if (cfg.gannShowPrice !== false) {
          if (r > 0 && r < 1) {
            figures.push({
              type: 'line',
              ignoreEvent: true,
              attrs: { coordinates: [{ x: x0, y: gy }, { x: x0 + w, y: gy }] },
              styles: gridStyle(r),
            });
          }
          if (cfg.gannShowLabels !== false) {
            figures.push({
              type: 'text',
              ignoreEvent: true,
              attrs: { x: x0 - 4, y: gy, text: String(r), align: 'right', baseline: 'middle' },
              styles: labelStyle,
            });
          }
        }
        if (cfg.gannShowTime !== false) {
          if (r > 0 && r < 1) {
            figures.push({
              type: 'line',
              ignoreEvent: true,
              attrs: { coordinates: [{ x: gx, y: y0 }, { x: gx, y: y0 + h }] },
              styles: gridStyle(r),
            });
          }
          if (cfg.gannShowLabels !== false) {
            figures.push({
              type: 'text',
              ignoreEvent: true,
              attrs: { x: gx, y: y0 + h + 4, text: String(r), align: 'center', baseline: 'top' },
              styles: labelStyle,
            });
          }
        }
      }

      // Diagonals
      figures.push(
        {
          type: 'line',
          ignoreEvent: true,
          attrs: {
            coordinates: [
              { x: x0, y: y0 },
              { x: x0 + w, y: y0 + h },
            ],
          },
          styles: { style: 'dashed', dashedValue: [4, 4], color: hexToRgba(lineColor, 0.8), size: 1 },
        },
        {
          type: 'line',
          ignoreEvent: true,
          attrs: {
            coordinates: [
              { x: x0, y: y0 + h },
              { x: x0 + w, y: y0 },
            ],
          },
          styles: { style: 'dashed', dashedValue: [4, 4], color: hexToRgba(lineColor, 0.8), size: 1 },
        },
      );

      return figures;
    },
  });

  // 13 & 14. Gann Square Fixed (equal pixel side) & Gann Square (rect)
  const registerGannSquareVariant = (name: 'gannSquareFixed' | 'gannSquare', fixedSquare: boolean) => {
    registerOverlay({
      name,
      totalStep: 3,
      needDefaultPointFigure: true,
      needDefaultXAxisFigure: true,
      needDefaultYAxisFigure: true,
      createPointFigures: ({ chart, coordinates, overlay }) => {
        if (coordinates.length < 2) return [];
        const [c0, c1] = coordinates;
        const defaultColor =
          overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
        const cfg = normalizeDrawingConfig(name, overlay.extendData, defaultColor);
        const lineColor = cfg.color || defaultColor;
        const lineSize = cfg.lineWidth ?? 1.15;
        const fillOpacity = fillAlpha(cfg) ?? 0.08;

        const rawW = Math.abs(c1.x - c0.x);
        const rawH = Math.abs(c1.y - c0.y);
        const side = Math.max(10, rawW, rawH);
        const w = fixedSquare ? side : Math.max(4, rawW);
        const h = fixedSquare ? side : Math.max(4, rawH);
        const x0 = c1.x >= c0.x ? c0.x : c0.x - w;
        const y0 = c1.y >= c0.y ? c0.y : c0.y - h;

        const figures: OverlayFigure[] = [
          {
            type: 'rect',
            attrs: { x: x0, y: y0, width: w, height: h },
            styles: {
              style: fillOpacity > 0 ? 'stroke_fill' : 'stroke',
              color: hexToRgba(lineColor, fillOpacity),
              borderColor: lineColor,
              borderSize: lineSize,
            },
          },
        ];

        for (const f of [0.25, 0.5, 0.75]) {
          figures.push(
            {
              type: 'line',
              ignoreEvent: true,
              attrs: { coordinates: [{ x: x0, y: y0 + h * f }, { x: x0 + w, y: y0 + h * f }] },
              styles: { style: f === 0.5 ? 'solid' : 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.55), size: 1 },
            },
            {
              type: 'line',
              ignoreEvent: true,
              attrs: { coordinates: [{ x: x0 + w * f, y: y0 }, { x: x0 + w * f, y: y0 + h }] },
              styles: { style: f === 0.5 ? 'solid' : 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.55), size: 1 },
            },
          );
        }

        // Corner fans & diagonals
        const bl = { x: x0, y: y0 + h };
        const tl = { x: x0, y: y0 };
        const tr = { x: x0 + w, y: y0 };
        const br = { x: x0 + w, y: y0 + h };
        figures.push(
          { type: 'line', ignoreEvent: true, attrs: { coordinates: [bl, tr] }, styles: { style: 'solid', color: hexToRgba(lineColor, 0.8), size: 1 } },
          { type: 'line', ignoreEvent: true, attrs: { coordinates: [tl, br] }, styles: { style: 'solid', color: hexToRgba(lineColor, 0.8), size: 1 } },
          { type: 'line', ignoreEvent: true, attrs: { coordinates: [bl, { x: x0 + w * 0.5, y: y0 }] }, styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.55), size: 1 } },
          { type: 'line', ignoreEvent: true, attrs: { coordinates: [bl, { x: x0 + w, y: y0 + h * 0.5 }] }, styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.55), size: 1 } },
        );

        const r = Math.min(w, h) / 2;
        if (Number.isFinite(r) && r >= 2) {
          figures.push({
            type: 'arc',
            ignoreEvent: true,
            attrs: { x: x0 + w / 2, y: y0 + h / 2, r, startAngle: 0, endAngle: Math.PI * 2 },
            styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.55), size: 1 },
          });
        }

        return figures;
      },
    });
  };
  registerGannSquareVariant('gannSquareFixed', true);
  registerGannSquareVariant('gannSquare', false);

  // 15. Gann Fan (2-click)
  registerOverlay({
    name: 'gannFan',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('gannFan', overlay.extendData, defaultColor);
      const lineSize = cfg.lineWidth ?? 1.2;
      const lineStyle = cfg.lineStyle ?? 'solid';
      const fillOpacity = fillAlpha(cfg) ?? 0.06;

      const dx = c1.x - c0.x;
      const dy = c1.y - c0.y;
      if (Math.hypot(dx, dy) < 1e-6) return [];

      const rays: Array<{ label: string; color: string; end: Point2D }> = [];
      for (const spec of GANN_FAN_SPECS) {
        const through: Point2D = {
          x: c0.x + dx,
          y: c0.y + dy * spec.ratio,
        };
        const end = clipRayToBounding(c0, through, bounding) ?? through;
        rays.push({ label: spec.label, color: spec.color, end });
      }

      const figures: OverlayFigure[] = [];
      if (fillOpacity > 0) {
        for (let i = 0; i < rays.length - 1; i++) {
          figures.push({
            type: 'polygon',
            ignoreEvent: true,
            attrs: { coordinates: [c0, rays[i].end, rays[i + 1].end] },
            styles: { style: 'fill', color: hexToRgba(rays[i].color, fillOpacity), borderSize: 0 },
          });
        }
      }

      for (const ray of rays) {
        figures.push({
          type: 'line',
          attrs: { coordinates: [c0, ray.end] },
          styles: { style: lineStyle, dashedValue: [4, 4], color: ray.color, size: lineSize },
        });
        const labelX = c0.x + (ray.end.x - c0.x) * 0.72;
        const labelY = c0.y + (ray.end.y - c0.y) * 0.72;
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: { x: labelX, y: labelY - 3, text: ray.label, align: 'center', baseline: 'bottom' },
          styles: { style: 'fill', color: ray.color, backgroundColor: 'transparent', borderSize: 0, size: 10 },
        });
      }

      return figures;
    },
  });
}
