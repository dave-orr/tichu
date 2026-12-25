import { describe, it, expect } from 'vitest';
import { computeAchievements, achievementEvents, currentWinStreak, isFirstGameOnTheme, AchievementId, THEME_ACHIEVEMENTS } from './achievements.js';
import { GameRecord } from './stats.js';
import {
  Card, GameSummary, NormalRank, RoundLog, RoundPlay, Seat, Suit, TichuCall,
} from './types.js';

// Seats 0&2 = team 0 (A + C), seats 1&3 = team 1 (B + D).
const UIDS = ['A', 'B', 'C', 'D'];

const n = (rank: number, suit: Suit = 'jade'): Card => ({ type: 'normal', suit, rank: rank as NormalRank });
const sp = (name: 'mahjong' | 'dog' | 'phoenix' | 'dragon'): Card => ({ type: 'special', name });
const fourOf = (rank: number): Card[] => (['jade', 'sword', 'pagoda', 'star'] as Suit[]).map(s => n(rank, s));

function summary(id: string, over: Partial<GameSummary> = {}): GameSummary {
  return {
    gameId: id,
    finishedAt: 1000,
    players: [0, 1, 2, 3].map(seat => ({
      seat: seat as Seat, uid: UIDS[seat], name: UIDS[seat], team: (seat % 2) as 0 | 1,
    })),
    finalScores: [1000, 500],
    winningTeam: 0,
    rounds: 1,
    ...over,
  };
}

type RoundSpec = {
  before?: [number, number];
  after?: [number, number];
  calls?: Partial<Record<Seat, TichuCall>>;
  outOrder?: Seat[];
  firstEight?: Partial<Record<Seat, Card[]>>;
  bombs?: Seat[];
  plays?: RoundPlay[];
  passes?: Partial<Record<Seat, { left?: Card; partner?: Card; right?: Card }>>;
};

function round(gameId: string, num: number, spec: RoundSpec = {}): RoundLog {
  const outOrder = spec.outOrder ?? [0, 1, 2];
  return {
    gameId, roundNumber: num, timestamp: 0,
    scoresBeforeRound: spec.before ?? [0, 0],
    scoresAfterRound: spec.after ?? [100, 0],
    roundCardPoints: [50, 50],
    tichuBonuses: [0, 0],
    isDoubleVictory: false,
    outOrder,
    players: [0, 1, 2, 3].map(seat => ({
      seat: seat as Seat,
      uid: UIDS[seat],
      name: UIDS[seat],
      team: (seat % 2) as 0 | 1,
      tichuCall: spec.calls?.[seat as Seat] ?? 'none',
      outOrder: outOrder.indexOf(seat as Seat) + 1,
      initialHand: [],
      firstEight: spec.firstEight?.[seat as Seat],
      passedLeft: spec.passes?.[seat as Seat]?.left ?? null,
      passedPartner: spec.passes?.[seat as Seat]?.partner ?? null,
      passedRight: spec.passes?.[seat as Seat]?.right ?? null,
    })),
    bombs: (spec.bombs ?? []).map(seat => ({ seat, cards: fourOf(5) })),
    dragonGiveaways: [],
    mahJongWishes: [],
    plays: spec.plays,
  };
}

function counts(records: GameRecord[], uid: string): Record<AchievementId, number> {
  return Object.fromEntries(computeAchievements(records, uid).map(a => [a.id, a.count])) as Record<AchievementId, number>;
}

