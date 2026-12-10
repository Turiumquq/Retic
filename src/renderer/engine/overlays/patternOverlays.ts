import type { OverlayFigure } from 'klinecharts';
import { registerOverlay } from './registerDrawingOverlay.js';
import { fillAlpha, normalizeDrawingConfig } from '../drawingConfig.js';
import {
  clipLineToBounding,
  computeHarmonicRatio,
  hexToRgba,
  sampleSineWavePoints,
  type Point2D,
} from './overlayMath.js';

function makeVertexBadge(pt: Point2D, label: string, color: string, isTop: boolean): OverlayFigure {
  return {
    type: 'text',
    ignoreEvent: true,
    attrs: {
      x: pt.x,
      y: isTop ? pt.y - 8 : pt.y + 8,
      text: label,
      align: 'center',
      baseline: isTop ? 'bottom' : 'top',
    },
    styles: {
      style: 'fill',
      color: '#ffffff',
      backgroundColor: hexToRgba(color, 0.9),
      borderRadius: 4,
      size: 10.5,
      paddingLeft: 5,
      paddingRight: 5,
      paddingTop: 1.5,
      paddingBottom: 1.5,
    },
  };
}

function makeRatioLabel(a: Point2D, b: Point2D, ratio: number | null, color: string): OverlayFigure | null {
  if (ratio === null || !Number.isFinite(ratio)) return null;
  return {
    type: 'text',
    ignoreEvent: true,
    attrs: {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2 - 3,
      text: ratio.toFixed(3),
      align: 'center',
      baseline: 'bottom',
    },
    styles: {
      style: 'fill',
      color,
      backgroundColor: 'transparent',
      borderSize: 0,
      size: 10,
    },
  };
}

function registerWaveOverlay(
  name: string,
  labels: string[],
): void {
  registerOverlay({
    name,
    totalStep: labels.length + 1,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length === 0) return [];
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig(name, overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';

      const figures: OverlayFigure[] = [];
      if (coordinates.length >= 2) {
        figures.push({
          type: 'line',
          attrs: { coordinates },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        });
      }

      if (name === 'elliottTriangle' && coordinates.length >= 4) {
        // Connect A-C-E (indices 1, 3, 5) and B-D (indices 2, 4)
        const upper: Point2D[] = [coordinates[1], coordinates[3]];
        if (coordinates[5]) upper.push(coordinates[5]);
        figures.push({
          type: 'line',
          ignoreEvent: true,
          attrs: { coordinates: upper },
          styles: { style: 'dashed', dashedValue: [4, 4], color: hexToRgba(lineColor, 0.7), size: 1 },
        });
        if (coordinates[4]) {
          figures.push({
            type: 'line',
            ignoreEvent: true,
            attrs: { coordinates: [coordinates[2], coordinates[4]] },
            styles: { style: 'dashed', dashedValue: [4, 4], color: hexToRgba(lineColor, 0.7), size: 1 },
          });
        }
      }

      for (let i = 0; i < coordinates.length && i < labels.length; i++) {
        const cur = coordinates[i];
        const prev = coordinates[i - 1];
        const next = coordinates[i + 1];
        const isTop =
          prev && next
            ? cur.y <= prev.y && cur.y <= next.y
            : prev
              ? cur.y < prev.y
              : next
                ? cur.y < next.y
                : true;
        figures.push(makeVertexBadge(cur, labels[i], lineColor, isTop));
      }

      if (cfg.text && coordinates.length >= 2) {
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: {
            x: coordinates[0].x,
            y: coordinates[0].y + 22,
            text: cfg.text,
            align: 'left',
            baseline: 'top',
          },
          styles: { style: 'fill', color: lineColor, backgroundColor: 'transparent', borderSize: 0, size: 11 },
        });
      }

      return figures;
    },
  });
}

