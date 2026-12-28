import { useState, useEffect, useRef, useMemo } from 'react';
import type { ClientGameState, RoundResult, Card, Combo } from '@tichu/shared';
import { RANK_NAMES, NormalRank, SUIT_SYMBOLS, MAGIC_SUIT_SYMBOLS, SPECIAL_NAMES, cardId, type ThemeSuits } from '@tichu/shared';
import { detectDragonGift } from '../utils/dragonGift.js';
import { useCompactLayout } from '../layout.js';

export type LogEntry = {
  id: number;
  text: string;
  timestamp: number;
};

function comboName(combo: Combo): string {
  switch (combo.type) {
    case 'single': return 'Single';
    case 'pair': return 'Pair';
    case 'triple': return 'Triple';
    case 'fullHouse': return 'Full House';
    case 'straight': return `${combo.length}-card Straight`;
    case 'consecutivePairs': return `${combo.length / 2} Cons. Pairs`;
    case 'fourOfAKindBomb': return 'Four-of-a-Kind Bomb';
    case 'straightFlushBomb': return `${combo.length}-card SF Bomb`;
    default: return combo.type;
  }
}

function describeCards(cards: Card[], themeSuits?: ThemeSuits | null): string {
  return cards.map(c => {
    if (c.type === 'special') return SPECIAL_NAMES[c.name];
    return `${RANK_NAMES[c.rank]}${themeSuits ? MAGIC_SUIT_SYMBOLS[themeSuits[c.suit]] : SUIT_SYMBOLS[c.suit]}`;
  }).join(' ');
}

export function useEventLog(
  gameState: ClientGameState | null,
  roundResult: RoundResult | null,
  autoSkippedSeat?: number | null,
): LogEntry[] {
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const prevRef = useRef<ClientGameState | null>(null);
  const prevRoundRef = useRef<RoundResult | null>(null);
  const prevAutoSkipRef = useRef<number | null>(null);
  const nextId = useRef(0);

  // Reset log on new round
  const roundNumber = gameState?.roundNumber;
  useEffect(() => {
    setEntries([]);
    nextId.current = 0;
  }, [roundNumber]);

  useEffect(() => {
    if (!gameState) return;
    const prev = prevRef.current;
    const newEntries: string[] = [];
    const names = gameState.players.map(p => p.name);

    if (prev && prev.phase === 'playing' && gameState.phase === 'playing') {
      // Tichu / Grand Tichu calls
      for (let i = 0; i < 4; i++) {
        if (prev.players[i].tichuCall === 'none' && gameState.players[i].tichuCall === 'small') {
          newEntries.push(`${names[i]} called Tichu!`);
        }
        if (prev.players[i].tichuCall === 'none' && gameState.players[i].tichuCall === 'grand') {
          newEntries.push(`${names[i]} called Grand Tichu!`);
        }
      }

      // Dog: it never sits on the table (the lead passes straight to the
      // partner), so it only shows up in playedCards.
      const lastPlayed = gameState.playedCards[gameState.playedCards.length - 1];
      if (gameState.playedCards.length > prev.playedCards.length
        && lastPlayed?.type === 'special' && lastPlayed.name === 'dog') {
        newEntries.push(`${names[prev.turnIndex]} played Dog → pass to partner`);
      }

      // Cards played
      if (gameState.currentTrickPlays.length > prev.currentTrickPlays.length) {
        const newPlay = gameState.currentTrickPlays[gameState.currentTrickPlays.length - 1].cards;
        if (gameState.lastPlayedBy !== null && gameState.currentTrick) {
          const playerName = names[gameState.lastPlayedBy];
          const combo = gameState.currentTrick;
          newEntries.push(`${playerName} played ${comboName(combo)}: ${describeCards(newPlay, gameState.themeSuits)}`);
        }
      }

      // Dragon trick given away (chosen, or automatic when an opponent went
      // out first); logged below instead of as a plain trick win.
      const dragonGift = detectDragonGift(prev, gameState);

      // Trick won (currentTrickPlays went from non-empty to empty)
      if (prev.currentTrickPlays.length > 0 && gameState.currentTrickPlays.length === 0) {
        // But if dragon giveaway just happened, that's logged below instead.
        if (dragonGift || (prev.dragonGiveaway && !gameState.dragonGiveaway)) {
          // Dragon was given away — we'll log that below
        } else {
          // The winner is whoever the countdown named; turnIndex is only the
          // next leader, which differs when the winner has already gone out.
          const winner = prev.trickCountdown?.winner ?? prev.lastPlayedBy ?? gameState.turnIndex;
          newEntries.push(`${names[winner]} won the trick`);
        }
      }

      // Pass count changes (someone passed their turn)
      if (gameState.passCount > prev.passCount && gameState.currentTrickPlays.length === prev.currentTrickPlays.length) {
        const passer = prev.turnIndex;
        newEntries.push(`${names[passer]} passed`);
      }

      // Dragon giveaway completed — receiver is the opponent whose trickCount
      // increased (turnIndex stays on the giver, who leads the next trick).
      if (dragonGift) {
        newEntries.push(`${names[dragonGift.giver]} gave the Dragon trick to ${names[dragonGift.receiver]}`);
      }

      // Mah Jong wish set
      if (prev.mahJongWish === null && gameState.mahJongWish !== null) {
        newEntries.push(`Wish set for ${RANK_NAMES[gameState.mahJongWish]}`);
      }

      // Wish fulfilled
      if (prev.mahJongWish !== null && gameState.mahJongWish === null) {
        newEntries.push(`Wish for ${RANK_NAMES[prev.mahJongWish]} fulfilled!`);
      }

      // Player going out
      for (let i = 0; i < 4; i++) {
        if (prev.players[i].outOrder === 0 && gameState.players[i].outOrder > 0) {
          newEntries.push(`${names[i]} is out (#${gameState.players[i].outOrder})`);
        }
      }
    }

    // Round result
    if (roundResult && roundResult !== prevRoundRef.current && gameState) {
      if (roundResult.concededBy !== undefined) {
        newEntries.push(`${names[roundResult.concededBy]} conceded the round`);
      }
      if (roundResult.isDoubleVictory) {
        newEntries.push(`Double victory! Team ${(roundResult.doubleVictoryTeam ?? 0) + 1} wins the round`);
      }
      newEntries.push(`Round score: ${roundResult.teamScores[0]}–${roundResult.teamScores[1]}`);
    }

    // Auto-skip
    if (autoSkippedSeat != null && autoSkippedSeat !== prevAutoSkipRef.current && gameState) {
      const skipName = gameState.players[autoSkippedSeat].name;
      newEntries.push(`${skipName}'s turn auto-skipped (not enough cards)`);
    }
    prevAutoSkipRef.current = autoSkippedSeat ?? null;

    prevRef.current = gameState;
    prevRoundRef.current = roundResult;

    if (newEntries.length > 0) {
      const now = Date.now();
      const withIds = newEntries.map(text => ({
        id: nextId.current++,
        text,
        timestamp: now,
      }));
      setEntries(prev => [...prev, ...withIds]);
    }
  }, [gameState, roundResult, autoSkippedSeat]);

  return entries;
}