describe('computeAchievements', () => {
  it('Grand Theft: made Grand while an opponent also called Grand', () => {
    const records: GameRecord[] = [{
      summary: summary('g'),
      rounds: [
        round('g', 1, { calls: { 0: 'grand', 1: 'grand' }, outOrder: [0, 1, 2] }),
        // Partner's Grand doesn't count; only an opponent's.
        round('g', 2, { calls: { 0: 'grand', 2: 'grand' }, outOrder: [0, 1, 2] }),
      ],
    }];
    expect(counts(records, 'A')['grand-theft']).toBe(1);
    expect(counts(records, 'B')['grand-theft']).toBe(0);
  });

  it('Phoenix Rising / Lazarus: wins from 500+ and 1000+ down', () => {
    const records: GameRecord[] = [
      { summary: summary('g1'), rounds: [round('g1', 1), round('g1', 2, { before: [100, 650] })] },
      { summary: summary('g2'), rounds: [round('g2', 1, { before: [0, 1000] })] },
      // Lost from 600 down: nothing.
      { summary: summary('g3', { winningTeam: 1 }), rounds: [round('g3', 1, { before: [0, 600] })] },
    ];
    const a = counts(records, 'A');
    expect(a['phoenix-rising']).toBe(2);
    expect(a.lazarus).toBe(1);
  });

  it('Buried: the losing team finishes below zero', () => {
    const records: GameRecord[] = [
      { summary: summary('g1', { finalScores: [1020, -40] }), rounds: [round('g1', 1)] },
      { summary: summary('g2', { finalScores: [-10, 1000], winningTeam: 1 }), rounds: [round('g2', 1)] },
      // Losing on exactly zero doesn't count.
      { summary: summary('g3', { finalScores: [1000, 0] }), rounds: [round('g3', 1)] },
    ];
    expect(counts(records, 'B')['buried']).toBe(1);
    expect(counts(records, 'D')['buried']).toBe(1);
    expect(counts(records, 'A')['buried']).toBe(1);
    expect(counts(records, 'C')['buried']).toBe(1);
  });

  it('Photo Finish and Wire to Wire are game-level wins', () => {
    const records: GameRecord[] = [
      {
        summary: summary('g1', { finalScores: [1005, 995] }),
        rounds: [round('g1', 1, { after: [100, 0] }), round('g1', 2, { after: [1005, 995] })],
      },
      // Tied after round 1: not wire to wire.
      {
        summary: summary('g2', { finalScores: [1100, 500] }),
        rounds: [round('g2', 1, { after: [50, 50] }), round('g2', 2, { after: [1100, 500] })],
      },
    ];
    const a = counts(records, 'A');
    expect(a['photo-finish']).toBe(1);
    expect(a['wire-to-wire']).toBe(1);
    const b = counts(records, 'B');
    expect(b['photo-finish']).toBe(0);
    expect(b['wire-to-wire']).toBe(0);
  });

  it('Hat Trick: each run of three made calls counts once', () => {
    const made = (gid: string, i: number) => round(gid, i, { calls: { 0: 'small' }, outOrder: [0, 1, 2] });
    const missed = (gid: string, i: number) => round(gid, i, { calls: { 0: 'small' }, outOrder: [1, 0, 2] });
    const records: GameRecord[] = [{
      summary: summary('g'),
      rounds: [made('g', 1), made('g', 2), missed('g', 3), made('g', 4), made('g', 5), made('g', 6),
        made('g', 7), made('g', 8), made('g', 9)],
    }];
    expect(counts(records, 'A')['hat-trick']).toBe(2);
  });

  it('Double Tap: two of your bombs in one round', () => {
    const records: GameRecord[] = [{
      summary: summary('g'),
      rounds: [round('g', 1, { bombs: [0, 0, 1] }), round('g', 2, { bombs: [0, 2] })],
    }];
    expect(counts(records, 'A')['double-tap']).toBe(1);
    expect(counts(records, 'B')['double-tap']).toBe(0);
  });

  it('Rain of Bombs: the other team plays 5+ bombs in one game, counted once', () => {
    const records: GameRecord[] = [
      // Team 1 bombs 3 + 2 = 5 times across rounds (team 0's own bomb doesn't count).
      { summary: summary('g'), rounds: [round('g', 1, { bombs: [1, 3, 1, 0] }), round('g', 2, { bombs: [3, 1, 1, 3] })] },
      // Only 4 opposing bombs.
      { summary: summary('h'), rounds: [round('h', 1, { bombs: [1, 1, 3, 3, 0] })] },
    ];
    expect(counts(records, 'A')['rain-of-bombs']).toBe(1);
    expect(counts(records, 'C')['rain-of-bombs']).toBe(1);
    expect(counts(records, 'B')['rain-of-bombs']).toBe(0);
    expect(achievementEvents(records[0].rounds)).toContainEqual({ id: 'rain-of-bombs', seats: [0, 2], roundNumber: 2 });
  });

  it("Out-Bombed and Friendly Fire read the play log", () => {
    const plays: RoundPlay[] = [
      { seat: 0, cards: [sp('dragon')], trick: 0 },
      { seat: 0, cards: fourOf(5), trick: 0 },   // A bombs own Dragon
      { seat: 1, cards: fourOf(9), trick: 0 },   // B bombs A's bomb
      { seat: 2, cards: [n(3)], trick: 1 },
      { seat: 3, cards: fourOf(10), trick: 1 },  // not on a bomb
      { seat: 1, cards: fourOf(11), trick: 2 },  // a lead bomb, new trick
    ];
    const records: GameRecord[] = [{ summary: summary('g'), rounds: [round('g', 1, { plays })] }];
    const a = counts(records, 'A');
    expect(a['friendly-fire']).toBe(1);
    expect(a['out-bombed']).toBe(1);
    const d = counts(records, 'D');
    expect(d['out-bombed']).toBe(0);
    expect(counts(records, 'B')['friendly-fire']).toBe(0);
  });

  it('Ganis!: a 14-card straight, Phoenix allowed', () => {
    const straight = [sp('mahjong'), ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((r, i) => n(r, i % 2 ? 'star' : 'jade')), sp('phoenix')];
    const pairs = [7, 8, 9, 10, 11, 12, 13].flatMap(r => [n(r, 'jade'), n(r, 'star')]);
    const records: GameRecord[] = [{
      summary: summary('g'),
      rounds: [round('g', 1, { plays: [{ seat: 0, cards: straight, trick: 0 }, { seat: 2, cards: pairs, trick: 1 }] })],
    }];
    expect(counts(records, 'A').ganis).toBe(1);
    expect(counts(records, 'C').ganis).toBe(0);
  });

  it('Fly the Coop: the play that empties your hand includes the Mah Jong', () => {
    const run = (from: number, len: number) => Array.from({ length: len }, (_, i) => n(from + i, i % 2 ? 'star' : 'jade'));
    const plays: RoundPlay[] = [
      { seat: 1, cards: [sp('mahjong')], trick: 0 },   // B leads it early: not going out
      { seat: 0, cards: run(2, 13), trick: 1 },
      { seat: 0, cards: [sp('mahjong')], trick: 2 },   // A's 14th card, led as a single
      { seat: 2, cards: run(6, 9), trick: 3 },
      { seat: 2, cards: [sp('mahjong'), ...run(2, 4)], trick: 4 }, // C goes out on a straight from the 1
      { seat: 3, cards: run(2, 13), trick: 5 },
      { seat: 3, cards: [n(14)], trick: 6 },           // D goes out, but not on the Mah Jong
    ];
    const records: GameRecord[] = [{ summary: summary('g'), rounds: [round('g', 1, { plays })] }];
    expect(counts(records, 'A')['fly-the-coop']).toBe(1);
    expect(counts(records, 'B')['fly-the-coop']).toBe(0);
    expect(counts(records, 'C')['fly-the-coop']).toBe(1);
    expect(counts(records, 'D')['fly-the-coop']).toBe(0);
  });

  it('Doggy Door: a made Tichu or Grand that goes out on the Dog', () => {
    const run = (from: number, len: number) => Array.from({ length: len }, (_, i) => n(from + i, i % 2 ? 'star' : 'jade'));
    const plays: RoundPlay[] = [
      { seat: 1, cards: run(2, 13), trick: 0 },
      { seat: 1, cards: [sp('dog')], trick: 1 },       // B goes out first on the Dog: Tichu made
      { seat: 0, cards: run(2, 13), trick: 2 },
      { seat: 0, cards: [sp('dog')], trick: 3 },       // A goes out on the Dog, but second: Tichu failed
      { seat: 3, cards: [sp('dog')], trick: 4 },       // D leads the Dog early with a Grand: not going out
      { seat: 3, cards: run(2, 13), trick: 5 },
      { seat: 2, cards: run(2, 13), trick: 6 },
      { seat: 2, cards: [sp('dog')], trick: 7 },       // C goes out on the Dog without a call
    ];
    const records: GameRecord[] = [{
      summary: summary('g'),
      rounds: [round('g', 1, { calls: { 0: 'tichu', 1: 'tichu', 3: 'grand' }, outOrder: [1, 0, 3], plays })],
    }];
    expect(counts(records, 'B')['doggy-door']).toBe(1);
    expect(counts(records, 'A')['doggy-door']).toBe(0);
    expect(counts(records, 'C')['doggy-door']).toBe(0);
    expect(counts(records, 'D')['doggy-door']).toBe(0);

    const grand: GameRecord[] = [{
      summary: summary('h'),
      rounds: [round('h', 1, { calls: { 2: 'grand' }, outOrder: [2, 0, 1], plays: [
        { seat: 2, cards: run(2, 13), trick: 0 }, { seat: 2, cards: [sp('dog')], trick: 1 },
      ] })],
    }];
    expect(counts(grand, 'C')['doggy-door']).toBe(1);
  });

  it('Score-Based Grand: no Dragon, Phoenix or Ace in the first 8', () => {
    const weak = [2, 3, 4, 5, 6, 7, 8, 9].map(r => n(r));
    const withAce = [2, 3, 4, 5, 6, 7, 8, 14].map(r => n(r));
    const withPhoenix = [...[2, 3, 4, 5, 6, 7, 8].map(r => n(r)), sp('phoenix')];
    const records: GameRecord[] = [{
      summary: summary('g'),
      rounds: [
        round('g', 1, { calls: { 0: 'grand', 1: 'grand', 2: 'grand' }, firstEight: { 0: weak, 1: withAce, 2: withPhoenix } }),
        // Weak hand but no Grand call.
        round('g', 2, { firstEight: { 0: weak } }),
      ],
    }];
    expect(counts(records, 'A')['score-based-grand']).toBe(1);
    expect(counts(records, 'B')['score-based-grand']).toBe(0);
    expect(counts(records, 'C')['score-based-grand']).toBe(0);
  });

  it('reports the latest game each achievement was earned in', () => {
    const records: GameRecord[] = [
      { summary: summary('old', { finishedAt: 1, finalScores: [1000, 995] }), rounds: [round('old', 1)] },
      { summary: summary('new', { finishedAt: 2, finalScores: [1000, 990] }), rounds: [round('new', 1)] },
    ];
    const photo = computeAchievements(records, 'A').find(a => a.id === 'photo-finish')!;
    expect(photo.count).toBe(2);
    expect(photo.lastGame?.gameId).toBe('new');
  });
});

