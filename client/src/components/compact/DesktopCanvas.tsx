import type { ReactNode } from 'react';
import { CompactLayoutContext, usePhoneLayout } from '../../layout.js';

/**
 * For a desktop-only screen inside the phone layout (the hand review, which
 * lays four hands out around a table): draw it on a desktop-width canvas
 * shrunk to the phone's width, as the whole game used to be, rather than
 * clipping it. Outside the phone layouts it renders its children unchanged.
 */
export default function DesktopCanvas({ width = 1300, height = 900, children }: { width?: number; height?: number; children: ReactNode }) {
  const phone = usePhoneLayout();
  if (!phone.compact) return <>{children}</>;
  const scale = Math.min(phone.width / width, phone.height / height);
  return (
    <CompactLayoutContext.Provider value={{ compact: false, landscape: false, width: phone.width / scale, height: phone.height / scale }}>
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