export function registerPatternOverlays(): void {
  // 1 & 2. XABCD & Cypher 5-point Harmonic Patterns
  for (const name of ['xabcdPattern', 'cypherPattern'] as const) {
    const labels = ['X', 'A', 'B', 'C', 'D'];
    registerOverlay({
      name,
      totalStep: 6,
      needDefaultPointFigure: true,
      needDefaultXAxisFigure: true,
      needDefaultYAxisFigure: true,
      createPointFigures: ({ chart, coordinates, overlay }) => {
        if (coordinates.length === 0) return [];
        const defaultColor =
          overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
        const cfg = normalizeDrawingConfig(name, overlay.extendData, defaultColor);
        const lineColor = cfg.color || defaultColor;
        const lineSize = cfg.lineWidth ?? 1.5;
        const lineStyle = cfg.lineStyle ?? 'solid';
        const fillOpacity = fillAlpha(cfg) ?? 0.14;

        const figures: OverlayFigure[] = [];
        if (fillOpacity > 0 && coordinates.length >= 3) {
          figures.push({
            type: 'polygon',
            ignoreEvent: true,
            attrs: { coordinates: [coordinates[0], coordinates[1], coordinates[2]] },
            styles: { style: 'fill', color: hexToRgba(lineColor, fillOpacity), borderSize: 0 },
          });
        }
        if (fillOpacity > 0 && coordinates.length >= 5) {
          figures.push({
            type: 'polygon',
            ignoreEvent: true,
            attrs: { coordinates: [coordinates[2], coordinates[3], coordinates[4]] },
            styles: { style: 'fill', color: hexToRgba(lineColor, fillOpacity), borderSize: 0 },
          });
        }

        if (coordinates.length >= 2) {
          figures.push({
            type: 'line',
            attrs: { coordinates },
            styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
          });
        }

        // Dashed diagonals
        const diagPairs: Array<[number, number]> = [
          [0, 2],
          [1, 3],
          [2, 4],
          [0, 4],
        ];
        if (name === 'cypherPattern') diagPairs.push([0, 3]);
        for (const [i, j] of diagPairs) {
          if (coordinates[i] && coordinates[j]) {
            figures.push({
              type: 'line',
              ignoreEvent: true,
              attrs: { coordinates: [coordinates[i], coordinates[j]] },
              styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.7), size: 1 },
            });
          }
        }

        // Ratios
        const pts = overlay.points;
        const pX = pts[0]?.value;
        const pA = pts[1]?.value;
        const pB = pts[2]?.value;
        const pC = pts[3]?.value;
        const pD = pts[4]?.value;
        if (typeof pX === 'number' && typeof pA === 'number' && typeof pB === 'number') {
          const fig = makeRatioLabel(coordinates[0], coordinates[2], computeHarmonicRatio(pX, pA, pA, pB), lineColor);
          if (fig) figures.push(fig);
        }
        if (typeof pA === 'number' && typeof pB === 'number' && typeof pC === 'number' && coordinates[3]) {
          const fig = makeRatioLabel(coordinates[1], coordinates[3], computeHarmonicRatio(pA, pB, pB, pC), lineColor);
          if (fig) figures.push(fig);
        }
        if (typeof pB === 'number' && typeof pC === 'number' && typeof pD === 'number' && coordinates[4]) {
          const refBase = name === 'cypherPattern' && typeof pX === 'number'
            ? computeHarmonicRatio(pX, pC, pC, pD)
            : computeHarmonicRatio(pB, pC, pC, pD);
          const fig = makeRatioLabel(coordinates[2], coordinates[4], refBase, lineColor);
          if (fig) figures.push(fig);
        }

        for (let i = 0; i < coordinates.length && i < labels.length; i++) {
          const cur = coordinates[i];
          const prev = coordinates[i - 1];
          const next = coordinates[i + 1];
          const isTop = prev ? cur.y <= prev.y : next ? cur.y <= next.y : true;
          figures.push(makeVertexBadge(cur, labels[i], lineColor, isTop));
        }

        return figures;
      },
    });
  }

  // 3. ABCD Pattern (4-point)
  registerOverlay({
    name: 'abcdPattern',
    totalStep: 5,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length === 0) return [];
      const labels = ['A', 'B', 'C', 'D'];
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('abcdPattern', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';
      const fillOpacity = fillAlpha(cfg) ?? 0.12;

      const figures: OverlayFigure[] = [];
      if (fillOpacity > 0 && coordinates.length === 4) {
        figures.push({
          type: 'polygon',
          ignoreEvent: true,
          attrs: { coordinates },
          styles: { style: 'fill', color: hexToRgba(lineColor, fillOpacity), borderSize: 0 },
        });
      }
      if (coordinates.length >= 2) {
        figures.push({
          type: 'line',
          attrs: { coordinates },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        });
      }
      if (coordinates[0] && coordinates[2]) {
        figures.push({
          type: 'line',
          ignoreEvent: true,
          attrs: { coordinates: [coordinates[0], coordinates[2]] },
          styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.7), size: 1 },
        });
      }
      if (coordinates[1] && coordinates[3]) {
        figures.push({
          type: 'line',
          ignoreEvent: true,
          attrs: { coordinates: [coordinates[1], coordinates[3]] },
          styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.7), size: 1 },
        });
      }
      const pA = overlay.points[0]?.value;
      const pB = overlay.points[1]?.value;
      const pC = overlay.points[2]?.value;
      const pD = overlay.points[3]?.value;
      if (typeof pA === 'number' && typeof pB === 'number' && typeof pC === 'number' && coordinates[2]) {
        const fig = makeRatioLabel(coordinates[0], coordinates[2], computeHarmonicRatio(pA, pB, pB, pC), lineColor);
        if (fig) figures.push(fig);
      }
      if (typeof pB === 'number' && typeof pC === 'number' && typeof pD === 'number' && coordinates[3]) {
        const fig = makeRatioLabel(coordinates[1], coordinates[3], computeHarmonicRatio(pB, pC, pC, pD), lineColor);
        if (fig) figures.push(fig);
      }

      for (let i = 0; i < coordinates.length && i < labels.length; i++) {
        const cur = coordinates[i];
        const prev = coordinates[i - 1];
        const next = coordinates[i + 1];
        const isTop = prev ? cur.y <= prev.y : next ? cur.y <= next.y : true;
        figures.push(makeVertexBadge(cur, labels[i], lineColor, isTop));
      }
      return figures;
    },
  });

  // 4. Triangle Pattern (4-point)
  registerOverlay({
    name: 'trianglePattern',
    totalStep: 5,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length === 0) return [];
      const labels = ['A', 'B', 'C', 'D'];
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('trianglePattern', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';
      const fillOpacity = fillAlpha(cfg) ?? 0.14;

      const figures: OverlayFigure[] = [];
      if (fillOpacity > 0 && coordinates.length >= 3) {
        figures.push({
          type: 'polygon',
          ignoreEvent: true,
          attrs: { coordinates },
          styles: { style: 'fill', color: hexToRgba(lineColor, fillOpacity), borderSize: 0 },
        });
      }
      if (coordinates.length >= 2) {
        figures.push({
          type: 'line',
          attrs: { coordinates },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        });
      }
      if (coordinates[0] && coordinates[2]) {
        figures.push({
          type: 'line',
          ignoreEvent: true,
          attrs: { coordinates: [coordinates[0], coordinates[2]] },
          styles: { style: 'solid', color: lineColor, size: lineSize },
        });
      }
      if (coordinates[1] && coordinates[3]) {
        figures.push({
          type: 'line',
          ignoreEvent: true,
          attrs: { coordinates: [coordinates[1], coordinates[3]] },
          styles: { style: 'solid', color: lineColor, size: lineSize },
        });
      }
      for (let i = 0; i < coordinates.length && i < labels.length; i++) {
        const cur = coordinates[i];
        const prev = coordinates[i - 1];
        const next = coordinates[i + 1];
        const isTop = prev ? cur.y <= prev.y : next ? cur.y <= next.y : true;
        figures.push(makeVertexBadge(cur, labels[i], lineColor, isTop));
      }
      return figures;
    },
  });

  // 5. Three Drives Pattern (7-point)
  registerOverlay({
    name: 'threeDrivesPattern',
    totalStep: 8,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length === 0) return [];
      const labels = ['0', '1', 'A', '2', 'B', '3', 'C'];
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('threeDrivesPattern', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';
      const fillOpacity = fillAlpha(cfg) ?? 0.12;

      const figures: OverlayFigure[] = [];
      if (fillOpacity > 0) {
        for (const [a, b, c] of [
          [0, 1, 2],
          [2, 3, 4],
          [4, 5, 6],
        ]) {
          if (coordinates[c]) {
            figures.push({
              type: 'polygon',
              ignoreEvent: true,
              attrs: { coordinates: [coordinates[a], coordinates[b], coordinates[c]] },
              styles: { style: 'fill', color: hexToRgba(lineColor, fillOpacity), borderSize: 0 },
            });
          }
        }
      }

      if (coordinates.length >= 2) {
        figures.push({
          type: 'line',
          attrs: { coordinates },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        });
      }

      for (let i = 0; i < coordinates.length && i < labels.length; i++) {
        const isTop = i % 2 === 1;
        figures.push(makeVertexBadge(coordinates[i], labels[i], lineColor, isTop));
      }
      return figures;
    },
  });

  // 6. Head and Shoulders Pattern (7-point)
  registerOverlay({
    name: 'headShouldersPattern',
    totalStep: 8,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length === 0) return [];
      const labels = ['', '左肩', '颈线', '头部', '颈线', '右肩', ''];
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('headShouldersPattern', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';
      const fillOpacity = fillAlpha(cfg) ?? 0.14;

      const figures: OverlayFigure[] = [];
      if (fillOpacity > 0) {
        for (const [a, b, c] of [
          [0, 1, 2],
          [2, 3, 4],
          [4, 5, 6],
        ]) {
          if (coordinates[c]) {
            figures.push({
              type: 'polygon',
              ignoreEvent: true,
              attrs: { coordinates: [coordinates[a], coordinates[b], coordinates[c]] },
              styles: { style: 'fill', color: hexToRgba(lineColor, fillOpacity), borderSize: 0 },
            });
          }
        }
      }

      if (coordinates.length >= 2) {
        figures.push({
          type: 'line',
          attrs: { coordinates },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        });
      }

      if (coordinates[2] && coordinates[4]) {
        const clipped = clipLineToBounding(coordinates[2], coordinates[4], bounding);
        figures.push({
          type: 'line',
          ignoreEvent: true,
          attrs: { coordinates: clipped ?? [coordinates[2], coordinates[4]] },
          styles: { style: 'dashed', dashedValue: [5, 4], color: '#e0a629', size: 1.35 },
        });
      }

      for (let i = 0; i < coordinates.length && i < labels.length; i++) {
        if (!labels[i]) continue;
        const isNeck = i === 2 || i === 4;
        figures.push(makeVertexBadge(coordinates[i], labels[i], isNeck ? '#e0a629' : lineColor, !isNeck));
      }
      return figures;
    },
  });

  // 7-11. Elliott Wave Tools
  registerWaveOverlay('elliottImpulse', ['(0)', '(1)', '(2)', '(3)', '(4)', '(5)']);
  registerWaveOverlay('elliottCorrection', ['(0)', '(A)', '(B)', '(C)']);
  registerWaveOverlay('elliottTriangle', ['(0)', '(A)', '(B)', '(C)', '(D)', '(E)']);
  registerWaveOverlay('elliottDoubleCombo', ['(0)', '(W)', '(X)', '(Y)']);
  registerWaveOverlay('elliottTripleCombo', ['(0)', '(W)', '(X)', '(Y)', '(XX)', '(Z)']);

  // 12. Cyclic Lines (2-click)
  registerOverlay({
    name: 'cyclicLines',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('cyclicLines', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.25;
      const lineStyle = cfg.lineStyle ?? 'solid';

      const step = Math.abs(c1.x - c0.x);
      if (!Number.isFinite(step) || step < 4) return [];

      const startX = Math.min(c0.x, c1.x);
      const minK = Math.max(-40, Math.ceil((0 - startX) / step));
      const maxK = Math.min(40, Math.floor((bounding.width - startX) / step));

      const figures: OverlayFigure[] = [];
      for (let k = minK; k <= maxK; k++) {
        const x = startX + k * step;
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
      }
      return figures;
    },
  });

  // 13. Time Cycles (2-click)
  registerOverlay({
    name: 'timeCycles',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('timeCycles', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.25;
      const lineStyle = cfg.lineStyle ?? 'solid';

      const diameter = Math.abs(c1.x - c0.x);
      const r = diameter / 2;
      if (!Number.isFinite(r) || r < 4 || r > 2000) return [];

      const baseY = Math.max(c0.y, c1.y);
      const startX = Math.min(c0.x, c1.x);
      const minK = Math.max(-30, Math.ceil((-r - startX) / diameter));
      const maxK = Math.min(30, Math.floor((bounding.width + r - startX) / diameter));

      const figures: OverlayFigure[] = [];
      for (let k = minK; k <= maxK; k++) {
        const cx = startX + k * diameter + r;
        figures.push({
          type: 'arc',
          attrs: {
            x: cx,
            y: baseY,
            r,
            startAngle: Math.PI,
            endAngle: Math.PI * 2,
          },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        });
      }
      return figures;
    },
  });

  // 14. Sine Line (2-click)
  registerOverlay({
    name: 'sineLine',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('sineLine', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';

      const pts = sampleSineWavePoints(c0, c1, bounding, 160);
      const centerY = (c0.y + c1.y) / 2;

      return [
        {
          type: 'line',
          ignoreEvent: true,
          attrs: {
            coordinates: [
              { x: 0, y: centerY },
              { x: bounding.width, y: centerY },
            ],
          },
          styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.45), size: 1 },
        },
        {
          type: 'line',
          attrs: { coordinates: pts },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize, smooth: true },
        },
      ];
    },
  });
}
