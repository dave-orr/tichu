import { createContext, useContext } from 'react';

/**
 * Phone layouts. The desktop table is a 1300×900 design that FitToViewport
 * shrinks to fit; on a phone that leaves it at 30–45% (8px text,
 * finger-hostile buttons), so phones get their own layouts instead:
 *
 * - portrait: a 400px-wide canvas, scaled to the screen's width;
 * - landscape: a 390px-tall canvas, scaled to the screen's height, as wide
 *   as the screen allows.
 */
export const COMPACT_DESIGN_WIDTH = 400;
export const LANDSCAPE_DESIGN_HEIGHT = 390;

/** True for a narrow, upright viewport (a phone held in portrait). */
export function isCompactViewport(w: number, h: number): boolean {
  return w < 640 && h >= w;
}

/** True for a short, wide viewport (a phone held sideways). */
export function isLandscapePhoneViewport(w: number, h: number): boolean {
  return w > h && h < 500;
}

export type PhoneLayout = {
  /** A phone layout (portrait or landscape) is in use. */
  compact: boolean;
  /** The phone is held sideways. */
  landscape: boolean;
  /** The canvas size, in the layout's own (unscaled) px. */
  width: number;
  height: number;
};

export const CompactLayoutContext = createContext<PhoneLayout>({ compact: false, landscape: false, width: 1300, height: 900 });

/** Whether the in-game UI is using a phone layout (either orientation). */
export function useCompactLayout(): boolean {
  return useContext(CompactLayoutContext).compact;
}

/** The phone layout in use, its orientation and canvas size. */
export function usePhoneLayout(): PhoneLayout {
  return useContext(CompactLayoutContext);
}
