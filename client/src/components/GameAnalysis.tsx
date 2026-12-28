import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  aiChoiceLabel, buildReplayFrames, cardId, comboLabel, identifyCombo, playerChoiceLabel, summarizeAnalysis, RANK_NAMES,
  MIN_DELTA, SIGNIFICANCE,
  type AnalysisView, type AnalyzedHand, type Disagreement, type GameAnalysis as Analysis, type GradedDecision, type ReplayFrame, type ReviewSession,
} from '@tichu/shared';
import HandReview from './HandReview.js';
import OpenHand, { type OpenHandMark } from './OpenHand.js';

/** Ask the server for a game's analysis (useSocket's `analyzeGame`); returns a function that stops listening. */
export type AnalyzeGame = (gameId: string, onUpdate: (a: Analysis) => void) => () => void;

/** Lets the history screens, deep in the tree, start an analysis without threading the socket through. */
export const AnalyzeGameContext = createContext<AnalyzeGame | null>(null);
export const useAnalyzeGame = () => useContext(AnalyzeGameContext);

const VIEW_KEY = 'tichu.analysisView';
/** Rows shown in a list before "Show more". */
const FIRST_ROWS = 10;

function readView(): AnalysisView {
  try { return localStorage.getItem(VIEW_KEY) === 'game' ? 'game' : 'hand'; } catch { return 'hand'; }
}

/** The frame showing the table just before a decision (for the pass: the deal). */
function frameBefore(frames: ReplayFrame[], d: GradedDecision): number {
  if (d.action == null) return 0;
  const at = frames.findIndex(f => f.action === d.action);
  return at > 0 ? at - 1 : 0;
}

const pct = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}%`;
const pts = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(Math.round(n))} pts`;

type Props = {
  gameId: string;
  /** Shown in the header, e.g. the date of a game from the history. */
  subtitle?: string;
  onClose: () => void;
};

/**
 * "AI analysis" of a finished game, for my own seat: the decisions where the
 * AI engine would have chosen differently and its choice (or mine) clearly
 * comes out ahead, biggest gap first. Each row opens the hand at that moment,
 * face up, with the AI's notes.
 */
