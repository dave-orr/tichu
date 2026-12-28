import AchievementsEarned from './AchievementsEarned.js';
import PointCardBreakdown from './PointCardBreakdown.js';
import { RoundResult, RoundHistoryEntry, RoundTichuCall, ClientPlayer, Seat, EloUpdate, HeadToHead, getTeamForSeat } from '@tichu/shared';

type Props = {
  result: RoundResult;
  players: ClientPlayer[];
  onNextRound: () => void;
  onPlayAgain: () => void;
  onLeave: () => void;
  isGameOver: boolean;
  mySeat: Seat;
  roundEndReady: Seat[];
  roundHistory: RoundHistoryEntry[];
  eloUpdate?: EloUpdate | null;
  /** Historical record between these two pairings (includes this game). */
  headToHead?: HeadToHead | null;
  /** When provided, the game-over view shows a "View full stats" link. */
  onShowStats?: () => void;
  /** Open (or go back to) the face-up review of the hand that just ended. */
  onReview?: () => void;
  /** Game over: open the AI analysis of my play. */
  onAnalyze?: () => void;
  reviewLabel?: string;
};

function tichuLabel(call: 'small' | 'grand', made: boolean) {
  const letter = call === 'grand' ? 'G' : 'T';
  // Color the letter by call identity (Tichu = green, Grand = blue); show the
  // outcome with a check/✗, consistent with the in-game Tichu badge.
  const idColor = call === 'grand' ? 'text-blue-400' : 'text-green-400';
  return (
    <span className={`${idColor} font-bold ml-1`}>
      {letter}
      <span className={made ? 'text-green-400' : 'text-red-500'}>{made ? '✓' : '✗'}</span>
    </span>
  );
}

/** History badge: letter = call identity, color = outcome (made keeps the
 *  identity color — green T / blue G — missed goes red). */
function callBadge(c: RoundTichuCall, playerName: string, key?: string | number) {
  const color = c.made ? (c.call === 'grand' ? 'text-blue-400' : 'text-green-400') : 'text-red-500';
  return (
    <span
      key={key}
      title={`${playerName}: ${c.call === 'grand' ? 'Grand Tichu' : 'Tichu'} ${c.made ? 'made' : 'missed'}`}
      className={`font-bold mr-1 ${color}`}
    >
      {c.call === 'grand' ? 'G' : 'T'}
    </span>
  );
}

function formatScore(score: number): string {
  return score > 0 ? `+${score}` : `${score}`;
}

function TeamHeader({ p1, p2, compact }: { p1: ClientPlayer; p2: ClientPlayer; compact?: boolean }) {
  const bothHavePhotos = p1.photoURL && p2.photoURL;
  if (bothHavePhotos) {
    const size = compact ? 'w-5 h-5' : 'w-6 h-6';
    return (
      <span className="inline-flex items-center gap-1">
        <img src={p1.photoURL!} alt="" className={`${size} rounded-full`} referrerPolicy="no-referrer" />
        <span className="text-gray-500 text-2xl">+</span>
        <img src={p2.photoURL!} alt="" className={`${size} rounded-full`} referrerPolicy="no-referrer" />
      </span>
    );
  }
  return <span>{p1.name} + {p2.name}</span>;
}

function formatDelta(delta: number): string {
  return delta > 0 ? `+${delta}` : `${delta}`;
}

function deltaColor(delta: number): string {
  return delta > 0 ? 'text-green-400' : delta < 0 ? 'text-red-400' : 'text-gray-400';
}

