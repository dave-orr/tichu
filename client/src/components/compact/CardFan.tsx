import { type Card as CardType, type Combo, cardId } from '@tichu/shared';
import CardComponent from '../Card.js';
import { isPhoenix, sortForDisplay } from '../SeatPlay.js';

const BASE_W = 96;
const BASE_H = 144;

/** A play as a row of overlapping cards, each `cardW` wide, squeezed to fit `maxWidth`. */
export function CardFan({ cards, combo, cardW, maxWidth, glow = true }: {
  cards: CardType[];
  combo: Combo | null;
  cardW: number;
  maxWidth: number;
  glow?: boolean;
}) {
  const sorted = sortForDisplay(cards, combo);
  const scale = cardW / BASE_W;
  const cardH = BASE_H * scale;
  const step = sorted.length > 1 ? Math.min(cardW * 0.62, (maxWidth - cardW) / (sorted.length - 1)) : 0;
  // A Phoenix standing in for a card of a pair, straight… glows, as on the desktop table.
  const glowPhoenix = glow && cards.length > 1;
  return (
    <div className="relative" style={{ width: cardW + step * (sorted.length - 1), height: cardH }}>
      {sorted.map((card, i) => (
        <div
          key={cardId(card)}
          className={`absolute top-0 ${glowPhoenix && isPhoenix(card) ? 'phoenix-glow' : ''}`}
          style={{ left: i * step, width: cardW, height: cardH }}
        >
          <div className="origin-top-left pointer-events-none" style={{ transform: `scale(${scale})`, width: BASE_W, height: BASE_H }}>
            <CardComponent card={card} />
          </div>
        </div>
      ))}
    </div>
  );
}
