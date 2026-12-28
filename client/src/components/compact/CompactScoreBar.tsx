import { type ClientGameState, getTeamForSeat, getPartnerSeat } from '@tichu/shared';
import PlayerName from '../PlayerName.js';

/**
 * The compact table's score: your team's score and theirs, side by side in
 * one slim bar, with the target when it isn't the usual 1000. Tichu calls
 * show on each player's chip instead, so the bar stays one line.
 */
export default function CompactScoreBar({ gameState }: { gameState: ClientGameState }) {
  const { teams, players, mySeat, settings } = gameState;
  const myTeam = getTeamForSeat(mySeat);
  const partner = players[getPartnerSeat(mySeat)];
  const them = players.filter(p => getTeamForSeat(p.seat) !== myTeam);
  return (
    <div className="surface !rounded-xl flex items-stretch text-cream min-w-0" aria-label="Score">
      <div className="flex flex-col justify-center px-2.5 py-1 min-w-0">
        <div className="text-[10px] leading-none uppercase tracking-[0.16em] font-extrabold text-ochre-light">
          Us<span className="text-cream/45 normal-case tracking-normal font-semibold"> · you + <PlayerName name={partner.name} className="max-w-[64px] align-bottom" /></span>
        </div>
        <div className="score-num font-display text-[22px] leading-tight font-semibold">{teams[myTeam].score}</div>
      </div>
      <div className="w-px my-1.5 bg-cream/15" />
      <div className="flex flex-col justify-center px-2.5 py-1 min-w-0">
        <div className="text-[10px] leading-none uppercase tracking-[0.16em] font-extrabold text-cream/55 truncate">
          Them<span className="text-cream/45 normal-case tracking-normal font-semibold"> · {them.map(p => p.name.split(' ')[0]).join(' + ')}</span>
        </div>
        <div className="score-num font-display text-[22px] leading-tight font-semibold">{teams[myTeam === 0 ? 1 : 0].score}</div>
      </div>
      {settings.targetScore !== 1000 && (
        <div className="flex items-center pr-2.5 text-[11px] font-semibold text-cream/45 whitespace-nowrap">to {settings.targetScore}</div>
      )}
    </div>
  );
}