describe('achievementEvents (live, per round)', () => {
  it('tags round events with their round and adds game events only once the game is over', () => {
    const made = (i: number) => round('g', i, { calls: { 1: 'small' }, outOrder: [1, 0, 2] });
    const rounds = [made(1), made(2), made(3)];
    rounds[2].bombs = [{ seat: 0, cards: fourOf(5) }, { seat: 0, cards: fourOf(6) }];

    const live = achievementEvents(rounds).filter(e => e.roundNumber === 3);
    expect(live).toEqual(expect.arrayContaining([
      { id: 'double-tap', seats: [0], roundNumber: 3 },
      { id: 'hat-trick', seats: [1], roundNumber: 3 },
    ]));
    expect(live).toHaveLength(2);
    expect(achievementEvents(rounds).some(e => e.roundNumber === null)).toBe(false);

    const ended = achievementEvents(rounds, { winningTeam: 0, finalScores: [1005, 1000] });
    expect(ended).toContainEqual({ id: 'photo-finish', seats: [0, 2], roundNumber: null });
    expect(ended).toContainEqual({ id: 'wire-to-wire', seats: [0, 2], roundNumber: null });
  });
});

describe('Careful What You Wish For', () => {
  const mahjongLead = (seat: Seat): RoundPlay => ({ seat, cards: [sp('mahjong')], trick: 0 });
  const wishRound = (gid: string, plays: RoundPlay[]): RoundLog => ({
    ...round(gid, 1, { plays }), mahJongWishes: [{ seat: 0, rank: 9 as NormalRank }],
  });

  it("credits the wisher when an opponent's bomb fulfils the wish", () => {
    const records: GameRecord[] = [
      // Fulfilled by an opponent's bomb of 9s.
      { summary: summary('g1'), rounds: [wishRound('g1', [mahjongLead(0), { seat: 1, cards: [n(4)], trick: 0 }, { seat: 3, cards: fourOf(9), trick: 0 }])] },
      // Fulfilled by a plain 9 first; a later bomb of 9s doesn't count.
      { summary: summary('g2'), rounds: [wishRound('g2', [mahjongLead(0), { seat: 1, cards: [n(9)], trick: 0 }, { seat: 3, cards: fourOf(9), trick: 0 }])] },
    ];
    expect(counts(records, 'A')['wish-bomb']).toBe(1);
    expect(counts(records, 'A')['evil-genie']).toBe(0);
    expect(counts(records, 'D')['wish-bomb']).toBe(0);
  });

  it("gives Evil Genie instead when the partner's bomb fulfils the wish", () => {
    const records: GameRecord[] = [
      { summary: summary('g1'), rounds: [wishRound('g1', [mahjongLead(0), { seat: 1, cards: [n(4)], trick: 0 }, { seat: 2, cards: fourOf(9), trick: 0 }])] },
      // The wisher's own bomb earns neither.
      { summary: summary('g2'), rounds: [wishRound('g2', [mahjongLead(0), { seat: 1, cards: [n(4)], trick: 0 }, { seat: 0, cards: fourOf(9), trick: 1 }])] },
    ];
    expect(counts(records, 'A')['evil-genie']).toBe(1);
    expect(counts(records, 'A')['wish-bomb']).toBe(0);
    expect(counts(records, 'C')['evil-genie']).toBe(0);
  });
});

