import type { AiPass, AiSuggestion, RoundAction, Seat } from './types.js';
import type { HandReplay } from './replay.js';
import { aiSuggestionLabel, comboLabel } from './replay.js';
import { identifyCombo } from './combinations.js';
import { RANK_NAMES, cardId } from './types.js';

/**
 * "AI analysis" of a finished game: for one player, every decision where
 * the AI engine would have chosen differently, and how much better (or
 * worse) its choice does. The engine (`tichu evaluate` in dave-orr/tichu-ai)
 * plays both choices out on the same guessed deals, from what the player
 * could see at the time, so the numbers are estimates with a standard error.
 */

/**
 * The AI's choice minus the player's, for the player's team, averaged over
 * the guessed deals (each with its standard error): `margin` in round
 * points; `hand` and `game` in thousandths of a game won (10 = one
 * percentage point of win chance), `hand` as if the hand began at 0-0 and
 * `game` from the real score. Positive: the AI's choice looks better.
 */
export type AnalysisDelta = {
  margin: number; marginSe: number;
  hand: number; handSe: number;
  game: number; gameSe: number;
};

/** One of the player's decisions in a hand. */
export type GradedDecision = {
  /** `pass`: the card pass; `play`: an on-turn play or pass; `wish`; `dragon`. */
  kind: 'pass' | 'play' | 'wish' | 'dragon';
  /** Index into the hand's `actions` of what the player did (absent for the card pass). */
  action?: number;
  /** The AI's choice (for the card pass, `pass`). */
  suggestion?: AiSuggestion;
  pass?: AiPass;
  /** The player chose the same as the AI (suits aside). */
  same: boolean;
  /** Only where they differ (and the engine could play it out). */
  delta?: AnalysisDelta;
};

export type AnalyzedHand = {
  replay: HandReplay;
  /** The analysed player's seat in this hand. */
  seat: Seat;
  decisions: GradedDecision[];
  /** Why the hand couldn't be analysed (an older log without a play-by-play, a missing pass). */
  skipped?: string;
};

export type GameAnalysis = {
  gameId: string;
  /** The analysed player's seat. */
  seat: Seat;
  status: 'working' | 'ready' | 'error';
  /** Error text, player-facing. */
  message?: string;
  /** Hands analysed so far, of `total`. */
  done: number;
  total: number;
  /** Filled in once ready. */
  hands: AnalyzedHand[];
};

/** Which score the win chances are measured from. */
export type AnalysisView = 'hand' | 'game';

/** A decision where the player and the AI differ, measured in one view. */
export type Disagreement = {
  hand: AnalyzedHand;
  decision: GradedDecision;
  /** Win chance the AI's choice adds, in percentage points (negative: the player's choice was better). */
  delta: number;
  /** Its standard error, in percentage points. */
  se: number;
  /** The same in round points. */
  margin: number;
};

/**
 * What counts as "a lot": the gap must be at least this many percentage
 * points of win chance, and at least `SIGNIFICANCE` standard errors (so a
 * gap that's only the luck of the guessed deals isn't listed).
 */
export const MIN_DELTA = 1.5;
export const SIGNIFICANCE = 2;

export type AnalysisSummary = {
  /** Significant departures where the AI rates its own pick higher, biggest gap first. */
  aiBetter: Disagreement[];
  /** Significant departures where the AI rates the player's pick higher, biggest gap first (worth a look: the AI may be wrong). */
  playerBetter: Disagreement[];
  /** Differences too small (or too uncertain) to call. */
  close: number;
  /** Decisions where the player chose as the AI would, of `decisions`. */
  matched: number;
  decisions: number;
  /** Hands that couldn't be analysed. */
  skipped: number;
};

/** Sort a game's analysis into clear disagreements either way, in one view. */
export function summarizeAnalysis(analysis: GameAnalysis, view: AnalysisView): AnalysisSummary {
  const out: AnalysisSummary = { aiBetter: [], playerBetter: [], close: 0, matched: 0, decisions: 0, skipped: 0 };
  for (const hand of analysis.hands) {
    if (hand.skipped) { out.skipped++; continue; }
    for (const decision of hand.decisions) {
      out.decisions++;
      if (decision.same) { out.matched++; continue; }
      const d = decision.delta;
      if (!d) { out.close++; continue; }
      const delta = (view === 'hand' ? d.hand : d.game) / 10;
      const se = (view === 'hand' ? d.handSe : d.gameSe) / 10;
      const item: Disagreement = { hand, decision, delta, se, margin: d.margin };
      if (Math.abs(delta) >= MIN_DELTA && Math.abs(delta) >= SIGNIFICANCE * se) {
        (delta > 0 ? out.aiBetter : out.playerBetter).push(item);
      } else {
        out.close++;
      }
    }
  }
  out.aiBetter.sort((a, b) => b.delta - a.delta);
  out.playerBetter.sort((a, b) => a.delta - b.delta);
  return out;
}

const SPECIAL_SHORT: Record<string, string> = { mahjong: 'Mah Jong', dog: 'Dog', phoenix: 'Phoenix', dragon: 'Dragon' };

function passCardName(c: AiPass['left']): string {
  return c.type === 'normal' ? RANK_NAMES[c.rank] : SPECIAL_SHORT[c.name] ?? c.name;
}

/** "J left · 2 to partner · Dog right", for a whole pass. */
export function passLabel(p: { left: AiPass['left']; partner: AiPass['left']; right: AiPass['left'] }): string {
  return `${passCardName(p.left)} left · ${passCardName(p.partner)} to partner · ${passCardName(p.right)} right`;
}

/** What the player actually did at a graded decision, in words ("Pair, 9s", "Pass", "Wish for 8"). */
export function playerChoiceLabel(hand: AnalyzedHand, decision: GradedDecision): string {
  if (decision.kind === 'pass') {
    const p = hand.replay.passes[hand.seat];
    return p ? passLabel(p) : '—';
  }
  const a: RoundAction | undefined = decision.action != null ? hand.replay.actions[decision.action] : undefined;
  if (!a) return '—';
  switch (a.type) {
    case 'play': {
      const combo = identifyCombo(a.cards, a.phoenixAs);
      return combo ? comboLabel(combo) : a.cards.map(cardId).join(' ');
    }
    case 'pass': return 'Pass';
    case 'wish': return a.rank != null ? `Wish for ${RANK_NAMES[a.rank]}` : 'No wish';
    case 'dragon': return `Dragon to ${hand.replay.names[a.to] ?? `Seat ${a.to + 1}`}`;
    default: return '—';
  }
}

/** What the AI would have done at a graded decision, in words. */
export function aiChoiceLabel(hand: AnalyzedHand, decision: GradedDecision): string {
  if (decision.pass) return passLabel(decision.pass);
  return decision.suggestion ? aiSuggestionLabel(decision.suggestion, hand.replay.names) : '—';
}
