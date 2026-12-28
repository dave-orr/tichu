import type { CSSProperties } from 'react';
import { type Card as CardType, type Combo, type Seat, cardId, comboLabel, identifyCombo } from '@tichu/shared';
import PlayerName from '../PlayerName.js';
import { CardFan } from './CardFan.js';

type Props = {
  /** This trick's plays, oldest first. */
  plays: { seat: Seat; cards: CardType[] }[];
  /** The combo to beat (the newest play's), if known. */
  combo: Combo | null;
  names: string[];
  width: number;
  /** Height available (px): the cards shrink to fit, and the earlier plays drop out first. */
  height: number;
  /** Wide and short (a sideways phone): the earlier plays sit to the left of the top play, not above it. */
  sideBySide?: boolean;
  /** A just-won trick flying off toward the winner: translate by this offset while fading. */
  sweepOffset?: { x: number; y: number } | null;
};

/**
 * The trick in the middle of the compact table: the play to beat, large,
 * with who played it and what it is, and the two plays before it small and
 * dimmed above it, so the trick's story reads top to bottom.
 */
export default function CompactTrick({ plays, combo, names, width, height, sideBySide = false, sweepOffset }: Props) {
  if (plays.length === 0) return null;
  const top = plays[plays.length - 1];
  // Earlier plays take a row of small cards and a name (~84px); the top
  // play needs its frame and label (~40px) on top of its cards.
  // Side by side, they take width instead, which a sideways phone has.
  const showEarlier = sideBySide || height >= 260;
  const earlier = showEarlier ? plays.slice(-3, -1) : [];
  const roomForTop = height - (earlier.length > 0 && !sideBySide ? 84 : 0) - 40;
  const topMaxWidth = sideBySide && earlier.length > 0 ? width * 0.6 : width;
  const earlierMaxWidth = sideBySide ? (width * 0.4) / Math.max(1, earlier.length) - 12 : width / 2 - 12;
  const preferredW = top.cards.length > 6 ? 60 : top.cards.length > 4 ? 72 : 84;
  const topW = Math.max(40, Math.min(preferredW, Math.floor(roomForTop / 1.5)));
  const topCombo = combo ?? identifyCombo(top.cards);
  return (
    <div
      className={`flex ${sideBySide ? 'flex-row items-end gap-4' : 'flex-col items-center gap-1.5'} ${sweepOffset ? 'seat-play-sweep' : ''}`}
      style={sweepOffset ? ({ '--sx': `${sweepOffset.x}px`, '--sy': `${sweepOffset.y}px` } as CSSProperties) : undefined}
    >
      {earlier.length > 0 && (
        <div className={`flex items-end justify-center gap-3 opacity-60 ${sideBySide ? 'pb-7' : ''}`}>
          {earlier.map(p => (
            <div key={`${p.seat}-${p.cards.map(cardId).join('|')}`} className="flex flex-col items-center gap-0.5">
              <CardFan cards={p.cards} combo={identifyCombo(p.cards)} cardW={40} maxWidth={earlierMaxWidth} glow={false} />
              <PlayerName name={names[p.seat]} className="max-w-[110px] text-[11px] font-semibold text-cream/80" />
            </div>
          ))}
        </div>
      )}
      <div key={top.cards.map(cardId).join('|')} className="seat-play flex flex-col items-center gap-1">
        <div className="rounded-xl bg-cream/10 ring-1 ring-cream/25 p-1.5 shadow-[0_0_24px_rgba(255,248,236,0.12)]">
          <CardFan cards={top.cards} combo={topCombo} cardW={topW} maxWidth={topMaxWidth - 16} />
        </div>
        <div className="flex items-baseline gap-1.5 max-w-full text-[15px]">
          <PlayerName name={names[top.seat]} className="font-display font-semibold text-cream max-w-[150px]" />
          {topCombo && <span className="shrink-0 text-cream/60 font-semibold">· {comboLabel(topCombo)}</span>}
        </div>
      </div>
    </div>
  );
}
