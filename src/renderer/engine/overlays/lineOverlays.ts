import type { OverlayFigure } from 'klinecharts';
import { registerOverlay } from './registerDrawingOverlay.js';
import { fillAlpha, normalizeDrawingConfig } from '../drawingConfig.js';
import {
  clipLineToBounding,
  clipRayToBounding,
  computeLinearRegression,
  computePitchforkLines,
  computeTrendAngleDeg,
  hexToRgba,
  resolvePointDataIndex,
  type PitchforkVariant,
  type Point2D,
} from './overlayMath.js';

function getLineBaseColor(
  overlayColor: unknown,
  chartColor: unknown,
  fallback = '#5e8bff',
): string {
  if (typeof overlayColor === 'string' && overlayColor) return overlayColor;
  if (typeof chartColor === 'string' && chartColor) return chartColor;
  return fallback;
}

function makeTextLabel(
  x: number,
  y: number,
  text: string,
  color: string,
  align: CanvasTextAlign = 'left',
  baseline: CanvasTextBaseline = 'bottom',
): OverlayFigure {
  return {
    type: 'text',
    ignoreEvent: true,
    attrs: { x, y, text, align, baseline },
    styles: {
      style: 'fill',
      color,
      backgroundColor: 'transparent',
      borderSize: 0,
      size: 11,
    },
  };
}

function makeBadgeLabel(
  x: number,
  y: number,
  text: string,
  bgColor: string,
  align: CanvasTextAlign = 'center',
  baseline: CanvasTextBaseline = 'bottom',
): OverlayFigure {
  return {
    type: 'text',
    ignoreEvent: true,
    attrs: { x, y, text, align, baseline },
    styles: {
      style: 'fill',
      color: '#ffffff',
      backgroundColor: bgColor,
      borderRadius: 4,
      size: 11,
      paddingLeft: 6,
      paddingRight: 6,
      paddingTop: 2,
      paddingBottom: 2,
    },
  };
}

function registerBoundedChannelOverlay(
  name: 'parallelStraightLine' | 'priceChannelLine',
): void {
  registerOverlay({
    name,
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const defaultColor = getLineBaseColor(
        overlay.styles?.line?.color,
        chart.getStyles()?.overlay?.line?.color,
      );
      const cfg = normalizeDrawingConfig(name, overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';

      if (coordinates.length === 2) {
        return [
          {
            type: 'line',
            attrs: { coordinates: [coordinates[0], coordinates[1]] },
            styles: {
              style: lineStyle,
              dashedValue: [4, 4],
              color: lineColor,
              size: lineSize,
            },
          },
        ];
      }

      const [c0, c1, c2] = coordinates;
      let pA: Point2D;
      let pB: Point2D;
      let pC: Point2D;
      let pD: Point2D;
      let mA: Point2D;
      let mB: Point2D;

      if (Math.abs(c1.x - c0.x) > 1e-6) {
        const k = (c1.y - c0.y) / (c1.x - c0.x);
        const dy = c2.y - (c0.y + k * (c2.x - c0.x));
        const leftPt = c0.x <= c1.x ? c0 : c1;
        const rightPt = c0.x <= c1.x ? c1 : c0;
        const drawLeftX = cfg.extendLeft ? 0 : leftPt.x;
        const drawRightX = cfg.extendRight ? bounding.width : rightPt.x;
        const yA = c0.y + k * (drawLeftX - c0.x);
        const yB = c0.y + k * (drawRightX - c0.x);
        pA = { x: drawLeftX, y: yA };
        pB = { x: drawRightX, y: yB };
        pC = { x: drawRightX, y: yB + dy };
        pD = { x: drawLeftX, y: yA + dy };
        mA = { x: drawLeftX, y: yA + dy / 2 };
        mB = { x: drawRightX, y: yB + dy / 2 };
      } else {
        const dx = c2.x - c0.x;
        pA = { x: c0.x, y: c0.y };
        pB = { x: c1.x, y: c1.y };
        pC = { x: c1.x + dx, y: c1.y };
        pD = { x: c0.x + dx, y: c0.y };
        mA = { x: c0.x + dx / 2, y: c0.y };
        mB = { x: c1.x + dx / 2, y: c1.y };
      }

      const figures: OverlayFigure[] = [];
      const fillOpacity = fillAlpha(cfg) ?? 0.13;
      if (fillOpacity > 0) {
        figures.push({
          type: 'polygon',
          attrs: { coordinates: [pA, pB, pC, pD] },
          styles: {
            style: 'fill',
            color: hexToRgba(lineColor, fillOpacity),
            borderSize: 0,
          },
        });
      }

      figures.push(
        {
          type: 'line',
          attrs: { coordinates: [pA, pB] },
          styles: {
            style: lineStyle,
            dashedValue: [4, 4],
            color: lineColor,
            size: lineSize,
          },
        },
        {
          type: 'line',
          attrs: { coordinates: [pD, pC] },
          styles: {
            style: lineStyle,
            dashedValue: [4, 4],
            color: lineColor,
            size: lineSize,
          },
        },
      );

      if (cfg.showMidline) {
        figures.push({
          type: 'line',
          ignoreEvent: true,
          attrs: { coordinates: [mA, mB] },
          styles: {
            style: 'dashed',
            dashedValue: [4, 4],
            color: hexToRgba(lineColor, 0.65),
            size: Math.max(1, lineSize * 0.8),
          },
        });
      }

      if (cfg.text) {
        figures.push(makeTextLabel(pA.x + 8, Math.min(pA.y, pD.y) - 4, cfg.text, lineColor));
      }

      return figures;
    },
  });
}

