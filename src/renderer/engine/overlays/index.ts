import { registerFibGannOverlays } from './fibGannOverlays.js';
import { registerLineOverlays } from './lineOverlays.js';
import { registerPatternOverlays } from './patternOverlays.js';
import { registerPredictionOverlays } from './predictionOverlays.js';
import { registerShapeAnnotationOverlays } from './shapeAnnotationOverlays.js';

let customOverlaysInitialized = false;

export function registerAllCustomOverlays(): void {
  if (customOverlaysInitialized) return;
  customOverlaysInitialized = true;

  registerLineOverlays();
  registerFibGannOverlays();
  registerPatternOverlays();
  registerPredictionOverlays();
  registerShapeAnnotationOverlays();
}
