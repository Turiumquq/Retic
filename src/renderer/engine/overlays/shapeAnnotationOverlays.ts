import type { OverlayFigure } from 'klinecharts';
import { registerOverlay } from './registerDrawingOverlay.js';
import { fillAlpha, normalizeDrawingConfig } from '../drawingConfig.js';
import {
  computeArrowHeadPoints,
  computeRotatedRectCorners,
  hexToRgba,
  sampleCubicBezier,
  sampleEllipsePoints,
  sampleQuadraticBezier,
  type Point2D,
} from './overlayMath.js';

export function registerShapeAnnotationOverlays(): void {
  // 1. Freehand Brush (respects DrawingConfig)
  registerOverlay({
    name: 'brush',
    totalStep: 2,
    drawingMode: 'continuous',
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('brush', overlay.extendData, defaultColor);
      return [
        {
          type: 'line',
          attrs: { coordinates },
          styles: {
            style: cfg.lineStyle ?? 'solid',
            dashedValue: [4, 4],
            color: cfg.color || defaultColor,
            size: cfg.lineWidth ?? 2,
            smooth: false,
            lineCap: 'round',
            lineJoin: 'round',
          },
        },
      ];
    },
  });

  // 2. Highlighter (wide translucent continuous brush)
  registerOverlay({
    name: 'highlighter',
    totalStep: 2,
    drawingMode: 'continuous',
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const cfg = normalizeDrawingConfig('highlighter', overlay.extendData, '#e0a629');
      const baseColor = cfg.color || '#e0a629';
      return [
        {
          type: 'line',
          attrs: { coordinates },
          styles: {
            style: 'solid',
            color: hexToRgba(baseColor, 0.34),
            size: Math.max(8, cfg.lineWidth ?? 14),
            smooth: true,
            lineCap: 'round',
            lineJoin: 'round',
          },
        },
      ];
    },
  });

  // 3. Arrow Line (2-click)
  registerOverlay({
    name: 'arrowLine',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('arrowLine', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';
      const head = computeArrowHeadPoints(c0, c1, 12 + lineSize, Math.PI / 7);

      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: { coordinates: [c0, c1] },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
        {
          type: 'polygon',
          ignoreEvent: true,
          attrs: { coordinates: head },
          styles: { style: 'fill', color: lineColor, borderSize: 0 },
        },
      ];
      if (cfg.text) {
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: { x: (c0.x + c1.x) / 2, y: (c0.y + c1.y) / 2 - 6, text: cfg.text, align: 'center', baseline: 'bottom' },
          styles: { style: 'fill', color: lineColor, backgroundColor: 'transparent', borderSize: 0, size: 11 },
        });
      }
      return figures;
    },
  });

  // 4. Arrow Marker (bold block arrow, 2-click)
  registerOverlay({
    name: 'arrowMarker',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('arrowMarker', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const fillOpacity = fillAlpha(cfg) ?? 0.28;

      const dx = c1.x - c0.x;
      const dy = c1.y - c0.y;
      const len = Math.hypot(dx, dy);
      if (len < 2) return [];
      const ux = dx / len;
      const uy = dy / len;
      const nx = -uy;
      const ny = ux;
      const headLen = Math.min(22, Math.max(10, len * 0.32));
      const shaftHalf = 4;
      const headHalf = 10;
      const basePt = { x: c1.x - ux * headLen, y: c1.y - uy * headLen };

      const poly: Point2D[] = [
        { x: c0.x + nx * shaftHalf, y: c0.y + ny * shaftHalf },
        { x: basePt.x + nx * shaftHalf, y: basePt.y + ny * shaftHalf },
        { x: basePt.x + nx * headHalf, y: basePt.y + ny * headHalf },
        c1,
        { x: basePt.x - nx * headHalf, y: basePt.y - ny * headHalf },
        { x: basePt.x - nx * shaftHalf, y: basePt.y - ny * shaftHalf },
        { x: c0.x - nx * shaftHalf, y: c0.y - ny * shaftHalf },
      ];

      const figures: OverlayFigure[] = [
        {
          type: 'polygon',
          attrs: { coordinates: poly },
          styles: {
            style: 'stroke_fill',
            color: hexToRgba(lineColor, fillOpacity),
            borderColor: lineColor,
            borderSize: cfg.lineWidth ?? 1.5,
          },
        },
      ];
      if (cfg.text) {
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: { x: (c0.x + c1.x) / 2, y: Math.min(c0.y, c1.y) - 12, text: cfg.text, align: 'center', baseline: 'bottom' },
          styles: { style: 'fill', color: lineColor, backgroundColor: 'transparent', borderSize: 0, size: 11 },
        });
      }
      return figures;
    },
  });

  // 5-8. Directional Arrow Marks (1-click)
  const registerDirArrow = (
    name: 'arrowMarkUp' | 'arrowMarkDown' | 'arrowMarkLeft' | 'arrowMarkRight',
    dir: 'up' | 'down' | 'left' | 'right',
    defaultColor: string,
  ) => {
    registerOverlay({
      name,
      totalStep: 2,
      needDefaultPointFigure: true,
      needDefaultXAxisFigure: true,
      needDefaultYAxisFigure: true,
      createPointFigures: ({ coordinates, overlay }) => {
        if (coordinates.length === 0) return [];
        const [c0] = coordinates;
        const cfg = normalizeDrawingConfig(name, overlay.extendData, defaultColor);
        const color = cfg.color || defaultColor;
        let pts: Point2D[];
        if (dir === 'up') {
          pts = [
            { x: c0.x, y: c0.y },
            { x: c0.x - 8, y: c0.y + 10 },
            { x: c0.x - 3, y: c0.y + 10 },
            { x: c0.x - 3, y: c0.y + 20 },
            { x: c0.x + 3, y: c0.y + 20 },
            { x: c0.x + 3, y: c0.y + 10 },
            { x: c0.x + 8, y: c0.y + 10 },
          ];
        } else if (dir === 'down') {
          pts = [
            { x: c0.x, y: c0.y },
            { x: c0.x - 8, y: c0.y - 10 },
            { x: c0.x - 3, y: c0.y - 10 },
            { x: c0.x - 3, y: c0.y - 20 },
            { x: c0.x + 3, y: c0.y - 20 },
            { x: c0.x + 3, y: c0.y - 10 },
            { x: c0.x + 8, y: c0.y - 10 },
          ];
        } else if (dir === 'left') {
          pts = [
            { x: c0.x, y: c0.y },
            { x: c0.x + 10, y: c0.y - 8 },
            { x: c0.x + 10, y: c0.y - 3 },
            { x: c0.x + 20, y: c0.y - 3 },
            { x: c0.x + 20, y: c0.y + 3 },
            { x: c0.x + 10, y: c0.y + 3 },
            { x: c0.x + 10, y: c0.y + 8 },
          ];
        } else {
          pts = [
            { x: c0.x, y: c0.y },
            { x: c0.x - 10, y: c0.y - 8 },
            { x: c0.x - 10, y: c0.y - 3 },
            { x: c0.x - 20, y: c0.y - 3 },
            { x: c0.x - 20, y: c0.y + 3 },
            { x: c0.x - 10, y: c0.y + 3 },
            { x: c0.x - 10, y: c0.y + 8 },
          ];
        }
        const figures: OverlayFigure[] = [
          {
            type: 'polygon',
            attrs: { coordinates: pts },
            styles: { style: 'fill', color, borderSize: 0 },
          },
        ];
        if (cfg.text) {
          figures.push({
            type: 'text',
            ignoreEvent: true,
            attrs: {
              x: c0.x,
              y: dir === 'down' ? c0.y - 24 : c0.y + 24,
              text: cfg.text,
              align: 'center',
              baseline: dir === 'down' ? 'bottom' : 'top',
            },
            styles: { style: 'fill', color, backgroundColor: 'transparent', borderSize: 0, size: 11 },
          });
        }
        return figures;
      },
    });
  };
  registerDirArrow('arrowMarkUp', 'up', '#12b886');
  registerDirArrow('arrowMarkDown', 'down', '#f23645');
  registerDirArrow('arrowMarkLeft', 'left', '#5e8bff');
  registerDirArrow('arrowMarkRight', 'right', '#5e8bff');

  // 9. Rectangle Box (2-click)
  registerOverlay({
    name: 'rectBox',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#2962ff';
      const cfg = normalizeDrawingConfig('rectBox', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.25;
      const borderStyle = cfg.lineStyle === 'dashed' ? 'dashed' : 'solid';
      const fillOpacity = fillAlpha(cfg) ?? 0.13;

      const x = Math.min(c0.x, c1.x);
      const y = Math.min(c0.y, c1.y);
      const rightX = cfg.extendRight ? bounding.width : Math.max(c0.x, c1.x);
      const width = Math.max(1, rightX - x);
      const height = Math.abs(c1.y - c0.y);
      const midY = y + height / 2;

      const figures: OverlayFigure[] = [
        {
          type: 'rect',
          attrs: { x, y, width, height },
          styles: {
            style: fillOpacity > 0 ? 'stroke_fill' : 'stroke',
            color: hexToRgba(lineColor, fillOpacity),
            borderColor: lineColor,
            borderSize: lineSize,
            borderStyle,
            borderDashedValue: [4, 4],
          },
        },
      ];

      if (cfg.showMidline !== false) {
        figures.push({
          type: 'line',
          ignoreEvent: true,
          attrs: {
            coordinates: [
              { x, y: midY },
              { x: x + width, y: midY },
            ],
          },
          styles: {
            style: 'dashed',
            dashedValue: [3, 3],
            color: hexToRgba(lineColor, 0.45),
            size: 1,
          },
        });
      }

      if (cfg.text) {
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: { x: x + 8, y: y + 6, text: cfg.text, align: 'left', baseline: 'top' },
          styles: { style: 'fill', color: lineColor, backgroundColor: 'transparent', borderSize: 0, size: 11 },
        });
      }

      return figures;
    },
  });

  // 10. Rotated Rectangle (3-click)
  registerOverlay({
    name: 'rotatedRect',
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('rotatedRect', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const borderStyle = cfg.lineStyle === 'dashed' ? 'dashed' : 'solid';
      const fillOpacity = fillAlpha(cfg) ?? 0.13;

      if (coordinates.length === 2) {
        return [
          {
            type: 'line',
            attrs: { coordinates: [c0, c1] },
            styles: { style: borderStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
          },
        ];
      }

      const corners = computeRotatedRectCorners(c0, c1, coordinates[2]);
      const figures: OverlayFigure[] = [
        {
          type: 'polygon',
          attrs: { coordinates: corners },
          styles: {
            style: fillOpacity > 0 ? 'stroke_fill' : 'stroke',
            color: hexToRgba(lineColor, fillOpacity),
            borderColor: lineColor,
            borderSize: lineSize,
            borderStyle,
            borderDashedValue: [4, 4],
          },
        },
      ];
      if (cfg.showMidline) {
        figures.push({
          type: 'line',
          ignoreEvent: true,
          attrs: {
            coordinates: [
              { x: (corners[0].x + corners[3].x) / 2, y: (corners[0].y + corners[3].y) / 2 },
              { x: (corners[1].x + corners[2].x) / 2, y: (corners[1].y + corners[2].y) / 2 },
            ],
          },
          styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.55), size: 1 },
        });
      }
      if (cfg.text) {
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: { x: corners[0].x + 6, y: corners[0].y - 6, text: cfg.text, align: 'left', baseline: 'bottom' },
          styles: { style: 'fill', color: lineColor, backgroundColor: 'transparent', borderSize: 0, size: 11 },
        });
      }
      return figures;
    },
  });

  // 11. Path Tool (5-point polyline with arrowhead)
  registerOverlay({
    name: 'pathTool',
    totalStep: 6,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('pathTool', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';

      const prev = coordinates[coordinates.length - 2];
      const last = coordinates[coordinates.length - 1];
      const head = computeArrowHeadPoints(prev, last, 11 + lineSize, Math.PI / 7);
      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: { coordinates },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
        },
        {
          type: 'polygon',
          ignoreEvent: true,
          attrs: { coordinates: head },
          styles: { style: 'fill', color: lineColor, borderSize: 0 },
        },
      ];
      if (cfg.text) {
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: { x: coordinates[0].x, y: coordinates[0].y - 8, text: cfg.text, align: 'left', baseline: 'bottom' },
          styles: { style: 'fill', color: lineColor, backgroundColor: 'transparent', borderSize: 0, size: 11 },
        });
      }
      return figures;
    },
  });

  // 12. Circle Shape (2-click)
  registerOverlay({
    name: 'circleShape',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('circleShape', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const borderStyle = cfg.lineStyle === 'dashed' ? 'dashed' : 'solid';
      const fillOpacity = fillAlpha(cfg) ?? 0.13;
      const r = Math.hypot(c1.x - c0.x, c1.y - c0.y);
      if (!Number.isFinite(r) || r < 0.5) return [];

      const figures: OverlayFigure[] = [
        {
          type: 'circle',
          attrs: { x: c0.x, y: c0.y, r },
          styles: {
            style: fillOpacity > 0 ? 'stroke_fill' : 'stroke',
            color: hexToRgba(lineColor, fillOpacity),
            borderColor: lineColor,
            borderSize: lineSize,
            borderStyle,
            borderDashedValue: [4, 4],
          },
        },
      ];
      if (cfg.text) {
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: { x: c0.x, y: c0.y, text: cfg.text, align: 'center', baseline: 'middle' },
          styles: { style: 'fill', color: lineColor, backgroundColor: 'transparent', borderSize: 0, size: 11 },
        });
      }
      return figures;
    },
  });

  // 13. Ellipse Shape (3-click: major axis c0-c1, minor axis c2)
  registerOverlay({
    name: 'ellipseShape',
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('ellipseShape', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const borderStyle = cfg.lineStyle === 'dashed' ? 'dashed' : 'solid';
      const fillOpacity = fillAlpha(cfg) ?? 0.13;

      const cx = (c0.x + c1.x) / 2;
      const cy = (c0.y + c1.y) / 2;
      const dx = c1.x - c0.x;
      const dy = c1.y - c0.y;
      const rx = Math.max(2, Math.hypot(dx, dy) / 2);
      const rot = Math.atan2(dy, dx);
      let ry = rx * 0.5;
      if (coordinates[2]) {
        const len = Math.hypot(dx, dy);
        if (len > 1e-6) {
          const nx = -dy / len;
          const ny = dx / len;
          ry = Math.max(2, Math.abs((coordinates[2].x - cx) * nx + (coordinates[2].y - cy) * ny));
        }
      }

      const pts = sampleEllipsePoints(cx, cy, rx, ry, rot, 64);
      const figures: OverlayFigure[] = [
        {
          type: 'polygon',
          attrs: { coordinates: pts },
          styles: {
            style: fillOpacity > 0 ? 'stroke_fill' : 'stroke',
            color: hexToRgba(lineColor, fillOpacity),
            borderColor: lineColor,
            borderSize: lineSize,
            borderStyle,
            borderDashedValue: [4, 4],
          },
        },
      ];
      if (cfg.text) {
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: { x: cx, y: cy, text: cfg.text, align: 'center', baseline: 'middle' },
          styles: { style: 'fill', color: lineColor, backgroundColor: 'transparent', borderSize: 0, size: 11 },
        });
      }
      return figures;
    },
  });

  // 14. Closed Polygon / Polyline (5-click)
  registerOverlay({
    name: 'polylineShape',
    totalStep: 6,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('polylineShape', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const borderStyle = cfg.lineStyle === 'dashed' ? 'dashed' : 'solid';
      const fillOpacity = fillAlpha(cfg) ?? 0.13;

      if (coordinates.length < 3) {
        return [
          {
            type: 'line',
            attrs: { coordinates },
            styles: { style: borderStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
          },
        ];
      }

      const figures: OverlayFigure[] = [
        {
          type: 'polygon',
          attrs: { coordinates },
          styles: {
            style: fillOpacity > 0 ? 'stroke_fill' : 'stroke',
            color: hexToRgba(lineColor, fillOpacity),
            borderColor: lineColor,
            borderSize: lineSize,
            borderStyle,
            borderDashedValue: [4, 4],
          },
        },
      ];
      if (cfg.text) {
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: { x: coordinates[0].x, y: coordinates[0].y - 6, text: cfg.text, align: 'left', baseline: 'bottom' },
          styles: { style: 'fill', color: lineColor, backgroundColor: 'transparent', borderSize: 0, size: 11 },
        });
      }
      return figures;
    },
  });

  // 15. Triangle Shape (3-click)
  registerOverlay({
    name: 'triangleShape',
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('triangleShape', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const borderStyle = cfg.lineStyle === 'dashed' ? 'dashed' : 'solid';
      const fillOpacity = fillAlpha(cfg) ?? 0.13;

      if (coordinates.length === 2) {
        return [
          {
            type: 'line',
            attrs: { coordinates: [coordinates[0], coordinates[1]] },
            styles: { style: borderStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
          },
        ];
      }

      const figures: OverlayFigure[] = [
        {
          type: 'polygon',
          attrs: { coordinates: [coordinates[0], coordinates[1], coordinates[2]] },
          styles: {
            style: fillOpacity > 0 ? 'stroke_fill' : 'stroke',
            color: hexToRgba(lineColor, fillOpacity),
            borderColor: lineColor,
            borderSize: lineSize,
            borderStyle,
            borderDashedValue: [4, 4],
          },
        },
      ];
      if (cfg.text) {
        const cx = (coordinates[0].x + coordinates[1].x + coordinates[2].x) / 3;
        const cy = (coordinates[0].y + coordinates[1].y + coordinates[2].y) / 3;
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: { x: cx, y: cy, text: cfg.text, align: 'center', baseline: 'middle' },
          styles: { style: 'fill', color: lineColor, backgroundColor: 'transparent', borderSize: 0, size: 11 },
        });
      }
      return figures;
    },
  });

  // 16. Arc Shape (3-click)
  registerOverlay({
    name: 'arcShape',
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('arcShape', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';
      const fillOpacity = fillAlpha(cfg) ?? 0.08;

      if (coordinates.length === 2) {
        return [
          {
            type: 'line',
            attrs: { coordinates: [c0, c1] },
            styles: { style: 'dashed', dashedValue: [3, 3], color: lineColor, size: 1 },
          },
        ];
      }

      const c2 = coordinates[2];
      const ctrl: Point2D = {
        x: 2 * c2.x - 0.5 * (c0.x + c1.x),
        y: 2 * c2.y - 0.5 * (c0.y + c1.y),
      };
      const pts = sampleQuadraticBezier(c0, ctrl, c1, 36);
      const figures: OverlayFigure[] = [];
      if (fillOpacity > 0) {
        figures.push({
          type: 'polygon',
          ignoreEvent: true,
          attrs: { coordinates: pts },
          styles: { style: 'fill', color: hexToRgba(lineColor, fillOpacity), borderSize: 0 },
        });
      }
      figures.push({
        type: 'line',
        attrs: { coordinates: pts },
        styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize, smooth: true },
      });
      if (cfg.text) {
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: { x: c2.x, y: c2.y - 6, text: cfg.text, align: 'center', baseline: 'bottom' },
          styles: { style: 'fill', color: lineColor, backgroundColor: 'transparent', borderSize: 0, size: 11 },
        });
      }
      return figures;
    },
  });

  // 17. Curve Shape (Quadratic Bezier, 3-click)
  registerOverlay({
    name: 'curveShape',
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('curveShape', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';

      if (coordinates.length === 2) {
        return [
          {
            type: 'line',
            attrs: { coordinates: [c0, c1] },
            styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
          },
        ];
      }

      const c2 = coordinates[2];
      const pts = sampleQuadraticBezier(c0, c2, c1, 36);
      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: { coordinates: pts },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize, smooth: true },
        },
        {
          type: 'line',
          ignoreEvent: true,
          attrs: { coordinates: [c0, c2, c1] },
          styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.35), size: 1 },
        },
      ];
      if (cfg.text) {
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: { x: c2.x, y: c2.y - 6, text: cfg.text, align: 'center', baseline: 'bottom' },
          styles: { style: 'fill', color: lineColor, backgroundColor: 'transparent', borderSize: 0, size: 11 },
        });
      }
      return figures;
    },
  });

  // 18. Double Curve Shape (Cubic Bezier, 4-click)
  registerOverlay({
    name: 'doubleCurveShape',
    totalStep: 5,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c0, c1] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('doubleCurveShape', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'solid';

      if (coordinates.length === 2) {
        return [
          {
            type: 'line',
            attrs: { coordinates: [c0, c1] },
            styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize },
          },
        ];
      }

      const ctrl1 = coordinates[2];
      const ctrl2 = coordinates[3] ?? ctrl1;
      const pts = sampleCubicBezier(c0, ctrl1, ctrl2, c1, 40);
      return [
        {
          type: 'line',
          attrs: { coordinates: pts },
          styles: { style: lineStyle, dashedValue: [4, 4], color: lineColor, size: lineSize, smooth: true },
        },
        {
          type: 'line',
          ignoreEvent: true,
          attrs: { coordinates: [c0, ctrl1] },
          styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.35), size: 1 },
        },
        {
          type: 'line',
          ignoreEvent: true,
          attrs: { coordinates: [c1, ctrl2] },
          styles: { style: 'dashed', dashedValue: [3, 3], color: hexToRgba(lineColor, 0.35), size: 1 },
        },
      ];
    },
  });

  // 19. Text Note (1-click plain chart text)
  registerOverlay({
    name: 'textNote',
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length === 0) return [];
      const [c0] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#ececed';
      const cfg = normalizeDrawingConfig('textNote', overlay.extendData, defaultColor);
      return [
        {
          type: 'text',
          attrs: {
            x: c0.x,
            y: c0.y,
            text: cfg.text || '文字标注',
            align: 'left',
            baseline: 'middle',
          },
          styles: {
            style: 'fill',
            color: cfg.color || defaultColor,
            backgroundColor: 'transparent',
            borderSize: 0,
            size: Math.max(12, Math.round((cfg.lineWidth ?? 1.5) * 8)),
          },
        },
      ];
    },
  });

  // 20. Simple Annotation (1-click callout bubble)
  registerOverlay({
    name: 'simpleAnnotation',
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length === 0) return [];
      const [c0] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('simpleAnnotation', overlay.extendData, defaultColor);
      const accentColor = cfg.color || defaultColor;
      const text = cfg.text || '关键位';
      const startX = c0.x;
      const startY = c0.y - 6;
      const lineEndY = startY - 40;
      const arrowEndY = lineEndY - 5;
      return [
        {
          type: 'line',
          ignoreEvent: true,
          attrs: {
            coordinates: [
              { x: startX, y: startY },
              { x: startX, y: lineEndY },
            ],
          },
          styles: {
            style: 'dashed',
            dashedValue: [3, 3],
            color: accentColor,
            size: 1,
          },
        },
        {
          type: 'polygon',
          ignoreEvent: true,
          attrs: {
            coordinates: [
              { x: startX, y: lineEndY },
              { x: startX - 4, y: arrowEndY },
              { x: startX + 4, y: arrowEndY },
            ],
          },
          styles: {
            style: 'fill',
            color: accentColor,
            borderSize: 0,
          },
        },
        {
          type: 'text',
          attrs: {
            x: startX,
            y: arrowEndY - 1,
            text,
            align: 'center',
            baseline: 'bottom',
          },
          styles: {
            style: 'fill',
            color: '#ffffff',
            backgroundColor: hexToRgba(accentColor, 0.92),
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

  // 21. Note Pin (1-click)
  registerOverlay({
    name: 'notePin',
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length === 0) return [];
      const [c0] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#2962ff';
      const cfg = normalizeDrawingConfig('notePin', overlay.extendData, defaultColor);
      const color = cfg.color || defaultColor;
      return [
        {
          type: 'circle',
          attrs: { x: c0.x, y: c0.y, r: 4 },
          styles: { style: 'fill', color, borderSize: 0 },
        },
        {
          type: 'text',
          attrs: { x: c0.x + 10, y: c0.y - 10, text: cfg.text || '注释', align: 'left', baseline: 'bottom' },
          styles: {
            style: 'fill',
            color: '#ffffff',
            backgroundColor: hexToRgba(color, 0.92),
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

  // 22. Signpost (1-click)
  registerOverlay({
    name: 'signpost',
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length === 0) return [];
      const [c0] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('signpost', overlay.extendData, defaultColor);
      const color = cfg.color || defaultColor;
      return [
        {
          type: 'line',
          attrs: {
            coordinates: [
              { x: c0.x, y: c0.y },
              { x: c0.x, y: c0.y - 26 },
            ],
          },
          styles: { style: 'solid', color, size: 1.5 },
        },
        {
          type: 'text',
          attrs: { x: c0.x, y: c0.y - 26, text: cfg.text || '指示牌', align: 'center', baseline: 'bottom' },
          styles: {
            style: 'stroke_fill',
            color: '#ffffff',
            backgroundColor: hexToRgba(color, 0.9),
            borderColor: color,
            borderSize: 1,
            borderRadius: 4,
            size: 11,
            paddingLeft: 8,
            paddingRight: 8,
            paddingTop: 3,
            paddingBottom: 3,
          },
        },
      ];
    },
  });

  // 23. Callout (2-click)
  registerOverlay({
    name: 'callout',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length === 0) return [];
      const c0 = coordinates[0];
      const c1 = coordinates[1] ?? { x: c0.x + 36, y: c0.y - 36 };
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('callout', overlay.extendData, defaultColor);
      const color = cfg.color || defaultColor;
      return [
        {
          type: 'line',
          attrs: { coordinates: [c0, c1] },
          styles: { style: cfg.lineStyle ?? 'solid', dashedValue: [3, 3], color, size: cfg.lineWidth ?? 1.5 },
        },
        {
          type: 'circle',
          ignoreEvent: true,
          attrs: { x: c0.x, y: c0.y, r: 3.5 },
          styles: { style: 'fill', color, borderSize: 0 },
        },
        {
          type: 'text',
          attrs: { x: c1.x, y: c1.y, text: cfg.text || '备注说明', align: 'center', baseline: 'middle' },
          styles: {
            style: 'stroke_fill',
            color: '#ffffff',
            backgroundColor: hexToRgba(color, 0.9),
            borderColor: color,
            borderSize: 1,
            borderRadius: 5,
            size: 11,
            paddingLeft: 8,
            paddingRight: 8,
            paddingTop: 4,
            paddingBottom: 4,
          },
        },
      ];
    },
  });

  // 24. Price Label (1-click in-chart price flag)
  registerOverlay({
    name: 'priceLabel',
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length === 0) return [];
      const [c0] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('priceLabel', overlay.extendData, defaultColor);
      const color = cfg.color || defaultColor;
      const val = overlay.points[0]?.value;
      const precision = chart.getSymbol()?.pricePrecision ?? 2;
      const priceText =
        typeof val === 'number' && Number.isFinite(val) ? val.toFixed(precision) : '';
      const text = cfg.text ? `${cfg.text} ${priceText}` : priceText || '--';

      return [
        {
          type: 'line',
          ignoreEvent: true,
          attrs: {
            coordinates: [
              { x: c0.x, y: c0.y },
              { x: c0.x + 14, y: c0.y - 12 },
            ],
          },
          styles: { style: 'solid', color, size: 1.4 },
        },
        {
          type: 'text',
          attrs: { x: c0.x + 14, y: c0.y - 12, text, align: 'left', baseline: 'middle' },
          styles: {
            style: 'fill',
            color: '#ffffff',
            backgroundColor: hexToRgba(color, 0.94),
            borderRadius: 4,
            size: 11,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2.5,
            paddingBottom: 2.5,
          },
        },
      ];
    },
  });

  // 25. Simple Tag (1-click horizontal line + Y-axis badge)
  registerOverlay({
    name: 'simpleTag',
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length === 0) return [];
      const [c0] = coordinates;
      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('simpleTag', overlay.extendData, defaultColor);
      const lineColor = cfg.color || defaultColor;
      const lineSize = cfg.lineWidth ?? 1.5;
      const lineStyle = cfg.lineStyle ?? 'dashed';
      return [
        {
          type: 'line',
          attrs: {
            coordinates: [
              { x: 0, y: c0.y },
              { x: bounding.width, y: c0.y },
            ],
          },
          styles: {
            style: lineStyle,
            dashedValue: [4, 4],
            color: lineColor,
            size: lineSize,
          },
        },
      ];
    },
    createYAxisFigures: ({ chart, overlay, coordinates, bounding, yAxis }) => {
      if (coordinates.length === 0) return [];
      const val = overlay.points[0]?.value;
      const precision = chart.getSymbol()?.pricePrecision ?? 2;
      const priceText =
        typeof val === 'number' && Number.isFinite(val)
          ? chart
              .getDecimalFold()
              .format(chart.getThousandsSeparator().format(val.toFixed(precision)))
          : '';
      if (!priceText) return [];

      const defaultColor =
        overlay.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
      const cfg = normalizeDrawingConfig('simpleTag', overlay.extendData, defaultColor);
      const bgColor = cfg.color || defaultColor;
      const text = cfg.text ? `${cfg.text} ${priceText}` : priceText;
      const isFromZero = yAxis?.isFromZero() ?? false;
      const x = isFromZero ? 0 : bounding.width;
      const align = isFromZero ? 'left' : 'right';

      return [
        {
          type: 'text',
          attrs: {
            x,
            y: coordinates[0].y,
            text,
            align,
            baseline: 'middle',
          },
          styles: {
            style: 'fill',
            color: '#ffffff',
            backgroundColor: bgColor,
            borderRadius: 4,
            size: 11,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 2,
            paddingBottom: 2,
          },
        },
      ];
    },
  });

  // 26. Flag Mark (1-click)
  registerOverlay({
    name: 'flagMark',
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length === 0) return [];
      const [c0] = coordinates;
      const cfg = normalizeDrawingConfig('flagMark', overlay.extendData, '#f23645');
      const color = cfg.color || '#f23645';
      const topY = c0.y - 26;
      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: {
            coordinates: [
              { x: c0.x, y: c0.y },
              { x: c0.x, y: topY },
            ],
          },
          styles: { style: 'solid', color, size: 1.6 },
        },
        {
          type: 'polygon',
          attrs: {
            coordinates: [
              { x: c0.x, y: topY },
              { x: c0.x + 18, y: topY + 6 },
              { x: c0.x, y: topY + 13 },
            ],
          },
          styles: { style: 'fill', color, borderSize: 0 },
        },
      ];
      if (cfg.text) {
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: { x: c0.x + 22, y: topY + 6, text: cfg.text, align: 'left', baseline: 'middle' },
          styles: { style: 'fill', color, backgroundColor: 'transparent', borderSize: 0, size: 11 },
        });
      }
      return figures;
    },
  });
}
