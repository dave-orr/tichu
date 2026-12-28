import { useState } from 'react';
import { Card as CardType, cardId } from '@tichu/shared';
import CardComponent from './Card.js';
import { CardFan } from './compact/CardFan.js';
import { usePhoneLayout } from '../layout.js';

type Props = {
  cards: CardType[];
  decided: boolean;
  onDecide: (call: boolean) => void;
  otherCallers?: string[];
  waitingOn?: string[];
};

export default function GrandTichuPrompt({ cards, decided, onDecide, otherCallers = [], waitingOn = [] }: Props) {
  const [showConfirm, setShowConfirm] = useState(false);
  // Phone layout: the eight cards in two rows of four (one row sideways), big enough to read,
  // and full-width buttons.
  const { compact, landscape } = usePhoneLayout();
  const h3 = compact ? 'text-[26px] leading-tight' : 'text-4xl';
  const body = compact ? 'text-base' : 'text-3xl';
  const cardsView = compact ? (
    // Sideways: all eight in one row.
    <div className={`grid ${landscape ? 'grid-cols-8' : 'grid-cols-4'} gap-2 w-fit mx-auto`}>
      {cards.map(card => (
        <CardFan key={cardId(card)} cards={[card]} combo={null} cardW={landscape ? 76 : 84} maxWidth={84} glow={false} />
      ))}
    </div>
  ) : (
    <div className="flex justify-center flex-wrap gap-1">
      {cards.map(card => (
        <CardComponent key={cardId(card)} card={card} />
      ))}
    </div>
  );
  const buttons = compact ? 'flex gap-3 w-full max-w-sm mx-auto [&>button]:flex-1 [&>button]:py-3 [&>button]:text-lg' : 'inline-grid grid-cols-2 gap-4';

  if (decided) {
    return (
      <div className="text-center">
        <h3 className={`${h3} font-bold mb-4 text-yellow-400`}>Grand Tichu</h3>
        <p className={`text-gray-300 ${body}`}>
          {waitingOn.length > 0
            ? `Waiting for ${waitingOn.join(', ')}...`
            : 'Waiting for other players to decide...'}
        </p>
        <div className="mt-4">{cardsView}</div>
      </div>
    );
  }

  const handleCallClick = () => {
    setShowConfirm(true);
  };

  return (
    <div className="text-center space-y-4">
      <h3 className={`${h3} font-bold text-yellow-400`}>Grand Tichu?</h3>
      <p className={`text-gray-300 ${body}`}>
        You've seen your first 8 cards. Call Grand Tichu for +200/-200 points.
      </p>
      {cardsView}
      {showConfirm ? (
        <div className="space-y-2">
          <div className={`${body} text-yellow-400`}>
            {otherCallers.length > 0
              ? `${otherCallers.join(', ')} already called Grand Tichu. Still call?`
              : 'Call Grand Tichu? This is for +200/-200 points.'}
          </div>
          <div className={buttons}>
            <button
              onClick={() => { onDecide(true); setShowConfirm(false); }}
              className="py-2 px-6 btn btn-tichu"
            >
              Yes, Grand Tichu!
            </button>
            <button
              onClick={() => setShowConfirm(false)}
              className="py-2 px-6 btn btn-quiet"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className={`${buttons} mt-4`}>
          <button
            onClick={handleCallClick}
            className="py-2 px-6 btn btn-tichu"
          >
            Grand Tichu!
          </button>
          <button
            onClick={() => onDecide(false)}
            className="py-2 px-6 btn btn-decline"
          >
            Decline
          </button>
        </div>
      )}
    </div>
  );
}