describe('Super Partner', () => {
  it('bomb wins the trick, then the same player leads the Dog', () => {
    const plays: RoundPlay[] = [
      { seat: 1, cards: [n(9)], trick: 0 },
      { seat: 0, cards: fourOf(5), trick: 0 },
      { seat: 0, cards: [sp('dog')], trick: 1 },
      // A Dog led after someone else's play doesn't count.
      { seat: 2, cards: [n(3)], trick: 2 },
      { seat: 1, cards: fourOf(7), trick: 2 },
      { seat: 3, cards: [sp('dog')], trick: 3 },
    ];
    const records: GameRecord[] = [{ summary: summary('g'), rounds: [round('g', 1, { plays })] }];
    expect(counts(records, 'A')['super-partner']).toBe(1);
    expect(counts(records, 'B')['super-partner']).toBe(0);
    expect(counts(records, 'D')['super-partner']).toBe(0);
  });
});

describe('Gift Horse', () => {
  const ids = (r: RoundLog) => achievementEvents([r]).filter(e => e.id === 'gift-horse').map(e => e.seats[0]);

  it('passing the Dragon or Phoenix to an opponent, then making the call', () => {
    expect(ids(round('g', 1, { calls: { 0: 'small' }, passes: { 0: { left: sp('dragon') } } }))).toEqual([0]);
    expect(ids(round('g', 1, { calls: { 0: 'grand' }, passes: { 0: { right: sp('phoenix') } } }))).toEqual([0]);
  });

  it('not for a partner pass, a failed call, or no call', () => {
    expect(ids(round('g', 1, { calls: { 0: 'small' }, passes: { 0: { partner: sp('dragon') } } }))).toEqual([]);
    expect(ids(round('g', 1, { calls: { 2: 'small' }, outOrder: [0, 1, 2], passes: { 2: { left: sp('dragon') } } }))).toEqual([]);
    expect(ids(round('g', 1, { passes: { 0: { left: sp('dragon') } } }))).toEqual([]);
  });
});