function registerPitchforkVariant(
  name: 'pitchfork' | 'schiffPitchfork' | 'modifiedSchiffPitchfork' | 'insidePitchfork',
  variant: PitchforkVariant,
): void {
  registerOverlay({
    name,
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const defaultColor = getLineBaseColor(
        overlay.styles?.line?.color,
        chart.getStyles()?.overlay?.line?.color,
      );
      const cfg = normalizeDrawingConfig(name, overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';

      if (coordinates.length === 2) {
        return [
          {
            type: 'line',
            attrs: { coordinates: [coordinates[0], coordinates[1]] },
            styles: {
              style: lineStyle,
              dashedValue: [4, 4],
              color: lineColor,
              size: lineSize,
            },
          },
        ];
      }

      const [c0, c1, c2] = coordinates;
      const { origin, medianThrough, upperAnchor, lowerAnchor } = computePitchforkLines(
        c0,
        c1,
        c2,
        variant,
      );

      const dirX = medianThrough.x - origin.x;
      const dirY = medianThrough.y - origin.y;
      if (Math.hypot(dirX, dirY) < 1e-6) {
        return [
          {
            type: 'line',
            attrs: { coordinates: [c1, c2] },
            styles: { style: lineStyle, color: lineColor, size: lineSize },
          },
        ];
      }

      const medEnd = clipRayToBounding(origin, medianThrough, bounding) ?? medianThrough;
      const upEnd =
        clipRayToBounding(
          upperAnchor,
          { x: upperAnchor.x + dirX, y: upperAnchor.y + dirY },
          bounding,
        ) ?? upperAnchor;
      const lowEnd =
        clipRayToBounding(
          lowerAnchor,
          { x: lowerAnchor.x + dirX, y: lowerAnchor.y + dirY },
          bounding,
        ) ?? lowerAnchor;

      const figures: OverlayFigure[] = [];
      const fillOpacity = fillAlpha(cfg) ?? 0.08;
      if (fillOpacity > 0) {
        figures.push({
          type: 'polygon',
          ignoreEvent: true,
          attrs: { coordinates: [upperAnchor, upEnd, lowEnd, lowerAnchor] },
          styles: {
            style: 'fill',
            color: hexToRgba(lineColor, fillOpacity),
            borderSize: 0,
          },
        });
      }

      // Handle segment from c1 to c2 and origin stub
      figures.push(
        {
          type: 'line',
          attrs: { coordinates: [upperAnchor, lowerAnchor] },
          styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.55), size: 1 },
        },
        {
          type: 'line',
          attrs: { coordinates: [origin, medEnd] },
          styles: {
            style: cfg.medianStyle ?? lineStyle,
            dashedValue: [4, 4],
            color: cfg.medianColor || lineColor,
            size: cfg.medianWidth ?? lineSize,
          },
        },
        {
          type: 'line',
          attrs: { coordinates: [upperAnchor, upEnd] },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
        {
          type: 'line',
          attrs: { coordinates: [lowerAnchor, lowEnd] },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
      );

      if (cfg.showMidline) {
        for (const frac of [0.25, 0.75]) {
          const anchor = {
            x: upperAnchor.x + (lowerAnchor.x - upperAnchor.x) * frac,
            y: upperAnchor.y + (lowerAnchor.y - upperAnchor.y) * frac,
          };
          const end =
            clipRayToBounding(anchor, { x: anchor.x + dirX, y: anchor.y + dirY }, bounding) ??
            anchor;
          figures.push({
            type: 'line',
            ignoreEvent: true,
            attrs: { coordinates: [anchor, end] },
            styles: {
              style: 'dashed',
              dashedValue: [4, 4],
              color: hexToRgba(lineColor, 0.55),
              size: 1,
            },
          });
        }
      }

      if (cfg.text) {
        figures.push(makeTextLabel(origin.x + 6, origin.y - 6, cfg.text, lineColor));
      }
      return figures;
    },
  });
}

