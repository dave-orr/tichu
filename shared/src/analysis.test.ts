import { describe, it, expect } from 'vitest';
import { summarizeAnalysis, playerChoiceLabel, aiChoiceLabel, passLabel, type AnalyzedHand, type GameAnalysis, type GradedDecision } from './analysis.js';
import type { HandReplay } from './replay.js';
import type { NormalCard, Seat } from './types.js';

function c(rank: number, suit: 'jade' | 'sword' | 'pagoda' | 'star' = 'jade'): NormalCard {
  return { type: 'normal', suit, rank: rank as NormalCard['rank'] };
}

function replay(): HandReplay {
  return {
    roundNumber: 2,
    names: ['Ann', 'Ben', 'Cat', 'Dan'],
    dealt: [[c(2), c(3), c(4), c(14)], [], [], []],
    passes: [{ left: c(2), partner: c(3), right: c(4) }, null, null, null],
    grand: [false, false, false, false],
    actions: [
      { type: 'play', at: 1, seat: 0, cards: [c(9), c(9, 'star')], trick: 0 },
      { type: 'pass', at: 2, seat: 1 },
      { type: 'pass', at: 3, seat: 0 },
    ],
    outOrder: [0, 1, 2, 3] as Seat[],
  };
}

const delta = (hand: number, handSe: number, game = hand, gameSe = handSe) =>
  ({ margin: hand * 2, marginSe: handSe * 2, hand, handSe, game, gameSe });

function analysis(decisions: GradedDecision[], extra: AnalyzedHand[] = []): GameAnalysis {
  return { gameId: 'g', seat: 0, status: 'ready', done: 1, total: 1, hands: [{ replay: replay(), seat: 0, decisions }, ...extra] };
}

describe('summarizeAnalysis', () => {
  it('splits clear gaps either way from close or uncertain ones, biggest first', () => {
    const a = analysis([
      { kind: 'pass', same: true },
      { kind: 'play', action: 0, same: false, suggestion: { type: 'pass' }, delta: delta(30, 5) },   // AI +3.0 pts
      { kind: 'play', action: 2, same: false, suggestion: { type: 'play', cards: [c(14)] }, delta: delta(80, 10) }, // AI +8.0
      { kind: 'play', action: 2, same: false, suggestion: { type: 'pass' }, delta: delta(40, 30) },  // uncertain
      { kind: 'play', action: 2, same: false, suggestion: { type: 'pass' }, delta: delta(10, 1) },   // too small
      { kind: 'play', action: 0, same: false, suggestion: { type: 'pass' }, delta: delta(-50, 10) }, // player better
      { kind: 'wish', action: 0, same: false, suggestion: { type: 'wish', rank: 8 } },              // not played out
    ]);
    const s = summarizeAnalysis(a, 'hand');
    expect(s.aiBetter.map(d => d.delta)).toEqual([8, 3]);
    expect(s.aiBetter[0].se).toBe(1);
    expect(s.aiBetter[0].margin).toBe(160);
    expect(s.playerBetter.map(d => d.delta)).toEqual([-5]);
    expect(s.close).toBe(3);
    expect(s.matched).toBe(1);
    expect(s.decisions).toBe(7);
  });

  it('measures in the chosen view', () => {
    const a = analysis([{ kind: 'play', action: 0, same: false, suggestion: { type: 'pass' }, delta: delta(5, 1, 60, 10) }]);
    expect(summarizeAnalysis(a, 'hand').aiBetter).toHaveLength(0);
    expect(summarizeAnalysis(a, 'game').aiBetter.map(d => d.delta)).toEqual([6]);
  });

  it('counts skipped hands apart', () => {
    const a = analysis([], [{ replay: replay(), seat: 0, decisions: [], skipped: 'older log' }]);
    expect(summarizeAnalysis(a, 'hand')).toMatchObject({ skipped: 1, decisions: 0 });
  });
});

describe('choice labels', () => {
  it('names what the player did and what the AI would have', () => {
    const hand: AnalyzedHand = { replay: replay(), seat: 0, decisions: [] };
    expect(playerChoiceLabel(hand, { kind: 'play', action: 0, same: false })).toBe('Pair, 9s');
    expect(playerChoiceLabel(hand, { kind: 'play', action: 2, same: false })).toBe('Pass');
    expect(playerChoiceLabel(hand, { kind: 'pass', same: false })).toBe('2 left · 3 to partner · 4 right');
    expect(aiChoiceLabel(hand, { kind: 'play', action: 0, same: false, suggestion: { type: 'pass' } })).toBe('Pass');
    expect(aiChoiceLabel(hand, { kind: 'pass', same: false, pass: { seat: 0, left: c(14), partner: c(3), right: { type: 'special', name: 'dog' } } }))
      .toBe('A left · 3 to partner · Dog right');
    expect(passLabel({ left: c(11), partner: c(2), right: c(5) })).toBe('J left · 2 to partner · 5 right');
  });
});
