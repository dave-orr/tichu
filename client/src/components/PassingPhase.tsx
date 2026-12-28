import type { Card as CardType, Seat, ClientGameState } from '@tichu/shared';
import { cardId } from '@tichu/shared';
import ScoreBoard from './ScoreBoard.js';
import SeatingDiagram from './SeatingDiagram.js';
import PassCards from './PassCards.js';
import CardComponent from './Card.js';
import Hand from './Hand.js';
import GameAnnouncements from './GameAnnouncement.js';
import CompactHand from './compact/CompactHand.js';
import CompactScoreBar from './compact/CompactScoreBar.js';
import { CardFan } from './compact/CardFan.js';
import { usePhoneLayout } from '../layout.js';
import type { GameEvent } from './GameAnnouncement.js';

export type PassRecord = {
  left: { card: CardType; playerName: string };
  partner: { card: CardType; playerName: string };
  right: { card: CardType; playerName: string };
};

type Props = {
  gameState: ClientGameState;
  myHand: CardType[];
  mySeat: Seat;
  playerNames: string[];
  hasPassed: boolean;
  playerName: string;
  passRecord: PassRecord | null;
  onPass: (left: CardType, partner: CardType, right: CardType) => void;
  onUndoPass: () => void;
  gameEvents: GameEvent[];
};

export default function PassingPhase({
  gameState, myHand, mySeat, playerNames, hasPassed, playerName, passRecord, onPass, onUndoPass, gameEvents,
}: Props) {
  const { compact, landscape, width: canvasWidth } = usePhoneLayout();
  // Phone: a slim score bar instead of the score box and seating diagram
  // (the pass slots name who sits where).
  const header = compact ? (
    <div className="flex items-center pr-12">
      <CompactScoreBar gameState={gameState} />
    </div>
  ) : (
    <div className="flex items-start justify-center gap-4">
      <ScoreBoard gameState={gameState} />
      <SeatingDiagram gameState={gameState} />
    </div>
  );
  const pad = compact ? 'p-2' : 'p-4';
  if (!hasPassed) {
    return (
      <>
        <GameAnnouncements events={gameEvents} />
        {/* h-full (not min-h-screen): sized by the FitToViewport scaler. m-auto
            centers while still allowing scroll if content overflows the box. */}
        <div className={`h-full overflow-y-auto flex ${compact ? 'flex-col' : ''} ${pad}`}>
          {compact && header}
          <div className={`${compact ? 'flex-1 flex flex-col' : 'm-auto'} max-w-5xl w-full`}>
            {!compact && header}
            <div className={compact ? 'flex-1 flex flex-col pt-2' : 'mt-6'}>
              <PassCards
                hand={myHand}
                mySeat={mySeat}
                playerNames={playerNames}
                initialSelections={passRecord ? {
                  left: passRecord.left.card,
                  partner: passRecord.partner.card,
                  right: passRecord.right.card,
                } : undefined}
                mirrored={gameState.settings.mirrorTable}
                onPass={onPass}
              />
            </div>
          </div>
        </div>
      </>
    );
  }

  // Passes are applied the moment the last player locks in, so an undo is
  // only possible while at least one other player is still choosing.
  const waiting = gameState.players
    .filter(p => p.seat !== gameState.mySeat && !p.passedCards)
    .map(p => p.name);
  const canUndo = waiting.length > 0;
  const kept = passRecord
    ? myHand.filter(c => {
        const id = cardId(c);
        return id !== cardId(passRecord.left.card) &&
          id !== cardId(passRecord.partner.card) &&
          id !== cardId(passRecord.right.card);
      })
    : myHand;

  return (
    <>
      <GameAnnouncements events={gameEvents} />
      <div className={`h-full overflow-y-auto flex ${compact ? 'flex-col' : ''} ${pad}`}>
        {compact && header}
        <div className={`${compact ? 'flex-1 flex flex-col justify-end' : 'm-auto'} max-w-5xl w-full text-center`}>
          {!compact && header}
          <p className={compact ? 'mt-2 mb-3 text-gray-300 text-base' : 'mt-6 mb-4 text-gray-300 text-3xl'}>
            {waiting.length > 0
              ? `Waiting for ${waiting.join(', ')}...`
              : 'Waiting for other players to pass cards...'}
          </p>
          {passRecord && (
            <div className={`flex justify-center ${compact ? 'gap-4' : 'gap-6'} mb-4`}>
              {(gameState.settings.mirrorTable
                ? [passRecord.right, passRecord.partner, passRecord.left]
                : [passRecord.left, passRecord.partner, passRecord.right]).map((p, i) => (
                <div key={i} className="text-center">
                  <div className={`${compact ? 'text-sm max-w-[96px] truncate' : 'text-2xl'} text-gray-400 mb-1`}>To {p.playerName}</div>
                  {compact
                    ? <CardFan cards={[p.card]} combo={null} cardW={68} maxWidth={68} glow={false} />
                    : <CardComponent card={p.card} />}
                </div>
              ))}
            </div>
          )}
          {compact ? (
            <CompactHand cards={kept} selectedCards={new Set()} disabled width={canvasWidth - 16} maxRows={landscape ? 1 : 2} maxCardWidth={landscape ? 78 : undefined} />
          ) : (
            <Hand
              cards={kept}
              selectedCards={new Set()}
              onToggleCard={() => {}}
              disabled
              large
            />
          )}
          {!compact && <div className="text-center text-3xl text-gray-400 mt-1">{playerName}</div>}
          {canUndo && (
            <button
              onClick={onUndoPass}
              className={`mt-4 btn btn-quiet ${compact ? 'py-3 px-10 text-lg' : 'py-2 px-8'}`}
            >
              Undo Pass
            </button>
          )}
        </div>
      </div>
    </>
  );
}
