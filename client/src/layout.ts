import { createContext, useContext } from 'react';

/**
 * Phone-portrait layout. The desktop table is a 1300×900 design that
 * FitToViewport shrinks to fit; on a phone held upright that leaves it at
 * about 30% (8px text, finger-hostile buttons), so narrow portrait screens
 * get their own layout instead, built for a 400px-wide canvas.
 */
export const COMPACT_DESIGN_WIDTH = 400;

/** True for a narrow, upright viewport (a phone held in portrait). */
export function isCompactViewport(w: number, h: number): boolean {
  return w < 640 && h >= w;
}

export const CompactLayoutContext = createContext(false);

/** Whether the in-game UI is using the phone-portrait layout. */
export function useCompactLayout(): boolean {
  return useContext(CompactLayoutContext);
}
