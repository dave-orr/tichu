import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { COMPACT_DESIGN_WIDTH, LANDSCAPE_DESIGN_HEIGHT, CompactLayoutContext, isCompactViewport, isLandscapePhoneViewport } from '../layout.js';

/** The comfortable "design size" of the in-game UI: the bottom row (14-card
 *  hand flanked by the passed/received card trios) sets the width, and the
 *  three panel rows plus the hand and action bar set the height. */
const DESIGN_WIDTH = 1300;
const DESIGN_HEIGHT = 900;
/** The phone layout follows the screen's width, up to a modest zoom on large phones. */
const COMPACT_MAX_SCALE = 1.15;

function useViewportSize() {
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const onResize = () => setSize(prev =>
      prev.w === window.innerWidth && prev.h === window.innerHeight ? prev : { w: window.innerWidth, h: window.innerHeight });
    // Re-read once mounted, and whenever the page's own box changes: on a
    // phone, a lobby wider than the screen widens the layout viewport, and
    // when the game replaces it the viewport narrows again without a resize
    // event, which left the table scaled for the wider page.
    onResize();
    const observer = new ResizeObserver(onResize);
    observer.observe(document.documentElement);
    window.addEventListener('resize', onResize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, []);
  return size;
}

/**
 * Uniformly scales the game UI down so its full design size fits the
 * viewport — small windows (e.g. high-DPI displays at 300% OS scaling, where
 * innerHeight can be ~550px) see the whole table and action buttons with no
 * scrolling or overlap, just proportionally smaller. Windows at least as
 * large as the design size render at scale 1, i.e. exactly as before.
 *
 * A phone gets a phone layout instead (`layout.ts`): held upright, a
 * 400px-wide design scaled to the screen's width, with the height left to
 * fill; held sideways, a 390px-tall design scaled to the screen's height,
 * with the width left to fill. The mode and canvas size are published to
 * the tree through CompactLayoutContext.
 *
 * Children must size themselves with h-full (not h-screen/min-h-screen):
 * inside the scaled subtree, viewport units would resolve against the real
 * viewport and come out too small by the scale factor. Fixed-position
 * overlays are fine as-is — the transform makes them position against this
 * wrapper, whose logical box maps exactly onto the viewport.
 */
export default function FitToViewport({ children }: { children: ReactNode }) {
  const { w, h } = useViewportSize();
  const portrait = isCompactViewport(w, h);
  const landscape = !portrait && isLandscapePhoneViewport(w, h);
  const scale = portrait
    ? Math.min(COMPACT_MAX_SCALE, w / COMPACT_DESIGN_WIDTH)
    : landscape
      ? Math.min(COMPACT_MAX_SCALE, h / LANDSCAPE_DESIGN_HEIGHT)
      : Math.min(1, w / DESIGN_WIDTH, h / DESIGN_HEIGHT);
  const compact = portrait || landscape;
  const layout = useMemo(
    () => ({ compact, landscape, width: w / scale, height: h / scale }),
    [compact, landscape, w, h, scale],
  );
  return (
    <CompactLayoutContext.Provider value={layout}>
      <div className="h-[100dvh] w-screen overflow-clip" data-layout={compact ? 'compact' : undefined}>
        <div
          style={{
            width: `${100 / scale}%`,
            height: `${100 / scale}%`,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}
        >
          {children}
        </div>
      </div>
    </CompactLayoutContext.Provider>
  );
}