describe('win streaks', () => {
  // Games for A (team 0), oldest first; true = A's team won, null = a tie.
  const games = (results: Array<boolean | null>): GameRecord[] => results.map((won, i) => ({
    summary: summary(`g${i}`, { finishedAt: i, winningTeam: won === null ? null : won ? 0 : 1 }),
    rounds: [],
  }));

  it('Hot Streak at 5 in a row and Unstoppable at 10, once per streak', () => {
    const c = counts(games(Array(12).fill(true)), 'A');
    expect(c['hot-streak']).toBe(1);
    expect(c['unstoppable']).toBe(1);
  });

  it('a loss or a tie resets the streak', () => {
    const run = [true, true, true, true, false, true, true, true, true, null, true, true, true, true, true];
    expect(counts(games(run), 'A')['hot-streak']).toBe(1);
    expect(counts(games(run), 'B')['hot-streak']).toBe(0);
  });

  it('currentWinStreak counts back from the latest game', () => {
    expect(currentWinStreak(games([true, false, true, true]).map(r => r.summary), 'A')).toBe(2);
    expect(currentWinStreak(games([true, true, false]).map(r => r.summary), 'A')).toBe(0);
  });
});

describe('match-winning hand', () => {
  // Team 0 (A seat 0 + C seat 2) wins the game on round 2.
  const game = (before: [number, number], final: [number, number], call: 'small' | 'grand', outOrder: Seat[] = [0, 1, 2]) => {
    const rounds = [
      round('g', 1, { before: [0, 0], after: before }),
      round('g', 2, { before, after: final, calls: { 0: call }, outOrder }),
    ];
    return achievementEvents(rounds, { winningTeam: 0, finalScores: final });
  };
  const ids = (events: ReturnType<typeof achievementEvents>, id: string) => events.filter(e => e.id === id);

  it('The Last Word: trailing into the final hand, make the call and win', () => {
    const e = ids(game([700, 800], [1020, 900], 'small'), 'last-word');
    expect(e).toEqual([{ id: 'last-word', seats: [0], roundNumber: 2 }]);
    expect(ids(game([800, 700], [1020, 900], 'small'), 'last-word')).toEqual([]);   // was ahead
    expect(ids(game([700, 800], [1020, 900], 'small', [1, 0, 2]), 'last-word')).toEqual([]); // call failed
  });

  it('With a Flourish: a made Grand on the winning hand, 400+ ahead', () => {
    expect(ids(game([800, 500], [1200, 500], 'grand'), 'with-a-flourish')).toHaveLength(1);
    expect(ids(game([800, 500], [1100, 750], 'grand'), 'with-a-flourish')).toEqual([]); // only 350 ahead
    expect(ids(game([800, 300], [1100, 300], 'small'), 'with-a-flourish')).toEqual([]); // Tichu, not Grand
  });

  it('counts for the caller on the stats page', () => {
    const rounds = [
      round('g', 1, { before: [0, 0], after: [700, 800] }),
      round('g', 2, { before: [700, 800], after: [1020, 900], calls: { 0: 'small' } }),
    ];
    const records = [{ summary: summary('g', { finalScores: [1020, 900] }), rounds }];
    expect(counts(records, 'A')['last-word']).toBe(1);
    expect(counts(records, 'C')['last-word']).toBe(0);
  });
});

