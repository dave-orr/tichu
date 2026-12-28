import type { ReactNode } from 'react';
import { Card as CardType, cardId } from '@tichu/shared';
import CardComponent from '../Card.js';
import type { HandTag } from '../Hand.js';

type Props = {
  cards: CardType[];
  selectedCards: ReadonlySet<string>;
  onToggleCard?: (card: CardType) => void;
  disabled?: boolean;
  /** Width the hand may use (px, in the 400px compact design). */
  width: number;
  /** Badges on particular cards, keyed by cardId (who passed it to you). */
  tags?: ReadonlyMap<string, HandTag>;
  /** Largest card width to use (px); a short hand may grow up to it. */
  maxCardWidth?: number;
  /** At most this many rows (a sideways phone has room for only one). */
  maxRows?: 1 | 2;
  /** Extra content per card, drawn over its top-right corner. */
  badge?: (card: CardType) => ReactNode;
};

/** The default card (Card.tsx) is 96×144; compact hands draw it scaled. */
const BASE_W = 96;
const BASE_H = 144;
/** A hand longer than this splits into two overlapping rows. */
const ONE_ROW_MAX = 8;
/** Gap between neighbouring cards when there's room to spare (px). */
const SPARE_GAP = 4;
/** How much of the back row shows above the front row (fraction of card height). */
const BACK_ROW_SHOWS = 0.5;
/** Room above the hand for a selected card to lift into (px). */
const LIFT_ROOM = 14;
const ARROW_TURN: Record<HandTag['toward'], number> = { right: 0, up: -90, left: 180 };

/** Card width and layout for a hand of `n` cards in `width` px. */
export function compactHandLayout(n: number, width: number, maxCardWidth = 84, maxRows: 1 | 2 = 2) {
  const rows = n > ONE_ROW_MAX && maxRows === 2 ? [Math.ceil(n / 2), Math.floor(n / 2)] : [n];
  const longest = rows[0];
  // As big as fits with every card still showing a tappable strip: a full
  // row may overlap, but each card keeps at least ~55% of its width.
  const fitW = longest > 1 ? width / (1 + (longest - 1) * 0.55) : width;
  const cardW = Math.floor(Math.min(maxCardWidth, fitW));
  const cardH = Math.round(cardW * (BASE_H / BASE_W));
  const rowStep = Math.round(cardH * BACK_ROW_SHOWS);
  const height = LIFT_ROOM + cardH + (rows.length - 1) * rowStep;
  return { rows, cardW, cardH, rowStep, height };
}

/**
 * The player's own hand on a phone. Fourteen cards in one row of a phone's
 * width would leave each a sliver too thin to read or tap, so a long hand
 * splits into two rows, low cards behind, high cards in front, each card
 * showing its corner index and a strip wide enough for a fingertip.
 */
export default function CompactHand({ cards, selectedCards, onToggleCard, disabled, width, tags, maxCardWidth, maxRows, badge }: Props) {
  const { rows, cardW, cardH, rowStep, height } = compactHandLayout(cards.length, width, maxCardWidth, maxRows);
  const scale = cardW / BASE_W;
  let start = 0;
  const rowCards = rows.map(n => { const r = cards.slice(start, start + n); start += n; return r; });

  return (
    <div className="relative mx-auto" style={{ width, height }}>
      {rowCards.map((row, r) => {
        const step = row.length > 1 ? Math.min(cardW + SPARE_GAP, (width - cardW) / (row.length - 1)) : 0;
        const rowWidth = cardW + step * (row.length - 1);
        const left0 = (width - rowWidth) / 2;
        return row.map((card, i) => {
          const id = cardId(card);
          const selected = selectedCards.has(id);
          const tag = tags?.get(id);
          return (
            <div
              key={id}
              className="compact-hand-card absolute transition-[left,top] duration-200"
              style={{ left: left0 + i * step, top: LIFT_ROOM + r * rowStep, width: cardW, height: cardH }}
              onClick={disabled || !onToggleCard ? undefined : () => onToggleCard(card)}
            >
              <div className="origin-top-left" style={{ transform: `scale(${scale})`, width: BASE_W, height: BASE_H }}>
                <CardComponent card={card} selected={selected} />
              </div>
              {tag && (
                <div
                  title={tag.title}
                  aria-label={tag.title}
                  className={`absolute right-1 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-ochre text-ink shadow-[0_2px_0_rgb(var(--c-ochre-dark))] pointer-events-none transition-transform duration-150 ${selected ? '-translate-y-2.5' : ''}`}
                  style={{ top: 4 }}
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" style={{ transform: `rotate(${ARROW_TURN[tag.toward]}deg)` }} fill="none" stroke="currentColor" strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M4 12h15M13 6l6 6-6 6" />
                  </svg>
                </div>
              )}
              {badge?.(card)}
            </div>
          );
        });
      })}
    </div>
  );
}
