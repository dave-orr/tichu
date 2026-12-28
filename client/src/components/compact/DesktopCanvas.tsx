import type { ReactNode } from 'react';
import { COMPACT_DESIGN_WIDTH, CompactLayoutContext, useCompactLayout } from '../../layout.js';

/**
 * For a desktop-only screen inside the phone layout (the hand review, which
 * lays four hands out around a table): draw it on a desktop-width canvas
 * shrunk to the phone's width, as the whole game used to be, rather than
 * clipping it. Outside the phone layout it renders its children unchanged.
 */
export default function DesktopCanvas({ width = 1300, children }: { width?: number; children: ReactNode }) {
  const compact = useCompactLayout();
  if (!compact) return <>{children}</>;
  const scale = COMPACT_DESIGN_WIDTH / width;
  return (
    <CompactLayoutContext.Provider value={false}>
      <div className="h-full w-full overflow-clip" data-layout="desktop">
        <div
          className="h-full"
          style={{ width: `${100 / scale}%`, height: `${100 / scale}%`, transform: `scale(${scale})`, transformOrigin: 'top left' }}
        >
          {children}
        </div>
      </div>
    </CompactLayoutContext.Provider>
  );
}