export default function EventLog({ entries }: { entries: LogEntry[] }) {
  const [isOpen, setIsOpen] = useState(false);
  // On a phone the bottom edge belongs to Play / Pass: the log lives up top,
  // beside the gear, and opens as a sheet under the score bar.
  const compact = useCompactLayout();
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom when new entries arrive, but only if the user is
  // already near the bottom — don't yank them away from older entries they
  // scrolled up to read.
  const wasAtBottomRef = useRef(true);
  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    wasAtBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 16;
  };
  useEffect(() => {
    const el = scrollRef.current;
    if (el && wasAtBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [entries.length]);

  if (!isOpen) {
    return (
      <button
        onClick={() => setIsOpen(true)}
        className={`fixed z-[60] bg-gray-800/90 hover:bg-gray-700 text-gray-300 rounded-lg shadow-lg transition-colors ${
          compact ? 'top-2 right-[52px] h-10 px-3 text-sm' : 'bottom-4 right-4 px-3 py-1.5 text-sm'
        }`}
      >
        Log {entries.length > 0 && <span className="ml-1 text-yellow-400">({entries.length})</span>}
      </button>
    );
  }

  return (
    <div className={`fixed z-[60] ${compact ? 'top-14 inset-x-2 max-h-[45%]' : 'bottom-4 right-4 w-96 max-h-80'} bg-gray-900/95 border border-gray-700 rounded-lg shadow-xl flex flex-col`}>
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-gray-700">
        <span className={`${compact ? 'text-base' : 'text-2xl'} font-bold text-gray-300`}>Game Log</span>
        <button
          onClick={() => setIsOpen(false)}
          className={`text-gray-500 hover:text-gray-300 leading-none ${compact ? 'text-xl px-2 py-1' : 'text-sm'}`}
        >
          ✕
        </button>
      </div>
      <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
        {entries.length === 0 && (
          <div className={`${compact ? 'text-sm' : 'text-2xl'} text-gray-500 italic`}>No events yet</div>
        )}
        {entries.map(entry => (
          <div key={entry.id} className={`${compact ? 'text-sm' : 'text-2xl'} text-gray-300 leading-relaxed`}>
            {entry.text}
          </div>
        ))}
      </div>
    </div>
  );
}
