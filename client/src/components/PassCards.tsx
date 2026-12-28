import { useEffect, useRef, useState } from 'react';
import { Card as CardType, cardId, getLeftSeat, getPartnerSeat, getRightSeat, Seat } from '@tichu/shared';
import CardComponent from './Card.js';
import Hand from './Hand.js';
import CompactHand from './compact/CompactHand.js';
import { CardFan } from './compact/CardFan.js';
import { usePhoneLayout } from '../layout.js';

/** Who a card goes to: `left` is always seat +3 and `right` seat +1, wherever the table draws them. */
type PassTarget = 'left' | 'partner' | 'right';

type Props = {
  hand: CardType[];
  mySeat: Seat;
  playerNames: string[];
  /** Pre-fill the slots (e.g. after undoing a pass) so the player can tweak
      rather than start over. Cards no longer in hand are ignored. */
  initialSelections?: Record<PassTarget, CardType | null>;
  /** The table is drawn mirrored: the +1 opponent sits on screen left. */
  mirrored?: boolean;
  onPass: (left: CardType, partner: CardType, right: CardType) => void;
};

export default function PassCards({ hand, mySeat, playerNames, initialSelections, mirrored, onPass }: Props) {
  // Slots are laid out as the table is drawn: screen-left opponent, partner,
  // screen-right opponent. On a mirrored table that puts the +1 opponent
  // (`right`) on the left.
  const screenLeft: PassTarget = mirrored ? 'right' : 'left';
  const screenRight: PassTarget = mirrored ? 'left' : 'right';
  /** Order clicked cards fill the slots: both opponents (screen left first), then partner. */
  const FILL_ORDER: PassTarget[] = [screenLeft, screenRight, 'partner'];

  const [selections, setSelections] = useState<Record<PassTarget, CardType | null>>(() => {
    const handIds = new Set(hand.map(cardId));
    const inHand = (card: CardType | null | undefined) =>
      card && handIds.has(cardId(card)) ? card : null;
    return {
      left: inHand(initialSelections?.left),
      partner: inHand(initialSelections?.partner),
      right: inHand(initialSelections?.right),
    };
  });
  const [currentTarget, setCurrentTarget] = useState<PassTarget>(() => {
    const handIds = new Set(hand.map(cardId));
    const filled = (t: PassTarget) => {
      const card = initialSelections?.[t];
      return !!card && handIds.has(cardId(card));
    };
    return FILL_ORDER.find(t => !filled(t)) ?? FILL_ORDER[0];
  });
  const [dragOverTarget, setDragOverTarget] = useState<PassTarget | null>(null);
  /** A filled slot whose card was clicked: clicking another slot moves it there (swapping if occupied). */
  const [pickedSlot, setPickedSlot] = useState<PassTarget | null>(null);

  // The table can be flipped mid-pass: point at the first empty slot in the
  // new on-screen order, so the next click still fills from the left.
  const prevMirrored = useRef(mirrored);
  useEffect(() => {
    if (prevMirrored.current === mirrored) return;
    prevMirrored.current = mirrored;
    const next = FILL_ORDER.find(t => !selections[t]);
    if (next) setCurrentTarget(next);
  }, [mirrored]); // eslint-disable-line react-hooks/exhaustive-deps

  const leftSeat = getLeftSeat(mySeat);
  const partnerSeat = getPartnerSeat(mySeat);
  const rightSeat = getRightSeat(mySeat);

  const selectedIds = new Set(
    Object.values(selections).filter(Boolean).map(c => cardId(c!))
  );

  const handleCardClick = (card: CardType) => {
    setPickedSlot(null);
    const id = cardId(card);

    for (const target of ['left', 'partner', 'right'] as PassTarget[]) {
      if (selections[target] && cardId(selections[target]!) === id) {
        setSelections(s => ({ ...s, [target]: null }));
        setCurrentTarget(target);
        return;
      }
    }

    setSelections(s => ({ ...s, [currentTarget]: card }));

    const nextTargetIdx = FILL_ORDER.indexOf(currentTarget);
    for (let i = 1; i <= 3; i++) {
      const next = FILL_ORDER[(nextTargetIdx + i) % 3];
      const updatedSelections = { ...selections, [currentTarget]: card };
      if (!updatedSelections[next]) {
        setCurrentTarget(next);
        break;
      }
    }
  };

  /** Click a filled slot to pick its card up, then another slot to move it there
      (swapping with whatever that slot holds); click it again to put it down. */
  const handleSlotClick = (target: PassTarget) => {
    if (pickedSlot && pickedSlot !== target) {
      const newSelections = {
        ...selections,
        [target]: selections[pickedSlot],
        [pickedSlot]: selections[target],
      };
      setSelections(newSelections);
      setPickedSlot(null);
      setCurrentTarget(FILL_ORDER.find(t => !newSelections[t]) ?? target);
      return;
    }
    if (pickedSlot === target) {
      setPickedSlot(null);
      return;
    }
    if (selections[target]) setPickedSlot(target);
    setCurrentTarget(target);
  };

  const handleDrop = (target: PassTarget, e: React.DragEvent) => {
    e.preventDefault();
    setDragOverTarget(null);
    setPickedSlot(null);
    try {
      const card: CardType = JSON.parse(e.dataTransfer.getData('application/json'));
      const id = cardId(card);

      // If this card is already assigned to another slot, swap: that slot
      // takes whatever card the target slot held (or empties if none).
      const newSelections = { ...selections };
      for (const t of ['left', 'partner', 'right'] as PassTarget[]) {
        if (newSelections[t] && cardId(newSelections[t]!) === id) {
          newSelections[t] = selections[target];
        }
      }

      newSelections[target] = card;
      setSelections(newSelections);

      // Advance currentTarget to next empty slot
      for (const t of FILL_ORDER) {
        if (!newSelections[t]) {
          setCurrentTarget(t);
          return;
        }
      }
    } catch {
      // ignore invalid drag data
    }
  };

  const handleDragOver = (target: PassTarget, e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverTarget(target);
  };

  const handleSlotDragStart = (target: PassTarget, e: React.DragEvent) => {
    const card = selections[target];
    if (!card) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData('application/json', JSON.stringify(card));
    e.dataTransfer.effectAllowed = 'move';
  };

  // Drop a card back onto the hand to remove it from whichever slot holds it.
  const handleHandDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setPickedSlot(null);
    try {
      const card: CardType = JSON.parse(e.dataTransfer.getData('application/json'));
      const id = cardId(card);
      const newSelections = { ...selections };
      let removedTarget: PassTarget | null = null;
      for (const t of ['left', 'partner', 'right'] as PassTarget[]) {
        if (newSelections[t] && cardId(newSelections[t]!) === id) {
          newSelections[t] = null;
          removedTarget = t;
        }
      }
      if (removedTarget) {
        setSelections(newSelections);
        setCurrentTarget(removedTarget);
      }
    } catch {
      // ignore invalid drag data
    }
  };

  const allSelected = selections.left && selections.partner && selections.right;
  const { compact, landscape, width: canvasWidth } = usePhoneLayout();

  if (compact) {
    // Phone: tap cards to fill the three slots (opponents first, then
    // partner); tap a filled slot, then another, to swap. No drag and drop.
    const slotName = { left: leftSeat, partner: partnerSeat, right: rightSeat };
    return (
      <div className="flex-1 flex flex-col gap-3">
        {/* Sideways: title, slots and Confirm share one row above the hand. */}
        <div className={landscape ? 'mt-auto flex items-center justify-center gap-6' : 'contents'}>
        <div className={landscape ? 'text-center w-40' : 'mt-auto text-center'}>
          <h3 className="text-[26px] leading-tight font-bold text-yellow-400">Pass Cards</h3>
          <p className="text-sm text-gray-300">
            {pickedSlot ? 'Tap another slot to move the card there' : 'Tap a card for each player'}
          </p>
        </div>
        <div className="flex justify-center items-end gap-3">
          {([screenLeft, 'partner', screenRight] as PassTarget[]).map(target => (
            <button
              key={target}
              type="button"
              onClick={() => handleSlotClick(target)}
              className={`flex flex-col items-center gap-1 rounded-xl p-1.5 transition-colors ${
                currentTarget === target && !allSelected ? 'bg-yellow-600/25 ring-2 ring-yellow-500' : ''
              } ${target === 'partner' ? '-translate-y-2' : ''}`}
            >
              <span className={`flex items-center gap-0.5 max-w-[100px] text-sm font-bold ${target === 'partner' ? 'text-yellow-400' : 'text-white'}`}>
                {target === screenLeft && <span aria-hidden="true">←</span>}
                <span className="truncate">{playerNames[slotName[target]]}</span>
                {target === screenRight && <span aria-hidden="true">→</span>}
              </span>
              {selections[target] ? (
                <div className={`rounded-lg ${pickedSlot === target ? 'ring-[3px] ring-ochre' : ''}`}>
                  <CardFan cards={[selections[target]!]} combo={null} cardW={68} maxWidth={68} glow={false} />
                </div>
              ) : (
                <div className="w-[68px] h-[102px] border-2 border-dashed border-gray-500 rounded-[10px] flex items-center justify-center text-gray-500 text-xl">
                  ?
                </div>
              )}
            </button>
          ))}
        </div>
        <button
          onClick={() => allSelected && onPass(selections.left!, selections.partner!, selections.right!)}
          disabled={!allSelected}
          className={`btn btn-primary py-3 text-lg ${landscape ? 'px-6' : 'w-full max-w-xs mx-auto'}`}
        >
          Confirm Pass
        </button>
        </div>
        <div className="mt-auto">
          <CompactHand
            cards={hand}
            selectedCards={selectedIds}
            onToggleCard={handleCardClick}
            width={canvasWidth - 16}
            maxRows={landscape ? 1 : 2}
            maxCardWidth={landscape ? 78 : undefined}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <h3 className="text-4xl font-bold text-center text-yellow-400">Pass Cards</h3>
      <p className="text-3xl text-gray-300 text-center">
        {pickedSlot
          ? 'Click another slot to move the card there'
          : 'Select or drag one card to pass to each player'}
      </p>

      {/* Slots use the default card size (the hand is large) so the slots,
          hand and Confirm all fit the design height without scrolling;
          Confirm sits beside the slots and only enables once all three are set. */}
      <div className="flex justify-center items-center gap-8 mb-2">
        {([screenLeft, 'partner', screenRight] as PassTarget[]).map(target => ({
          target,
          label: playerNames[{ left: leftSeat, partner: partnerSeat, right: rightSeat }[target]],
        })).map(({ target, label }) => (
          <div
            key={target}
            className={`text-center cursor-pointer p-2 rounded transition-colors ${
              currentTarget === target ? 'bg-yellow-600/30 ring-2 ring-yellow-500' : ''
            } ${dragOverTarget === target ? 'bg-green-600/30 ring-2 ring-green-400' : ''}`}
            onClick={() => handleSlotClick(target)}
            onDrop={(e) => handleDrop(target, e)}
            onDragOver={(e) => handleDragOver(target, e)}
            onDragLeave={() => setDragOverTarget(null)}
          >
            <div className={`text-2xl font-bold mb-1 ${target === 'partner' ? 'text-yellow-400' : 'text-white'}`}>{label}</div>
            {selections[target] ? (
              <div
                draggable
                onDragStart={(e) => handleSlotDragStart(target, e)}
              >
                <CardComponent card={selections[target]!} selected={pickedSlot === target} />
              </div>
            ) : (
              <div className="w-24 h-36 border-2 border-dashed border-gray-500 rounded-[10px] flex items-center justify-center text-gray-500 text-2xl">
                ?
              </div>
            )}
          </div>
        ))}
        <button
          onClick={() => allSelected && onPass(selections.left!, selections.partner!, selections.right!)}
          disabled={!allSelected}
          className="ml-4 py-3 px-8 btn btn-primary text-2xl"
        >
          Confirm Pass
        </button>
      </div>

      <div
        onDrop={handleHandDrop}
        onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
      >
        <Hand
          cards={hand}
          selectedCards={selectedIds}
          onToggleCard={handleCardClick}
          draggable
          large
          onDragStart={() => {}}
        />
      </div>
    </div>
  );
}