describe('theme achievements', () => {
  it('everyone at the table earns the theme badge for finishing, win or lose', () => {
    const events = achievementEvents([round('g', 1)], { winningTeam: 1, finalScores: [500, 1000], theme: 'baroque' });
    expect(events.filter(e => e.id === 'old-master')).toEqual([{ id: 'old-master', seats: [0, 1, 2, 3], roundNumber: null }]);
  });

  it("gives every theme its own badge, including the Kids' Table", () => {
    const events = achievementEvents([round('g', 1)], { winningTeam: 0, finalScores: [1000, 300], theme: 'kids-table' });
    expect(events.filter(e => e.id === 'gobble-gobble')).toEqual([{ id: 'gobble-gobble', seats: [0, 1, 2, 3], roundNumber: null }]);
    expect(new Set(Object.values(THEME_ACHIEVEMENTS)).size).toBe(Object.keys(THEME_ACHIEVEMENTS).length);
  });

  it('awards the Gnomes badge to the whole table', () => {
    const events = achievementEvents([round('g', 1)], { winningTeam: 0, finalScores: [1000, 300], theme: 'gnomes' });
    expect(events.filter(e => e.id === 'gnome-sweet-gnome')).toEqual([{ id: 'gnome-sweet-gnome', seats: [0, 1, 2, 3], roundNumber: null }]);
  });

  it('counts each theme once per player on the stats page, and not for summaries without one', () => {
    const records: GameRecord[] = [
      { summary: summary('g1', { theme: 'kawaii' }), rounds: [round('g1', 1)] },
      { summary: summary('g2', { theme: 'kawaii', winningTeam: 1 }), rounds: [round('g2', 1)] },
      { summary: summary('g3', { theme: 'papercraft', winningTeam: null }), rounds: [round('g3', 1)] },
      { summary: summary('g4'), rounds: [round('g4', 1)] }, // from before the theme was recorded
    ];
    for (const uid of UIDS) {
      const c = counts(records, uid);
      expect(c['totally-kawaii']).toBe(1);
      expect(c.crafty).toBe(1);
      expect(c['old-master']).toBe(0);
      expect(c['trick-or-treat']).toBe(0);
    }
  });

  it('dates a once-only badge to the first game that earned it', () => {
    const records: GameRecord[] = [
      { summary: summary('late', { theme: 'magic', finishedAt: 3000 }), rounds: [round('late', 1)] },
      { summary: summary('early', { theme: 'magic', finishedAt: 2000 }), rounds: [round('early', 1)] },
    ];
    const spell = computeAchievements(records, 'A').find(a => a.id === 'spellbound')!;
    expect(spell.count).toBe(1);
    expect(spell.lastGame?.gameId).toBe('early');
  });

  it('knows whether a game was the first on its theme for a player', () => {
    const games = [
      summary('m1', { theme: 'magic', finishedAt: 2000 }),
      summary('m2', { theme: 'magic', finishedAt: 3000 }),
      summary('b1', { theme: 'baroque', finishedAt: 1000 }),
    ];
    expect(isFirstGameOnTheme(games, 'A', 'magic', 'm1')).toBe(true);
    expect(isFirstGameOnTheme(games, 'A', 'magic', 'm2')).toBe(false);
    expect(isFirstGameOnTheme(games, 'A', 'baroque', 'b1')).toBe(true);
    expect(isFirstGameOnTheme(games, 'nobody', 'magic', 'm1')).toBe(false);
  });
});