export default function RoundResults({ result, players, onNextRound, onPlayAgain, onLeave, isGameOver, mySeat, roundEndReady, roundHistory, eloUpdate, headToHead, onShowStats, onReview, onAnalyze, reviewLabel = 'Review this hand' }: Props) {
  const hasTichuBonus = result.tichuBonuses[0] !== 0 || result.tichuBonuses[1] !== 0;
  const iAmReady = roundEndReady.includes(mySeat);

  function renderTichuIndicator(seat: Seat) {
    const call = players[seat].tichuCall;
    if (call === 'none') return null;
    const made = result.outOrder[0] === seat;
    return tichuLabel(call, made);
  }

  // Past rounds = all but the last entry (which is the current round)
  const pastRounds = roundHistory.slice(0, -1);
  const showHistory = pastRounds.length > 0;

  const teamBadges = (entry: RoundHistoryEntry, team: 0 | 1) =>
    (entry.tichuCalls ?? [])
      .filter(c => getTeamForSeat(c.seat) === team)
      .map(c => callBadge(c, players[c.seat].name, c.seat));

  const historyCell = (entry: RoundHistoryEntry, team: 0 | 1, cumulativeClass: string) => (
    <td key={team} className="py-1 text-right pr-2">
      {teamBadges(entry, team)}
      <span className={
        entry.roundTotal[team] > 0 ? 'text-green-400' :
        entry.roundTotal[team] < 0 ? 'text-red-400' : 'text-gray-400'
      }>
        {formatScore(entry.roundTotal[team])}
      </span>
      <span className={`${cumulativeClass} ml-1`}>({entry.cumulativeScores[team]})</span>
    </td>
  );

  // ===== Sections, composed differently for round-end vs game-over =====

  const achievementsBlock = (
    <AchievementsEarned events={result.achievements} players={players} isGameOver={isGameOver} />
  );

  const doubleVictoryBlock = result.isDoubleVictory && (
    <div className="text-center mb-4">
      <span className="text-4xl font-bold text-green-400">
        Double Victory!
      </span>
      <p className="text-gray-300">
        {players[(result.doubleVictoryTeam ?? 0) === 0 ? 0 : 1].name} +{' '}
        {players[(result.doubleVictoryTeam ?? 0) === 0 ? 2 : 3].name} went out 1st and 2nd!
      </p>
    </div>
  );

  const scoringTable = (
    <table className="w-full mb-6 text-3xl">
      <thead>
        <tr>
          {[0, 1].map(team => (
            <th key={team} className="text-white font-semibold pb-2 w-1/2">
              <TeamHeader p1={players[team === 0 ? 0 : 1]} p2={players[team === 0 ? 2 : 3]} />
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="text-center">
        <tr>
          {[0, 1].map(team => (
            <td key={team} className="py-1 text-gray-200">
              Card points: <span className="font-bold">{result.teamScores[team]}</span>
            </td>
          ))}
        </tr>
        {hasTichuBonus && (
          <tr>
            {[0, 1].map(team => (
              <td key={team} className={`py-1 ${
                result.tichuBonuses[team] > 0 ? 'text-green-400' :
                result.tichuBonuses[team] < 0 ? 'text-red-400' : 'text-gray-500'
              }`}>
                {result.tichuBonuses[team] !== 0
                  ? `Tichu: ${result.tichuBonuses[team] > 0 ? '+' : ''}${result.tichuBonuses[team]}`
                  : '—'}
              </td>
            ))}
          </tr>
        )}
        <tr>
          {[0, 1].map(team => (
            <td key={team} className="pt-2 border-t border-gray-600">
              <span className="text-3xl font-bold text-white">
                {result.totalScores[team]}
              </span>
            </td>
          ))}
        </tr>
      </tbody>
    </table>
  );

  // Absent in results replayed from older room snapshots; empty on a double
  // victory, where card points don't count.
  const pointCardsBlock = result.pointCards && result.pointCards.length > 0 && (
    <PointCardBreakdown groups={result.pointCards} players={players} />
  );

  const outOrderBlock = (
    <div className="text-center mb-6">
      <div className="text-3xl text-gray-400 mb-2">Out order</div>
      <div className="flex flex-col items-center gap-1">
        {result.outOrder.map((seat, i) => (
          <div key={seat} className={`text-3xl ${i === 0 ? 'text-yellow-400 font-bold' : 'text-gray-200'}`}>
            {i + 1}. {players[seat].name}{renderTichuIndicator(seat)}
          </div>
        ))}
      </div>
    </div>
  );

  const historyBlock = showHistory && (
    <div className="mb-6">
      <div className="text-3xl text-gray-400 text-center mb-2">Score History</div>
      <table className="w-full text-2xl">
        <thead>
          <tr className="text-gray-400 border-b border-gray-600">
            <th className="py-1 text-left pl-2">Rd</th>
            {[0, 1].map(team => (
              <th key={team} className="py-1 text-right pr-2">
                <TeamHeader
                  p1={players[team === 0 ? 0 : 1]}
                  p2={players[team === 0 ? 2 : 3]}
                  compact
                />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {pastRounds.map(round => (
            <tr key={round.roundNumber} className="border-b border-gray-700/50">
              <td className="py-1 text-gray-400 pl-2">{round.roundNumber}</td>
              {([0, 1] as const).map(team => historyCell(round, team, 'text-gray-500'))}
            </tr>
          ))}
          {/* Current round */}
          <tr className="bg-gray-700/30 font-bold">
            <td className="py-1 text-yellow-400 pl-2">{roundHistory[roundHistory.length - 1].roundNumber}</td>
            {([0, 1] as const).map(team => historyCell(roundHistory[roundHistory.length - 1], team, 'text-white'))}
          </tr>
        </tbody>
      </table>
    </div>
  );

  const eloBlock = isGameOver && eloUpdate && (eloUpdate.seatElos.some(e => e != null) || eloUpdate.teamElos.some(e => e != null)) && (
    <div className="bg-gray-900/60 rounded-lg p-3">
      <div className="text-2xl text-gray-400 uppercase tracking-wide mb-2 text-center">Elo Ratings</div>
      <div className="grid grid-cols-2 gap-3">
        {([0, 1] as const).map(team => {
          const seats: [Seat, Seat] = team === 0 ? [0, 2] : [1, 3];
          const teamElo = eloUpdate.teamElos[team];
          const teamDelta = eloUpdate.teamDeltas[team];
          return (
            <div key={team} className="text-2xl">
              <div className="text-gray-400 text-2xl mb-1">
                <TeamHeader p1={players[seats[0]]} p2={players[seats[1]]} compact />
              </div>
              {teamElo != null && teamDelta != null && (
                <div className="text-gray-200">
                  Pair: <span className="font-bold">{teamElo}</span>{' '}
                  <span className={deltaColor(teamDelta)}>({formatDelta(teamDelta)})</span>
                </div>
              )}
              {seats.map(seat => {
                const elo = eloUpdate.seatElos[seat];
                const delta = eloUpdate.seatDeltas[seat];
                if (elo == null || delta == null) return null;
                return (
                  <div key={seat} className="text-gray-300 text-2xl">
                    {players[seat].name}: <span className="font-semibold">{elo}</span>{' '}
                    <span className={deltaColor(delta)}>({formatDelta(delta)})</span>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );

  // ===== Game analytics (game over only), from the full round history =====

  const roundsWon = ([0, 1] as const).map(team =>
    roundHistory.filter(r => r.roundTotal[team] > r.roundTotal[team === 0 ? 1 : 0]).length);
  const tichuPoints = ([0, 1] as const).map(team =>
    roundHistory.reduce((sum, r) => sum + r.tichuBonuses[team], 0));
  const biggestRound = roundHistory.reduce<RoundHistoryEntry | null>((best, r) => {
    const swing = Math.abs(r.roundTotal[0] - r.roundTotal[1]);
    return best === null || swing > Math.abs(best.roundTotal[0] - best.roundTotal[1]) ? r : best;
  }, null);
  const playerCallRecords = players.map(p => {
    const calls = roundHistory.flatMap(r => (r.tichuCalls ?? []).filter(c => c.seat === p.seat));
    const count = (call: 'small' | 'grand') => {
      const of = calls.filter(c => c.call === call);
      return { made: of.filter(c => c.made).length, attempted: of.length };
    };
    return { player: p, small: count('small'), grand: count('grand') };
  }).filter(r => r.small.attempted + r.grand.attempted > 0);

  // Head-to-head: lifetime record between these two pairings (already
  // includes the game that just finished). Draws are shown only if any exist.
  const headToHeadBlock = isGameOver && headToHead && headToHead.games > 0 && (() => {
    const draws = headToHead.games - headToHead.wins[0] - headToHead.wins[1];
    return (
      <div className="bg-gray-900/60 rounded-lg p-3">
        <div className="text-2xl text-gray-400 uppercase tracking-wide mb-2 text-center">Head to Head</div>
        <div className="flex items-center justify-center gap-4 text-2xl">
          <div className="text-right">
            <div className="text-gray-400"><TeamHeader p1={players[0]} p2={players[2]} compact /></div>
            <div className="text-4xl font-bold text-white">{headToHead.wins[0]}</div>
          </div>
          <div className="text-gray-500 text-3xl">–</div>
          <div className="text-left">
            <div className="text-gray-400"><TeamHeader p1={players[1]} p2={players[3]} compact /></div>
            <div className="text-4xl font-bold text-white">{headToHead.wins[1]}</div>
          </div>
        </div>
        <div className="text-center text-2xl text-gray-500 mt-1">
          {headToHead.games} game{headToHead.games === 1 ? '' : 's'} between these teams
          {draws > 0 ? ` · ${draws} drawn` : ''}
        </div>
      </div>
    );
  })();

  const gameStatsBlock = isGameOver && (
    <div className="bg-gray-900/60 rounded-lg p-3">
      <div className="text-2xl text-gray-400 uppercase tracking-wide mb-2 text-center">Game Stats</div>
      <div className="grid grid-cols-2 gap-3 text-2xl">
        {([0, 1] as const).map(team => (
          <div key={team}>
            <div className="text-gray-400 mb-1">
              <TeamHeader p1={players[team === 0 ? 0 : 1]} p2={players[team === 0 ? 2 : 3]} compact />
            </div>
            <div className="text-gray-200">Rounds won: <span className="font-bold">{roundsWon[team]}</span></div>
            <div className="text-gray-200">
              Tichu points:{' '}
              <span className={`font-bold ${deltaColor(tichuPoints[team])}`}>{formatDelta(tichuPoints[team])}</span>
            </div>
          </div>
        ))}
      </div>
      {biggestRound && (
        <div className="text-2xl text-gray-300 mt-2">
          Biggest round: Rd {biggestRound.roundNumber} —{' '}
          {(() => {
            const team = biggestRound.roundTotal[0] >= biggestRound.roundTotal[1] ? 0 : 1;
            return (
              <>
                <span className="text-gray-400"><TeamHeader p1={players[team === 0 ? 0 : 1]} p2={players[team === 0 ? 2 : 3]} compact /></span>{' '}
                <span className="text-green-400 font-semibold">{formatScore(biggestRound.roundTotal[team])}</span>
              </>
            );
          })()}
        </div>
      )}
      {playerCallRecords.length > 0 ? (
        <div className="mt-2 border-t border-gray-700 pt-2 space-y-0.5 text-2xl">
          {playerCallRecords.map(({ player, small, grand }) => (
            <div key={player.seat} className="text-gray-300">
              {player.name}:{' '}
              {small.attempted > 0 && (
                <span><span className="text-green-400 font-bold">T</span> {small.made}/{small.attempted}</span>
              )}
              {small.attempted > 0 && grand.attempted > 0 && <span className="text-gray-500"> · </span>}
              {grand.attempted > 0 && (
                <span><span className="text-blue-400 font-bold">G</span> {grand.made}/{grand.attempted}</span>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-2 border-t border-gray-700 pt-2 text-2xl text-gray-500 italic">
          No Tichu calls this game
        </div>
      )}
      {onShowStats && (
        <button
          onClick={onShowStats}
          className="mt-3 w-full py-1.5 text-2xl text-blue-300 hover:text-blue-200 bg-gray-800/80 hover:bg-gray-700 rounded transition-colors"
        >
          View full stats →
        </button>
      )}
    </div>
  );

  const reviewButton = onReview && (
    <button
      onClick={onReview}
      className="w-full mb-3 py-2.5 btn btn-quiet text-lg inline-flex items-center justify-center gap-2"
      title="Turn every hand face up and step through the plays together"
    >
      <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
      {reviewLabel}
    </button>
  );

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
      <div className={`bg-gray-800 ring-1 ring-cream/10 p-8 rounded-2xl shadow-2xl w-full max-h-[90%] overflow-y-auto ${isGameOver ? 'max-w-6xl' : 'max-w-2xl'}`}>
        <h2 className="text-4xl font-bold text-center mb-4 text-yellow-400">
          {isGameOver
            ? `Game Over — ${result.totalScores[0] > result.totalScores[1]
                ? `${players[0].name} + ${players[2].name}`
                : `${players[1].name} + ${players[3].name}`} Win!`
            : 'Round Complete'}
        </h2>

        {isGameOver ? (
          <>
            {achievementsBlock}
            {/* Two columns: the final round + history left, analytics right —
                horizontal space instead of one long scroll. */}
            <div className="grid md:grid-cols-2 gap-x-8 items-start text-center">
              <div>
                {doubleVictoryBlock}
                {scoringTable}
                {pointCardsBlock}
                {outOrderBlock}
                {historyBlock}
              </div>
              <div className="space-y-4 text-center">
                {headToHeadBlock}
                {eloBlock}
                {gameStatsBlock}
              </div>
            </div>

            {(onReview || onAnalyze) && (
              <div className="mt-4 max-w-2xl mx-auto flex gap-3 justify-center">
                {onReview && <div className="flex-1">{reviewButton}</div>}
                {onAnalyze && (
                  <button
                    onClick={onAnalyze}
                    className="flex-1 mb-3 py-2.5 btn btn-quiet text-lg inline-flex items-center justify-center gap-2"
                    title="Where the AI would have played differently from you, and how much it matters"
                  >
                    <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="4" y="7" width="16" height="12" rx="3" /><path d="M12 3v4M9 12h.01M15 12h.01M9.5 15.5h5" />
                    </svg>
                    AI analysis of my play
                  </button>
                )}
              </div>
            )}
            <div className="mt-4 flex justify-center gap-3">
              <button
                onClick={onPlayAgain}
                className="py-3 px-8 btn btn-primary text-lg"
              >
                Play Again
              </button>
              <button
                onClick={onLeave}
                className="py-3 px-8 btn btn-quiet text-lg"
              >
                Back to Lobby
              </button>
            </div>
          </>
        ) : (
          <>
            {achievementsBlock}
            {doubleVictoryBlock}
            {scoringTable}
            {pointCardsBlock}
            {outOrderBlock}
            {historyBlock}
            {reviewButton}
            {iAmReady ? (
              <div className="text-center text-gray-400 py-3">
                Waiting for {players
                  .filter(p => !roundEndReady.includes(p.seat))
                  .map(p => p.name)
                  .join(', ')}...
              </div>
            ) : (
              <button
                onClick={onNextRound}
                className="w-full py-3 btn btn-primary text-lg"
              >
                Next Round
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
