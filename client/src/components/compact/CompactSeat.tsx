import type { TichuCall } from '@tichu/shared';
import { cardArt, useTheme } from '../../theme.js';
import PlayerName from '../PlayerName.js';
import TichuBadge, { type TichuStatus } from '../TichuBadge.js';
import { SeatBubbles, seatGlow, type GameEvent } from '../GameAnnouncement.js';

type Props = {
  player: { name: string; cardCount: number; isOut: boolean; outOrder: number; tichuCall: TichuCall; trickCount: number; capturedPoints: number };
  seat: number;
  isCurrentTurn: boolean;
  tichuStatus: TichuStatus;
  passed: boolean;
  /** This seat's play is the one to beat. */
  isTopOfTrick: boolean;
  label?: string;
  showPoints?: boolean;
  disconnected?: boolean;
  announcements: GameEvent[];
  bubbleSide: 'above' | 'below' | 'left' | 'right';
  /** Pin bubbles to the chip's right edge (for a chip at the screen's right). */
  bubblesAlignEnd?: boolean;
  className?: string;
};

const ORDINALS = ['', '1st', '2nd', '3rd', '4th'];

/**
 * One player at the compact table: a small chip with their name, Tichu
 * badge, cards left and tricks won. Their plays go to the trick in the
 * middle, so the chip only says what they did ("Passed", "Top") and whose
 * turn it is: the player to act gets the ochre ring and a "To play" tab, a
 * player who is out turns into a green "Out · 1st" chip. `data-seat-panel`
 * lets the Dragon and Dog animations find it, as they find the desktop panels.
 */
export default function CompactSeat({
  player, seat, isCurrentTurn, tichuStatus, passed, isTopOfTrick, label, showPoints, disconnected,
  announcements, bubbleSide, bubblesAlignEnd, className = '',
}: Props) {
  const theme = useTheme();
  const glow = seatGlow(announcements);
  const out = player.isOut;
  const place = ORDINALS[player.outOrder] ?? '';
  const tab = isCurrentTurn
    ? <span className="bg-ochre text-ink shadow-[0_2px_0_rgb(var(--c-ochre-dark))]">To play</span>
    : out
      ? <span className="bg-sap text-white shadow-[0_2px_0_rgb(var(--c-sap-dark))]">Out{place && ` · ${place}`}</span>
      : passed
        ? <span className="bg-gray-800 text-cream/75 ring-1 ring-cream/20">Passed</span>
        : isTopOfTrick
          ? <span className="bg-cream text-ink shadow-[0_2px_0_rgba(0,0,0,0.3)]">On top</span>
          : null;
  return (
    <div
      data-seat-panel={seat}
      className={`compact-seat relative w-[124px] rounded-2xl px-2.5 pt-2 pb-1.5 transition-[box-shadow,background-color] duration-300 ${
        glow
          ? `bg-black/25 ${glow}`
          : isCurrentTurn
            ? 'bg-ochre/15 ring-[3px] ring-ochre shadow-[0_0_0_6px_rgba(232,170,56,0.14)]'
            : out
              ? 'bg-sap/10 outline-dashed outline-2 outline-good/70'
              : 'bg-black/20 ring-1 ring-cream/10'
      } ${className}`}
    >
      {label && (
        <div className="text-[10px] leading-none uppercase tracking-[0.18em] text-cream/50 font-bold mb-0.5">{label}</div>
      )}
      <div className="flex items-center min-w-0 [&_.tichu-badge]:text-[11px] [&_.tichu-badge]:px-1 [&_.text-2xl]:text-base">
        <PlayerName
          name={player.name}
          className={`font-display font-semibold text-[17px] leading-tight ${isCurrentTurn ? 'text-ochre-light' : 'text-cream'}`}
        />
        <TichuBadge call={player.tichuCall} status={tichuStatus} />
      </div>
      <div className="flex items-center gap-2.5 mt-0.5 text-[13px] font-bold text-cream/75">
        <span className={`inline-flex items-center gap-1 ${out ? 'text-good' : ''}`} title="cards in hand">
          <img src={cardArt(theme, 'icon-hand.svg')} alt="" className={`w-[18px] h-[18px] ${out ? 'opacity-40 grayscale' : ''}`} />
          {out ? 0 : player.cardCount}
        </span>
        <span className="inline-flex items-center gap-1" title="tricks won">
          <img src={cardArt(theme, 'icon-tricks.svg')} alt="" className="w-[18px] h-[18px]" />
          {player.trickCount}
        </span>
        {showPoints && player.capturedPoints !== 0 && (
          <span className="text-good" title="card points captured">{player.capturedPoints}p</span>
        )}
      </div>
      {disconnected && (
        <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-ochre-light" title="Disconnected — waiting to reconnect">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-ochre animate-pulse" />
          Disconnected
        </div>
      )}
      {tab && (
        <div className="absolute -bottom-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap [&>span]:inline-block [&>span]:rounded-full [&>span]:px-2 [&>span]:py-px [&>span]:text-[10px] [&>span]:font-extrabold [&>span]:uppercase [&>span]:tracking-[0.12em]">
          {tab}
        </div>
      )}
      <SeatBubbles events={announcements} side={bubbleSide} alignEnd={bubblesAlignEnd} />
    </div>
  );
}