export function registerLineOverlays(): void {
  // Segment (supports extendLeft / extendRight + text)
  registerOverlay({
    name: 'segment',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor = getLineBaseColor(
        overlay.styles?.line?.color,
        chart.getStyles()?.overlay?.line?.color,
      );
      const cfg = normalizeDrawingConfig('segment', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';

      let start = c0;
      let end = c1;
      if (cfg.extendLeft && cfg.extendRight) {
        const clipped = clipLineToBounding(c0, c1, bounding);
        if (clipped) [start, end] = clipped;
      } else if (cfg.extendRight) {
        end = clipRayToBounding(c0, c1, bounding) ?? c1;
      } else if (cfg.extendLeft) {
        start = clipRayToBounding(c1, c0, bounding) ?? c0;
      }

      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: { coordinates: [start, end] },
          styles: {
            style: lineStyle,
            dashedValue: [4, 4],
            color: lineColor,
            size: lineSize,
          },
        },
      ];
      if (cfg.text) {
        figures.push(makeTextLabel((c0.x + c1.x) / 2, (c0.y + c1.y) / 2 - 6, cfg.text, lineColor, 'center'));
      }
      return figures;
    },
  });

  // Ray Line
  registerOverlay({
    name: 'rayLine',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor = getLineBaseColor(
        overlay.styles?.line?.color,
        chart.getStyles()?.overlay?.line?.color,
      );
      const cfg = normalizeDrawingConfig('rayLine', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';
      const end = clipRayToBounding(c0, c1, bounding) ?? c1;
      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: { coordinates: [c0, end] },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
      ];
      if (cfg.text) {
        figures.push(makeTextLabel(c0.x + 8, c0.y - 6, cfg.text, lineColor));
      }
      return figures;
    },
  });

  // Straight / Extended Line
  registerOverlay({
    name: 'straightLine',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor = getLineBaseColor(
        overlay.styles?.line?.color,
        chart.getStyles()?.overlay?.line?.color,
      );
      const cfg = normalizeDrawingConfig('straightLine', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';
      const clipped = clipLineToBounding(c0, c1, bounding);
      const coords = clipped ?? [c0, c1];
      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: { coordinates: coords },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
      ];
      if (cfg.text) {
        figures.push(makeTextLabel((c0.x + c1.x) / 2, (c0.y + c1.y) / 2 - 6, cfg.text, lineColor, 'center'));
      }
      return figures;
    },
  });

  // Info Line
  registerOverlay({
    name: 'infoLine',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay, xAxis }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor = getLineBaseColor(
        overlay.styles?.line?.color,
        chart.getStyles()?.overlay?.line?.color,
      );
      const cfg = normalizeDrawingConfig('infoLine', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';

      const v0 = overlay.points[0]?.value ?? 0;
      const v1 = overlay.points[1]?.value ?? 0;
      const diff = v1 - v0;
      const pct = Math.abs(v0) > 1e-12 ? (diff / v0) * 100 : 0;
      const dataList = chart.getDataList();
      const idx0 = resolvePointDataIndex(overlay.points[0], c0, xAxis, dataList);
      const idx1 = resolvePointDataIndex(overlay.points[1], c1, xAxis, dataList);
      const bars = Math.abs(idx1 - idx0);
      const angle = computeTrendAngleDeg(c0, c1);
      const precision = chart.getSymbol()?.pricePrecision ?? 2;
      const sign = diff >= 0 ? '+' : '';
      const infoText = `${sign}${diff.toFixed(precision)} (${sign}${pct.toFixed(2)}%) · ${bars}根 · ${angle.toFixed(1)}°${cfg.text ? ` · ${cfg.text}` : ''}`;

      return [
        {
          type: 'line',
          attrs: { coordinates: [c0, c1] },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
        makeBadgeLabel(
          (c0.x + c1.x) / 2,
          Math.min(c0.y, c1.y) - 8,
          infoText,
          hexToRgba(lineColor, 0.9),
        ),
      ];
    },
  });

  // Trend Angle
  registerOverlay({
    name: 'trendAngle',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor = getLineBaseColor(
        overlay.styles?.line?.color,
        chart.getStyles()?.overlay?.line?.color,
      );
      const cfg = normalizeDrawingConfig('trendAngle', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';

      const dist = Math.hypot(c1.x - c0.x, c1.y - c0.y);
      const refLen = Math.max(40, Math.min(120, dist));
      const dirSign = c1.x >= c0.x ? 1 : -1;
      const angleDeg = computeTrendAngleDeg(c0, c1);

      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: { coordinates: [c0, c1] },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
        {
          type: 'line',
          ignoreEvent: true,
          attrs: {
            coordinates: [c0, { x: c0.x + dirSign * refLen, y: c0.y }],
          },
          styles: {
            style: 'dashed',
            dashedValue: [3, 3],
            color: hexToRgba(lineColor, 0.65),
            size: 1,
          },
        },
      ];

      const arcR = Math.min(34, dist * 0.55);
      if (Number.isFinite(arcR) && arcR >= 2) {
        const lineAngle = Math.atan2(c1.y - c0.y, c1.x - c0.x);
        const baseAngle = dirSign > 0 ? 0 : Math.PI;
        let diffAngle = lineAngle - baseAngle;
        while (diffAngle > Math.PI) diffAngle -= Math.PI * 2;
        while (diffAngle < -Math.PI) diffAngle += Math.PI * 2;
        const startAngle = diffAngle >= 0 ? baseAngle : lineAngle;
        const endAngle = diffAngle >= 0 ? lineAngle : baseAngle;
        figures.push({
          type: 'arc',
          ignoreEvent: true,
          attrs: {
            x: c0.x,
            y: c0.y,
            r: arcR,
            startAngle,
            endAngle,
          },
          styles: {
            style: 'solid',
            color: hexToRgba(lineColor, 0.8),
            size: 1.2,
          },
        });
      }

      const labelText = `${angleDeg >= 0 ? '+' : ''}${angleDeg.toFixed(1)}°${cfg.text ? ` · ${cfg.text}` : ''}`;
      figures.push(
        makeBadgeLabel(
          c0.x + dirSign * (arcR + 28),
          c0.y - 6,
          labelText,
          hexToRgba(lineColor, 0.88),
        ),
      );

      return figures;
    },
  });

  // 1-click right-extending horizontal ray
  registerOverlay({
    name: 'horizontalRayLine',
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length === 0) return [];
      const [c0] = coordinates;
      const defaultColor = getLineBaseColor(
        overlay.styles?.line?.color,
        chart.getStyles()?.overlay?.line?.color,
      );
      const cfg = normalizeDrawingConfig('horizontalRayLine', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';
      const startX = cfg.extendLeft ? 0 : c0.x;
      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: {
            coordinates: [
              { x: startX, y: c0.y },
              { x: bounding.width, y: c0.y },
            ],
          },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
      ];
      if (cfg.text) {
        figures.push(makeTextLabel(startX + 6, c0.y - 4, cfg.text, lineColor));
      }
      return figures;
    },
  });

  // 1-click full-width horizontal line
  registerOverlay({
    name: 'horizontalStraightLine',
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length === 0) return [];
      const [c0] = coordinates;
      const defaultColor = getLineBaseColor(
        overlay.styles?.line?.color,
        chart.getStyles()?.overlay?.line?.color,
      );
      const cfg = normalizeDrawingConfig('horizontalStraightLine', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';
      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: {
            coordinates: [
              { x: 0, y: c0.y },
              { x: bounding.width, y: c0.y },
            ],
          },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
      ];
      if (cfg.text) {
        figures.push(makeTextLabel(c0.x + 8, c0.y - 4, cfg.text, lineColor));
      }
      return figures;
    },
  });

  // 1-click price line (right-extending line + price badge on chart)
  registerOverlay({
    name: 'priceLine',
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length === 0) return [];
      const [c0] = coordinates;
      const defaultColor = getLineBaseColor(
        overlay.styles?.line?.color,
        chart.getStyles()?.overlay?.line?.color,
      );
      const cfg = normalizeDrawingConfig('priceLine', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';
      const val = overlay.points[0]?.value;
      const precision = chart.getSymbol()?.pricePrecision ?? 2;
      const priceText =
        typeof val === 'number' && Number.isFinite(val) ? val.toFixed(precision) : '';
      const label = cfg.text ? `${cfg.text} ${priceText}` : priceText;

      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: {
            coordinates: [
              { x: c0.x, y: c0.y },
              { x: bounding.width, y: c0.y },
            ],
          },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
      ];
      if (label) {
        figures.push(makeTextLabel(c0.x + 8, c0.y - 4, label, lineColor));
      }
      return figures;
    },
  });

  // 1-click vertical line
  registerOverlay({
    name: 'verticalStraightLine',
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length === 0) return [];
      const [c0] = coordinates;
      const defaultColor = getLineBaseColor(
        overlay.styles?.line?.color,
        chart.getStyles()?.overlay?.line?.color,
      );
      const cfg = normalizeDrawingConfig('verticalStraightLine', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';
      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: {
            coordinates: [
              { x: c0.x, y: 0 },
              { x: c0.x, y: bounding.height },
            ],
          },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
      ];
      if (cfg.text) {
        figures.push(makeTextLabel(c0.x + 6, 18, cfg.text, lineColor, 'left', 'top'));
      }
      return figures;
    },
  });

  // 1-click cross line (infinite horizontal + vertical)
  registerOverlay({
    name: 'crossLine',
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length === 0) return [];
      const [c0] = coordinates;
      const defaultColor = getLineBaseColor(
        overlay.styles?.line?.color,
        chart.getStyles()?.overlay?.line?.color,
      );
      const cfg = normalizeDrawingConfig('crossLine', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';
      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: {
            coordinates: [
              { x: 0, y: c0.y },
              { x: bounding.width, y: c0.y },
            ],
          },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
        {
          type: 'line',
          attrs: {
            coordinates: [
              { x: c0.x, y: 0 },
              { x: c0.x, y: bounding.height },
            ],
          },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
      ];
      if (cfg.text) {
        figures.push(makeTextLabel(c0.x + 8, c0.y - 6, cfg.text, lineColor));
      }
      return figures;
    },
  });

  // Bounded channels
  registerBoundedChannelOverlay('parallelStraightLine');
  registerBoundedChannelOverlay('priceChannelLine');

  // Linear Regression Trend Channel
  registerOverlay({
    name: 'regressionTrend',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay, xAxis, yAxis }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor = getLineBaseColor(
        overlay.styles?.line?.color,
        chart.getStyles()?.overlay?.line?.color,
      );
      const cfg = normalizeDrawingConfig('regressionTrend', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';
      const fillOpacity = fillAlpha(cfg) ?? 0.11;

      const dataList = chart.getDataList();
      const rawIdx0 = resolvePointDataIndex(overlay.points[0], c0, xAxis, dataList);
      const rawIdx1 = resolvePointDataIndex(overlay.points[1], c1, xAxis, dataList);
      const lo = Math.max(0, Math.min(rawIdx0, rawIdx1));
      const hi = Math.min(dataList.length - 1, Math.max(rawIdx0, rawIdx1));

      if (dataList.length < 2 || hi - lo < 1) {
        return [
          {
            type: 'line',
            attrs: { coordinates: [c0, c1] },
            styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
          },
        ];
      }

      const closes = dataList.map((b) => b.close);
      const reg = computeLinearRegression(closes, lo, hi);
      if (!reg) return [];

      const xStart = xAxis ? xAxis.convertToPixel(lo) : Math.min(c0.x, c1.x);
      const xEnd = xAxis ? xAxis.convertToPixel(hi) : Math.max(c0.x, c1.x);
      const yMidStart = yAxis ? yAxis.convertToPixel(reg.startY) : c0.y;
      const yMidEnd = yAxis ? yAxis.convertToPixel(reg.endY) : c1.y;
      const yUp2Start = yAxis ? yAxis.convertToPixel(reg.startY + 2 * reg.stdDev) : yMidStart - 20;
      const yUp2End = yAxis ? yAxis.convertToPixel(reg.endY + 2 * reg.stdDev) : yMidEnd - 20;
      const yLo2Start = yAxis ? yAxis.convertToPixel(reg.startY - 2 * reg.stdDev) : yMidStart + 20;
      const yLo2End = yAxis ? yAxis.convertToPixel(reg.endY - 2 * reg.stdDev) : yMidEnd + 20;

      const dx = xEnd - xStart;
      let drawRightX = xEnd;
      let drawMidEndY = yMidEnd;
      let drawUp2EndY = yUp2End;
      let drawLo2EndY = yLo2End;

      if (cfg.extendRight && Math.abs(dx) > 1e-6 && xEnd < bounding.width) {
        const factor = (bounding.width - xStart) / dx;
        drawRightX = bounding.width;
        drawMidEndY = yMidStart + (yMidEnd - yMidStart) * factor;
        drawUp2EndY = yUp2Start + (yUp2End - yUp2Start) * factor;
        drawLo2EndY = yLo2Start + (yLo2End - yLo2Start) * factor;
      }

      const pUpStart = { x: xStart, y: yUp2Start };
      const pUpEnd = { x: drawRightX, y: drawUp2EndY };
      const pLoStart = { x: xStart, y: yLo2Start };
      const pLoEnd = { x: drawRightX, y: drawLo2EndY };
      const pMidStart = { x: xStart, y: yMidStart };
      const pMidEnd = { x: drawRightX, y: drawMidEndY };

      const showUpper = cfg.showUpper !== false;
      const showLower = cfg.showLower !== false;
      const figures: OverlayFigure[] = [];
      // The band spans the shown lines; a hidden side falls back to the base line.
      if (fillOpacity > 0 && (showUpper || showLower)) {
        figures.push({
          type: 'polygon',
          ignoreEvent: true,
          attrs: {
            coordinates: [
              showUpper ? pUpStart : pMidStart,
              showUpper ? pUpEnd : pMidEnd,
              showLower ? pLoEnd : pMidEnd,
              showLower ? pLoStart : pMidStart,
            ],
          },
          styles: {
            style: 'fill',
            color: hexToRgba(lineColor, fillOpacity),
            borderSize: 0,
          },
        });
      }

      if (showUpper) {
        figures.push({
          type: 'line',
          attrs: { coordinates: [pUpStart, pUpEnd] },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        });
      }
      if (showLower) {
        figures.push({
          type: 'line',
          attrs: { coordinates: [pLoStart, pLoEnd] },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        });
      }

      if (cfg.showMidline !== false) {
        figures.push({
          type: 'line',
          attrs: { coordinates: [pMidStart, pMidEnd] },
          styles: {
            style: 'dashed',
            dashedValue: [4, 4],
            color: hexToRgba(lineColor, 0.85),
            size: Math.max(1, lineSize),
          },
        });
      }

      const rParts = [
        ...(cfg.showPearson !== false ? [`R=${reg.pearsonR.toFixed(2)}`] : []),
        ...(cfg.text ? [cfg.text] : []),
      ];
      const rLabel = rParts.join(' · ');
      if (rLabel) figures.push(makeBadgeLabel(xStart + 6, Math.min(yUp2Start, yLo2Start) - 6, rLabel, hexToRgba(lineColor, 0.88), 'left'));
      return figures;
    },
  });

  // Flat Top / Bottom Channel
  registerOverlay({
    name: 'flatTopBottom',
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const defaultColor = getLineBaseColor(
        overlay.styles?.line?.color,
        chart.getStyles()?.overlay?.line?.color,
      );
      const cfg = normalizeDrawingConfig('flatTopBottom', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';

      if (coordinates.length === 2) {
        return [
          {
            type: 'line',
            attrs: { coordinates: [coordinates[0], coordinates[1]] },
            styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
          },
        ];
      }

      const [c0, c1, c2] = coordinates;
      const leftPt = c0.x <= c1.x ? c0 : c1;
      const rightPt = c0.x <= c1.x ? c1 : c0;
      const drawLeftX = cfg.extendLeft ? 0 : leftPt.x;
      const drawRightX = cfg.extendRight ? bounding.width : rightPt.x;

      let pA: Point2D;
      let pB: Point2D;
      if (Math.abs(rightPt.x - leftPt.x) > 1e-6) {
        const k = (rightPt.y - leftPt.y) / (rightPt.x - leftPt.x);
        pA = { x: drawLeftX, y: leftPt.y + k * (drawLeftX - leftPt.x) };
        pB = { x: drawRightX, y: leftPt.y + k * (drawRightX - leftPt.x) };
      } else {
        pA = leftPt;
        pB = rightPt;
      }
      const pD: Point2D = { x: pA.x, y: c2.y };
      const pC: Point2D = { x: pB.x, y: c2.y };

      const figures: OverlayFigure[] = [];
      const fillOpacity = fillAlpha(cfg) ?? 0.12;
      if (fillOpacity > 0) {
        figures.push({
          type: 'polygon',
          attrs: { coordinates: [pA, pB, pC, pD] },
          styles: {
            style: 'fill',
            color: hexToRgba(lineColor, fillOpacity),
            borderSize: 0,
          },
        });
      }
      figures.push(
        {
          type: 'line',
          attrs: { coordinates: [pA, pB] },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
        {
          type: 'line',
          attrs: { coordinates: [pD, pC] },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
      );
      if (cfg.showMidline) {
        figures.push({
          type: 'line',
          ignoreEvent: true,
          attrs: {
            coordinates: [
              { x: pA.x, y: (pA.y + pD.y) / 2 },
              { x: pB.x, y: (pB.y + pC.y) / 2 },
            ],
          },
          styles: { style: 'dashed', dashedValue: [4, 4], color: hexToRgba(lineColor, 0.65), size: 1 },
        });
      }
      if (cfg.text) {
        figures.push(makeTextLabel(pA.x + 8, Math.min(pA.y, pD.y) - 4, cfg.text, lineColor));
      }
      return figures;
    },
  });

  // Disjoint Channel (mirrored opposite slope)
  registerOverlay({
    name: 'disjointChannel',
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const defaultColor = getLineBaseColor(
        overlay.styles?.line?.color,
        chart.getStyles()?.overlay?.line?.color,
      );
      const cfg = normalizeDrawingConfig('disjointChannel', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';

      if (coordinates.length === 2) {
        return [
          {
            type: 'line',
            attrs: { coordinates: [coordinates[0], coordinates[1]] },
            styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
          },
        ];
      }

      const [c0, c1, c2] = coordinates;
      const leftPt = c0.x <= c1.x ? c0 : c1;
      const rightPt = c0.x <= c1.x ? c1 : c0;
      const drawLeftX = cfg.extendLeft ? 0 : leftPt.x;
      const drawRightX = cfg.extendRight ? bounding.width : rightPt.x;

      let pA: Point2D;
      let pB: Point2D;
      let pD: Point2D;
      let pC: Point2D;
      if (Math.abs(rightPt.x - leftPt.x) > 1e-6) {
        const k = (rightPt.y - leftPt.y) / (rightPt.x - leftPt.x);
        const kMirrored = -k;
        pA = { x: drawLeftX, y: leftPt.y + k * (drawLeftX - leftPt.x) };
        pB = { x: drawRightX, y: leftPt.y + k * (drawRightX - leftPt.x) };
        pD = { x: drawLeftX, y: c2.y + kMirrored * (drawLeftX - c2.x) };
        pC = { x: drawRightX, y: c2.y + kMirrored * (drawRightX - c2.x) };
      } else {
        pA = leftPt;
        pB = rightPt;
        pD = { x: c2.x, y: leftPt.y };
        pC = { x: c2.x, y: rightPt.y };
      }

      const figures: OverlayFigure[] = [];
      const fillOpacity = fillAlpha(cfg) ?? 0.12;
      if (fillOpacity > 0) {
        figures.push({
          type: 'polygon',
          attrs: { coordinates: [pA, pB, pC, pD] },
          styles: {
            style: 'fill',
            color: hexToRgba(lineColor, fillOpacity),
            borderSize: 0,
          },
        });
      }
      figures.push(
        {
          type: 'line',
          attrs: { coordinates: [pA, pB] },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
        {
          type: 'line',
          attrs: { coordinates: [pD, pC] },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
      );
      if (cfg.showMidline) {
        figures.push({
          type: 'line',
          ignoreEvent: true,
          attrs: {
            coordinates: [
              { x: pA.x, y: (pA.y + pD.y) / 2 },
              { x: pB.x, y: (pB.y + pC.y) / 2 },
            ],
          },
          styles: { style: 'dashed', dashedValue: [4, 4], color: hexToRgba(lineColor, 0.65), size: 1 },
        });
      }
      if (cfg.text) {
        figures.push(makeTextLabel(pA.x + 8, Math.min(pA.y, pD.y) - 4, cfg.text, lineColor));
      }
      return figures;
    },
  });

  // 4 Pitchfork variants
  registerPitchforkVariant('pitchfork', 'standard');
  registerPitchforkVariant('schiffPitchfork', 'schiff');
  registerPitchforkVariant('modifiedSchiffPitchfork', 'modified_schiff');
  registerPitchforkVariant('insidePitchfork', 'inside');
}