export default function GameAnalysis({ gameId, subtitle, onClose }: Props) {
  const analyze = useAnalyzeGame();
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [view, setViewState] = useState<AnalysisView>(readView);
  const [open, setOpen] = useState<{ hand: AnalyzedHand; step: number; caption: string } | null>(null);

  useEffect(() => {
    if (!analyze) return;
    setAnalysis(null);
    return analyze(gameId, setAnalysis);
  }, [analyze, gameId, attempt]);

  const setView = (v: AnalysisView) => {
    setViewState(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* private mode */ }
  };

  const summary = useMemo(() => (analysis?.status === 'ready' ? summarizeAnalysis(analysis, view) : null), [analysis, view]);

  // Esc closes the hand first, then the analysis.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (open) setOpen(null);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const openRow = useCallback((d: Disagreement) => {
    const frames = buildReplayFrames(d.hand.replay);
    setOpen({
      hand: d.hand,
      step: frameBefore(frames, d.decision),
      caption: `AI's estimate: ${pct(Math.abs(d.delta))} win chance for ${d.delta > 0 ? 'its pick' : 'your pick'}`,
    });
  }, []);

  if (open && analysis) {
    const review = reviewFor(open.hand, open.step);
    return (
      <div className="fixed inset-0 z-[80] table-felt">
        <HandReview
          review={review}
          mySeat={open.hand.seat}
          mirrored={false}
          isOrganizer={false}
          onStep={() => {}}
          aiAvailable
          onRequestAi={() => {}}
          onEnd={() => {}}
          onShowResults={() => setOpen(null)}
          personal={{ backLabel: 'Back to the list', caption: open.caption }}
        />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[80] bg-black/70 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-gray-800 rounded-xl p-5 w-full max-w-6xl max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-start gap-4 mb-3">
          <div>
            <h3 className="text-3xl font-bold text-yellow-400">AI analysis of your play</h3>
            {subtitle && <div className="text-xl text-gray-400">{subtitle}</div>}
          </div>
          <button onClick={onClose} title="Close" aria-label="Close" className="p-2 text-gray-400 hover:text-white rounded-lg hover:bg-gray-700 transition-colors">
            <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {!analyze ? (
          <p className="text-2xl text-gray-400 py-6 text-center">Not available here.</p>
        ) : !analysis || analysis.status === 'working' ? (
          <Working analysis={analysis} />
        ) : analysis.status === 'error' ? (
          <div className="py-6 text-center">
            <p className="text-2xl text-red-300 mb-4">{analysis.message ?? 'The AI could not analyse this game'}</p>
            <button className="btn btn-primary px-5 py-2 text-xl" onClick={() => setAttempt(a => a + 1)}>Try again</button>
          </div>
        ) : summary && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <p className="text-2xl text-gray-200">
                You chose as the AI would on <b>{summary.matched}</b> of {summary.decisions} decisions.
                {summary.aiBetter.length + summary.playerBetter.length === 0 && ' No significant departures from AI play.'}
              </p>
              <ViewToggle view={view} onChange={setView} />
            </div>

            <Section
              title="Significant departures from AI play"
              hint="The AI rates its own pick higher here. That's its own estimate, not proof."
              empty="None: wherever you and the AI differed, its estimate is too close to call."
              items={summary.aiBetter}
              onOpen={openRow}
            />
            {summary.playerBetter.length > 0 && (
              <Section
                title="Departures the AI rates in your favor"
                hint="By the AI's own estimate, your pick did better than the one it would have made. Worth a look for AI mistakes."
                items={summary.playerBetter}
                onOpen={openRow}
              />
            )}

            <p className="text-lg text-gray-400 mt-4 leading-snug">
              At each decision where you and the AI chose differently, the AI played both choices out on
              many guesses at the hidden hands, using only what you could see then, and compared how often your team goes on to win
              {view === 'hand' ? ' (as if the hand began at 0-0)' : ' (from the real score)'}.
              Listed: gaps of at least {MIN_DELTA}% that are at least {SIGNIFICANCE}× their ± (the uncertainty from the guesses).
              {summary.close > 0 && ` ${summary.close} other difference${summary.close === 1 ? ' was' : 's were'} too close to call.`}
              {summary.skipped > 0 && ` ${summary.skipped} hand${summary.skipped === 1 ? '' : 's'} couldn't be analysed (played before hands were recorded move by move, or missing a pass).`}
              {' '}These are the AI's own estimates, so they show where you departed from its play, not who was right.
              {' '}Tichu calls and out-of-turn bombs aren't graded.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

/** The hand as a review session the viewer understands, with the AI's choices for my decisions. */
function reviewFor(hand: AnalyzedHand, step: number): ReviewSession {
  return {
    replay: hand.replay,
    step,
    by: null,
    ai: {
      status: 'ready',
      passes: hand.decisions.flatMap(d => (d.pass ? [d.pass] : [])),
      decisions: hand.decisions.flatMap(d => (d.action != null && d.suggestion ? [{ action: d.action, seat: hand.seat, suggestion: d.suggestion }] : [])),
    },
  };
}

function Working({ analysis }: { analysis: Analysis | null }) {
  const total = analysis?.total ?? 0;
  const done = analysis?.done ?? 0;
  return (
    <div className="py-8 flex flex-col items-center gap-4">
      <svg className="w-10 h-10 animate-spin text-sky-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
        <path d="M21 12a9 9 0 1 1-6.2-8.6" />
      </svg>
      <p className="text-2xl text-gray-200">
        {total > 0 ? `The AI is going through your game: hand ${Math.min(done + 1, total)} of ${total}…` : 'The AI is getting your game ready…'}
      </p>
      {total > 0 && (
        <div className="w-full max-w-md h-3 rounded-full bg-black/40 overflow-hidden">
          <div className="h-full bg-sky-400 transition-[width] duration-500" style={{ width: `${(100 * done) / total}%` }} />
        </div>
      )}
      <p className="text-lg text-gray-400">This takes a few seconds per hand. You can close this and come back: it keeps going.</p>
    </div>
  );
}

function ViewToggle({ view, onChange }: { view: AnalysisView; onChange: (v: AnalysisView) => void }) {
  const opt = (v: AnalysisView, label: string, title: string) => (
    <button
      type="button"
      className={`px-4 py-1.5 text-lg font-semibold rounded-full transition-colors ${view === v ? 'bg-sky-400 text-ink' : 'text-gray-300 hover:text-white'}`}
      onClick={() => onChange(v)}
      aria-pressed={view === v}
      title={title}
    >
      {label}
    </button>
  );
  return (
    <div className="inline-flex rounded-full bg-black/30 p-1" role="group" aria-label="Measure win chance from">
      {opt('hand', 'Hand view', 'Win chance as if each hand began at 0-0: how well the hand itself was played')}
      {opt('game', 'Game view', 'Win chance from the real score: late in a close game, a hand matters more')}
    </div>
  );
}

function Section({ title, hint, empty, items, onOpen }: {
  title: string; hint?: string; empty?: string; items: Disagreement[]; onOpen: (d: Disagreement) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, FIRST_ROWS);
  return (
    <section className="mb-5">
      <h4 className="text-2xl font-bold text-cream mb-1">{title}</h4>
      {hint && <p className="text-lg text-gray-400 mb-2">{hint}</p>}
      {items.length === 0 ? (
        <p className="text-xl text-gray-400 italic">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((d, i) => <Row key={`${d.hand.replay.roundNumber}-${d.decision.action ?? 'pass'}-${i}`} d={d} onOpen={() => onOpen(d)} />)}
        </ul>
      )}
      {items.length > FIRST_ROWS && (
        <button className="btn btn-quiet mt-2 px-4 py-1.5 text-lg" onClick={() => setAll(a => !a)}>
          {all ? 'Show fewer' : `Show ${items.length - FIRST_ROWS} more`}
        </button>
      )}
    </section>
  );
}

function Row({ d, onOpen }: { d: Disagreement; onOpen: () => void }) {
  const { hand, decision } = d;
  const frames = useMemo(() => buildReplayFrames(hand.replay), [hand.replay]);
  const at = frameBefore(frames, decision);
  const frame = frames[at];
  const names = hand.replay.names;

  // Where in the hand, and what was on the table.
  const trick = frames.slice(0, at + 1).filter(f => (f.kind === 'play' || f.kind === 'bomb') && f.trick.length === 1).length;
  const where = decision.kind === 'pass' ? 'Passing' : decision.kind === 'wish' ? 'The wish' : decision.kind === 'dragon' ? 'Dragon gift' : `Trick ${Math.max(1, trick + (frame.trick.length === 0 ? 1 : 0))}`;
  const top = frame.trick.length ? frame.trick[frame.trick.length - 1] : null;
  const topCombo = top ? identifyCombo(top.cards) : null;
  const situation = decision.kind === 'pass'
    ? 'Your 14 cards'
    : decision.kind === 'play'
      ? topCombo && top ? `To beat: ${comboLabel(topCombo)} (${names[top.seat]})` : 'Your lead'
      : decision.kind === 'wish' ? 'You played the Mah Jong' : 'You won a trick with the Dragon';

  // My cards then, with what I played and what the AI would have.
  const handCards = decision.kind === 'pass' ? hand.replay.dealt[hand.seat] : frame.hands[hand.seat];
  const marks = new Map<string, OpenHandMark>();
  const action = decision.action != null ? hand.replay.actions[decision.action] : undefined;
  const mine = decision.kind === 'pass'
    ? (() => { const p = hand.replay.passes[hand.seat]; return p ? [p.left, p.partner, p.right] : []; })()
    : action?.type === 'play' ? action.cards : [];
  const ai = decision.pass ? [decision.pass.left, decision.pass.partner, decision.pass.right]
    : decision.suggestion?.type === 'play' ? decision.suggestion.cards : [];
  for (const c of mine) marks.set(cardId(c), { label: 'You', title: 'You played this', tone: 'out' });
  for (const c of ai) {
    const both = marks.has(cardId(c));
    marks.set(cardId(c), { label: both ? 'Both' : 'AI', title: both ? 'You and the AI both chose this' : 'The AI would have played this', tone: 'ai' });
  }

  const good = d.delta < 0;
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="w-full text-left rounded-xl bg-black/25 hover:bg-black/40 ring-1 ring-cream/10 hover:ring-sky-300/60 transition-colors px-4 py-3 grid grid-cols-[minmax(0,13rem)_auto_minmax(0,1fr)_auto] items-center gap-4"
        title="Open this moment of the hand"
      >
        <div className="min-w-0">
          <div className="text-xl font-bold text-cream">Hand {hand.replay.roundNumber} · {where}</div>
          <div className="text-lg text-gray-400 leading-snug">{situation}</div>
          {frame.wish != null && decision.kind === 'play' && <div className="text-lg text-ochre-light">Wish: {RANK_NAMES[frame.wish]}</div>}
        </div>
        <div className="pointer-events-none w-[370px]"><OpenHand cards={handCards} marks={marks} maxWidth={360} /></div>
        <div className="min-w-0 text-xl leading-snug">
          <div><span className="text-gray-400">You: </span><span className="text-cream font-semibold">{playerChoiceLabel(hand, decision)}</span></div>
          <div><span className="text-gray-400">AI: </span><span className="text-sky-300 font-semibold">{aiChoiceLabel(hand, decision)}</span></div>
        </div>
        <div className="text-right">
          <div className={`text-3xl font-extrabold tabular-nums ${good ? 'text-good' : 'text-sky-300'}`}>{pct(Math.abs(d.delta))}</div>
          <div className="text-lg text-gray-400 tabular-nums">±{d.se.toFixed(1)} · {pts(good ? -d.margin : d.margin)}</div>
          <div className="text-base text-gray-500">{good ? 'AI rates yours higher' : 'AI rates its pick higher'}</div>
        </div>
      </button>
    </li>
  );
}
