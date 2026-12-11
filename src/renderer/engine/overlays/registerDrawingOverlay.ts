import {
  getFigureClass,
  registerFigure,
  registerOverlay as registerKlineOverlay,
  type Chart,
  type Overlay,
  type OverlayFigure,
  type OverlayTemplate,
} from 'klinecharts';
import { applyDrawingTextStyle } from './drawingTextStyle.js';

const INERT_PREFIX = 'inert_';
const INERT_BASE_TYPES = ['line', 'rect', 'polygon', 'circle', 'arc', 'path'];
let inertFiguresRegistered = false;

/**
 * klinecharts still hit-tests figures marked `ignoreEvent: true`: they take the
 * press and select the drawing, but drop its onSelected / onPressedMoveStart
 * callbacks, so clicking an arrow or label left a drawing selected with no
 * floating bar. Labels become ordinary figures, so clicking one selects its
 * drawing. Decorative shapes (arrows, guides, fills) are swapped for inert
 * copies that draw the same and never report a hit, so the click reaches
 * whatever lies beneath.
 */
function ensureInertFigures(): void {
  if (inertFiguresRegistered) return;
  inertFiguresRegistered = true;
  for (const base of INERT_BASE_TYPES) {
    const Base = getFigureClass(base);
    if (!Base) continue;
    registerFigure({
      name: `${INERT_PREFIX}${base}`,
      draw: (ctx, attrs, styles) => new Base({ name: base, attrs, styles }).draw(ctx),
      checkEventOn: () => false,
    });
  }
}

function makeInert<E>(
  figures: OverlayFigure | OverlayFigure[],
  chart: Chart,
  overlay: Overlay<E>,
): OverlayFigure | OverlayFigure[] {
  const list = Array.isArray(figures) ? figures : [figures];
  if (!list.some((f) => f.ignoreEvent === true)) return figures;
  // Inert types get no style defaults from klinecharts, so merge the base
  // type's defaults in here, in the same order klinecharts would.
  const defaults = chart.getStyles().overlay as unknown as Record<string, object | undefined>;
  const own = overlay.styles as unknown as Record<string, object | undefined> | null;
  return list.map((f) => {
    if (f.ignoreEvent !== true) return f;
    if (f.type === 'text') return { ...f, ignoreEvent: false };
    if (!INERT_BASE_TYPES.includes(f.type)) return f;
    return {
      ...f,
      type: `${INERT_PREFIX}${f.type}`,
      styles: { ...defaults?.[f.type], ...own?.[f.type], ...(f.styles as object | undefined) },
    };
  });
}

/** registerOverlay for drawing tools: same template, plus the drawing's text style. */
export function registerOverlay<E = unknown>(template: OverlayTemplate<E>): void {
  const create = template.createPointFigures;
  if (!create) {
    registerKlineOverlay(template);
    return;
  }
  ensureInertFigures();
  registerKlineOverlay<E>({
    ...template,
    createPointFigures: (params) =>
      makeInert(
        applyDrawingTextStyle(
          template.name,
          create(params),
          params.overlay.extendData,
          params.chart.getStyles()?.overlay?.text?.weight,
        ),
        params.chart,
        params.overlay,
      ),
  });
}
