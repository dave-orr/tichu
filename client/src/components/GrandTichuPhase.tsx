import type { Card as CardType, ClientGameState } from '@tichu/shared';
import ScoreBoard from './ScoreBoard.js';
import SeatingDiagram from './SeatingDiagram.js';
import GrandTichuPrompt from './GrandTichuPrompt.js';
import GameAnnouncements from './GameAnnouncement.js';
import CompactScoreBar from './compact/CompactScoreBar.js';
import { useCompactLayout } from '../layout.js';
import type { GameEvent } from './GameAnnouncement.js';

type Props = {
  gameState: ClientGameState;
  cards: CardType[];
  decided: boolean;
  onDecide: (call: boolean) => void;
  gameEvents: GameEvent[];
};

export default function GrandTichuPhase({ gameState, cards, decided, onDecide, gameEvents }: Props) {
  const compact = useCompactLayout();
  const prompt = (
    <GrandTichuPrompt
      cards={cards}
      decided={decided}
      onDecide={onDecide}
      otherCallers={gameState.players
        .filter(p => p.seat !== gameState.mySeat && p.tichuCall === 'grand')
        .map(p => p.name)}
      waitingOn={gameState.players
        .filter(p => p.seat !== gameState.mySeat && !p.grandTichuDecided)
        .map(p => p.name)}
    />
  );
  if (compact) {
    // Phone: a slim score bar on top (the gear sits to its right), then the prompt.
    return (
      <>
        <GameAnnouncements events={gameEvents} />
        <div className="h-full overflow-y-auto flex flex-col p-2">
          <div className="flex items-center pr-12">
            <CompactScoreBar gameState={gameState} />
          </div>
          <div className="my-auto py-4">{prompt}</div>
        </div>
      </>
    );
  }
  return (
    <>
      <GameAnnouncements events={gameEvents} />
      {/* h-full (not min-h-screen): sized by the FitToViewport scaler. m-auto
          centers while still allowing scroll if content overflows the box. */}
      <div className="h-full overflow-y-auto flex p-4">
        <div className="m-auto w-full max-w-5xl">
          <div className="flex items-start justify-center gap-4">
            <ScoreBoard gameState={gameState} />
            <SeatingDiagram gameState={gameState} />
          </div>
          <div className="mt-6">
            {prompt}
          </div>
        </div>
      </div>
    </>
  );
}
