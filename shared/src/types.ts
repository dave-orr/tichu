// ===== Cards =====

export type Suit = 'jade' | 'sword' | 'pagoda' | 'star';

// 2-14 where J=11, Q=12, K=13, A=14
export type NormalRank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

export type SpecialCardName = 'mahjong' | 'dog' | 'phoenix' | 'dragon';

export type NormalCard = {
  type: 'normal';
  suit: Suit;
  rank: NormalRank;
};

export type SpecialCard = {
  type: 'special';
  name: SpecialCardName;
};

export type Card = NormalCard | SpecialCard;

// ===== Combinations =====

export type ComboType =
  | 'single'
  | 'pair'
  | 'consecutivePairs'
  | 'triple'
  | 'fullHouse'
  | 'straight'
  | 'fourOfAKindBomb'
  | 'straightFlushBomb';

export type Combo = {
  type: ComboType;
  cards: Card[];
  rank: number;      // primary rank for comparison
  length: number;    // number of cards (for straights/consecutive pairs matching)
};

// ===== Invite System =====

export type InvitablePlayer = {
  uid: string;
  displayName: string;
  photoURL: string | null;
  playedWith: boolean;
  isOnline: boolean;
  isAvailable: boolean;
};

// ===== Elo =====

/** Default rating for a player/pair with no rated games yet. */
export const ELO_INITIAL = 1500;
/** Logistic divisor: a 400-point gap ≈ 91% expected score. */
export const ELO_DIVISOR = 400;
/** Higher K while a player is still "provisional" (few games), so ratings settle quickly. */
export const ELO_K_PROVISIONAL = 40;
/** Number of rated games before switching to the steady-state K. */
export const ELO_PROVISIONAL_GAMES = 10;
/** Steady-state K-factor once a player is established. */
export const ELO_K_STANDARD = 24;

/** Expected score (0..1) for a rating `self` against a rating `opp`. */
export function eloExpected(self: number, opp: number): number {
  return 1 / (1 + Math.pow(10, (opp - self) / ELO_DIVISOR));
}

/** K-factor based on how many rated games have been played. */
export function eloKFactor(gamesPlayed: number): number {
  return gamesPlayed < ELO_PROVISIONAL_GAMES ? ELO_K_PROVISIONAL : ELO_K_STANDARD;
}

/** Per-seat and per-team Elo snapshot for the waiting room / team selection. */
export type RoomElos = {
  seatElos: (number | null)[];   // index = seat; null for empty/unauthenticated seats
  teamElos: [number | null, number | null]; // pairing Elo, null unless both seats are authenticated
};

/** Historical head-to-head record between the two pairings seated in a room,
 *  computed from finished-game summaries (including the game just ended). */
export type HeadToHead = {
  games: number;           // finished games between exactly these two pairings
  wins: [number, number];  // wins by current team index (0 = seats 0&2); draws = games - wins[0] - wins[1]
};

/** Elo changes emitted to clients at the end of a game. */
export type EloUpdate = {
  seatElos: (number | null)[];     // new individual ratings, index = seat
  seatDeltas: (number | null)[];   // change applied this game, index = seat
  teamElos: [number | null, number | null];   // new pairing ratings
  teamDeltas: [number | null, number | null]; // pairing changes this game
};

// ===== Game Settings =====

/** Look and feel of the table and cards, chosen by the room creator. */
export type Theme = 'papercraft' | 'kawaii' | 'halloween' | 'baroque' | 'magic' | 'kids-table' | 'gnomes';
/**
 * `selectable: false` keeps a theme built and shipped but out of the picker
 * (and rejected by the server) until it's switched on, e.g. a seasonal one.
 */
export const THEMES: readonly { id: Theme; name: string; description: string; selectable: boolean }[] = [
  { id: 'papercraft', name: 'Papercraft', description: 'Cut-paper cards on green felt', selectable: true },
  { id: 'baroque', name: 'Classic Baroque', description: 'Hand-painted court cards on jade lacquer', selectable: true },
  { id: 'magic', name: 'Magic', description: 'Five storybook realms of magic; each game deals four', selectable: true },
  // Seasonal (Christmas): retire it after the holidays, set it selectable again next December.
  { id: 'gnomes', name: 'Gnomes', description: 'Stitched wool-felt Christmas gnomes on spruce green', selectable: true },
  // Seasonal (Thanksgiving): set it selectable again next November.
  { id: 'kids-table', name: "Kids' Table", description: 'Crayon hand turkeys on the kids\' menu placemat', selectable: false },
  // Retired from the picker; rooms already on them keep drawing them.
  // Halloween is seasonal: set it selectable again next October.
  { id: 'halloween', name: 'Halloween', description: 'Moonlit table, pumpkins, bats and friendly monsters', selectable: false },
  { id: 'kawaii', name: 'Kawaii', description: 'Pastel table, cute faces on everything', selectable: false },
];

export type GameSettings = {
  countPoints: boolean;   // show captured point totals by player names
  cardsSeen: boolean;     // show remaining card counts (cards not yet played)
  showPassedCards: boolean; // show cards you passed during play
  clockwise: boolean;     // play direction: true = clockwise, false = counterclockwise
  /**
   * Display only: draw the table mirrored (each player's right and left
   * opponents swap sides on screen), so turns visually travel the other way
   * while who plays after whom is unchanged. The organizer toggles it
   * mid-game (`set-mirror-table`); absent means false.
   */
  mirrorTable?: boolean;
  targetScore: number;    // score needed to win (default 1000)
  /**
   * Learning mode: every hand is face up to the whole table for the whole
   * game. Chosen at room setup; such games are practice, so they leave Elo,
   * achievements, stats and game history alone. Absent in older rooms.
   */
  learningMode?: boolean;
  /** Optional: absent in rooms and saved settings from before themes existed. */
  theme?: Theme;
};

export const DEFAULT_SETTINGS: GameSettings = {
  countPoints: false,
  cardsSeen: false,
  showPassedCards: false,
  clockwise: false,
  targetScore: 1000,
  learningMode: false,
  theme: 'magic',
};

/**
 * The Magic theme's five painted suits (sun, water, skull, fire, forest),
 * named after their colours. A game on that table deals with four of them,
 * drawn at random when it starts (GameState.themeSuits).
 */
export const MAGIC_SUITS = ['white', 'blue', 'black', 'red', 'green'] as const;
export type MagicSuit = typeof MAGIC_SUITS[number];
/** Which themed suit each of the game's four suits is drawn as (four
 *  different ones). Only the art changes: rules and play see the usual suits. */
export type ThemeSuits = Record<Suit, MagicSuit>;

/** True if new rooms may use this theme (see THEMES `selectable`). */
export function isSelectableTheme(theme: unknown): theme is Theme {
  return THEMES.some(t => t.selectable && t.id === theme);
}

// ===== Game State =====

export type Phase =
  | 'waiting'          // waiting for players to join
  | 'dealing'          // cards being dealt
  | 'grandTichuWindow' // players deciding on Grand Tichu (first 8 cards)
  | 'passing'          // players selecting cards to pass
  | 'playing'          // main gameplay
  | 'roundEnd'         // showing round results
  | 'gameEnd';         // game over

export type Seat = 0 | 1 | 2 | 3; // N=0, E=1, S=2, W=3; 0&2 are partners, 1&3 are partners

export type TichuCall = 'none' | 'small' | 'grand';

export type Player = {
  id: string;
  name: string;
  photoURL: string | null;
  seat: Seat;
  hand: Card[];
  tricksWon: Card[][]; // cards collected from won tricks
  tichuCall: TichuCall;
  hasPlayedFirstCard: boolean;
  isOut: boolean;       // true when all cards played
  outOrder: number;     // 0 = not out, 1 = first out, 2 = second, etc.
  grandTichuDecided: boolean; // has decided whether to call grand tichu
  passedCards: boolean;  // has selected cards to pass
  isAi: boolean;         // true for API-connected AI players
};

export type Team = {
  players: [Seat, Seat]; // the two seat indices
  score: number;         // cumulative across rounds
};

export type PassSelection = {
  left: Card | null;
  partner: Card | null;
  right: Card | null;
};

export type ReceivedCard = {
  card: Card;
  fromSeat: Seat;
};

export type GameState = {
  phase: Phase;
  players: [Player, Player, Player, Player];
  teams: [Team, Team]; // team 0 = seats 0,2; team 1 = seats 1,3
  currentTrick: Combo | null;
  currentTrickPlays: TrickPlay[]; // all plays in current trick, in order
  passCount: number;           // consecutive passes
  passedSeats: Seat[];         // seats whose most recent action this trick was a pass (cleared each trick)
  turnIndex: Seat;             // whose turn it is
  lastPlayedBy: Seat | null;   // who played the current top combo
  mahJongWish: NormalRank | null; // active wish (null = no wish)
  mahJongWishPending: boolean;    // true = mah jong was played, waiting for wish selection
  outCount: number;            // how many players are out
  roundNumber: number;
  deck: Card[];                // remaining deck (only during deal)
  bombWindow: boolean;         // true = waiting for bomb responses
  trickCountdown: { winner: Seat; durationMs: number } | null; // countdown before awarding trick (durationMs is shortened when no bomb is possible)
  dragonGiveaway: boolean;     // true = dragon winner must choose opponent
  dragonGiveawayBy: Seat | null;
  /** Pending concession awaiting the opponents' answer; play is paused while set.
   *  Optional: absent in room snapshots taken before this field existed. */
  concedeOffer?: ConcedeOffer | null;
  settings: GameSettings;
  playedCards: Card[];         // all cards played/discarded this round (for cards-seen tracking)
  roundEndReady: Seat[];       // seats that have acknowledged round results
  roundHistory: RoundHistoryEntry[]; // score history for all completed rounds
  receivedCards: [ReceivedCard[], ReceivedCard[], ReceivedCard[], ReceivedCard[]]; // cards received from passing, per seat
  /** Magic theme: which four of its five suits this game's cards wear
   *  (see pickThemeSuits), drawn when the game starts. Null for every other
   *  theme and before a game starts; absent in older room snapshots. */
  themeSuits?: ThemeSuits | null;
};

export type ConcedeOffer = {
  by: Seat;         // the conceding player
  accepted: Seat[]; // opponents who have accepted so far
};

export type TrickPlay = {
  seat: Seat;
  cards: Card[];
};

// ===== Socket Events =====

export type ClientEvent =
  | { type: 'create-room'; playerName: string }
  | { type: 'join-room'; roomCode: string; playerName: string }
  | { type: 'start-game' }
  | { type: 'call-grand-tichu'; call: boolean }
  | { type: 'call-small-tichu' }
  | { type: 'pass-cards'; left: Card; partner: Card; right: Card }
  | { type: 'play-cards'; cards: Card[] }
  | { type: 'pass-turn' }
  | { type: 'bomb'; cards: Card[] }
  | { type: 'give-dragon-trick'; to: Seat }
  | { type: 'mah-jong-wish'; rank: NormalRank }
  | { type: 'decline-bomb' }; // during bomb window

export type ServerEvent =
  | { type: 'room-created'; roomCode: string }
  | { type: 'player-joined'; playerName: string; seat: Seat }
  | { type: 'game-state'; state: ClientGameState }
  | { type: 'error'; message: string }
  | { type: 'grand-tichu-prompt'; cards: Card[] } // first 8 cards
  | { type: 'round-result'; result: RoundResult }
  | { type: 'game-over'; winner: 0 | 1; finalScores: [number, number] };

// What the client sees (hands hidden for other players)
export type ClientGameState = Omit<GameState, 'players' | 'deck' | 'receivedCards'> & {
  players: [ClientPlayer, ClientPlayer, ClientPlayer, ClientPlayer];
  myHand: Card[];
  mySeat: Seat;
  myReceivedCards: ReceivedCard[];
  /** Learning mode: every seat's hand (index = seat), face up for all. Null otherwise. */
  openHands?: Card[][] | null;
  /** The finished hand being reviewed face up, and the moment the table is looking at. */
  review?: ReviewSession | null;
  /** True when the hand that just ended can be reviewed (roundEnd / gameEnd). */
  reviewAvailable?: boolean;
  /** True when the server can ask the AI engine (dave-orr/tichu-ai) about a reviewed hand. */
  reviewAiAvailable?: boolean;
  /** On the game-over screen of a game that can be analysed (not learning mode): its id, for `analyze-game`. */
  analysisGameId?: string;
};

/**
 * An end-of-hand review: the hand's replay and the shared position in it.
 * Anyone at the table can move the shared position; `by` is who moved it last.
 */
export type ReviewSession = {
  replay: import('./replay.js').HandReplay;
  step: number;
  by: Seat | null;
  /** The AI engine's suggestions for this hand, once someone asked (`review-ai`). */
  ai?: ReviewAi | null;
};

/** What the AI engine would have done at one decision (`tichu analyze` in dave-orr/tichu-ai). */
export type AiSuggestion =
  | { type: 'play'; cards: Card[]; phoenixAs?: NormalRank }
  | { type: 'pass' }
  | { type: 'wish'; rank: NormalRank | null }
  | { type: 'dragon'; to: Seat };

/** The engine's choice at the decision behind `HandReplay.actions[action]`. */
export type AiDecision = { action: number; seat: Seat; suggestion: AiSuggestion };

/** What the engine would have passed from a seat's dealt hand. */
export type AiPass = { seat: Seat; left: Card; partner: Card; right: Card };

/**
 * The engine's second opinion on a reviewed hand: every seat's pass, each
 * on-turn play or pass that had a choice, the wish and the Dragon gift, each
 * decided from that seat's own view (its hand and what had been played).
 */
export type ReviewAi =
  | { status: 'working' }
  | { status: 'ready'; passes: AiPass[]; decisions: AiDecision[] }
  | { status: 'error'; message: string };

export type ClientPlayer = Omit<Player, 'hand' | 'tricksWon'> & {
  cardCount: number;       // how many cards they hold
  trickCount: number;      // how many tricks they've won
  capturedPoints: number;  // total card points captured so far
  isAi: boolean;           // true for API-connected AI players
};

/** One player's Tichu/Grand call and its outcome, recorded per round. */
export type RoundTichuCall = {
  seat: Seat;
  call: 'small' | 'grand';
  made: boolean;
};

export type RoundHistoryEntry = {
  roundNumber: number;
  cardPoints: [number, number];
  tichuBonuses: [number, number];
  roundTotal: [number, number];
  cumulativeScores: [number, number];
  /** Optional: absent in room snapshots taken before this field existed. */
  tichuCalls?: RoundTichuCall[];
};

import type { AchievementEvent } from './achievements.js';

/** One batch of point cards on the scoring screen, and why it counts for `team`. */
export type PointCardGroup = {
  team: 0 | 1;
  /** Seat holding the cards: the trick winner / Dragon recipient / first out.
   *  null for the last player's hand, which goes to the whole opposing team. */
  seat: Seat | null;
  /** won: tricks this seat won. dragon: Dragon tricks gifted to this seat.
   *  lastTricks: the last player's tricks, handed to the first out.
   *  lastHand: cards left in `from`'s hand, handed to the opposing team. */
  source: 'won' | 'dragon' | 'lastTricks' | 'lastHand';
  /** The seat the cards came from, for lastTricks / lastHand. */
  from?: Seat;
  /** Only the point cards (5, 10, K, Dragon, Phoenix). */
  cards: Card[];
  points: number;
};

export type RoundResult = {
  teamScores: [number, number]; // card points this round
  tichuBonuses: [number, number];
  isDoubleVictory: boolean;
  doubleVictoryTeam?: 0 | 1;
  totalScores: [number, number]; // cumulative
  outOrder: [Seat, Seat, Seat, Seat]; // order players went out (last = still had cards)
  concededBy?: Seat; // set when the round ended via concession
  /** Where the point cards went (empty on a double victory). Optional: absent
   *  in results replayed from room snapshots taken before this field existed. */
  pointCards?: PointCardGroup[];
  /** Achievements earned this round (and, at game end, by the game). Set by the server. */
  achievements?: AchievementEvent[];
};

// ===== Round Log (for analytics) =====

export type RoundLogPlayerEntry = {
  seat: Seat;
  uid: string | null;
  name: string;
  team: 0 | 1;
  tichuCall: TichuCall;
  outOrder: number;
  initialHand: Card[];
  /** The 8 cards seen before the Grand Tichu decision. Absent in older logs. */
  firstEight?: Card[];
  passedLeft: Card | null;
  passedPartner: Card | null;
  passedRight: Card | null;
};

export type RoundLog = {
  gameId: string;
  roundNumber: number;
  timestamp: number;
  scoresBeforeRound: [number, number];
  scoresAfterRound: [number, number];
  roundCardPoints: [number, number];
  tichuBonuses: [number, number];
  isDoubleVictory: boolean;
  outOrder: Seat[];
  players: RoundLogPlayerEntry[];
  bombs: Array<{ seat: Seat; cards: Card[] }>;
  dragonGiveaways: Array<{ fromSeat: Seat; toSeat: Seat }>;
  mahJongWishes: Array<{ seat: Seat; rank: NormalRank }>;
  /** Every play in order, grouped into tricks. Absent in older logs. */
  plays?: RoundPlay[];
  /** Table direction this round was played in. Absent in older logs. */
  clockwise?: boolean;
  /**
   * Every accepted action of the play phase, in order, with its time: plays
   * and bombs (as in `plays`, plus the Phoenix's reading), turn passes
   * (including the server's auto-skips), Small Tichu calls, wishes, Dragon
   * gifts and a concession. Enough to replay the round exactly; for bot
   * research (dave-orr/tichu-ai). Absent in older logs.
   */
  actions?: RoundAction[];
};

/** One accepted play. `trick` numbers the round's tricks from 0. */
export type RoundPlay = { seat: Seat; cards: Card[]; trick: number };

/** One accepted action in the round's play phase. `at` is epoch ms. */
export type RoundAction =
  /** A play on the seat's turn (bombs on your own turn and the Dog included). */
  | { type: 'play'; at: number; seat: Seat; cards: Card[]; trick: number; phoenixAs?: NormalRank }
  /** A bomb out of turn (or during the trick countdown). */
  | { type: 'bomb'; at: number; seat: Seat; cards: Card[]; trick: number }
  /** A turn pass. `auto`: the server skipped a seat that couldn't possibly play. */
  | { type: 'pass'; at: number; seat: Seat; auto?: boolean }
  | { type: 'smallTichu'; at: number; seat: Seat }
  /** The Mah Jong wish (null = no wish). */
  | { type: 'wish'; at: number; seat: Seat; rank: NormalRank | null }
  | { type: 'dragon'; at: number; seat: Seat; to: Seat }
  /** The round ended by this seat's accepted concession. */
  | { type: 'concede'; at: number; seat: Seat };

// ===== Completed-game summaries & history (for the stats page) =====

export type GameSummaryPlayer = {
  seat: Seat;
  uid: string | null;
  name: string;
  team: 0 | 1;
};

/** Top-level summary doc written when a game ends; used to list recent games. */
export type GameSummary = {
  gameId: string;
  finishedAt: number;
  players: GameSummaryPlayer[];
  finalScores: [number, number];
  winningTeam: 0 | 1 | null;
  rounds: number;
  /** The table's theme. Absent in summaries from before it was recorded. */
  theme?: Theme;
};

export type GameHistoryCall = {
  seat: Seat;
  name: string;
  team: 0 | 1;
  tichuCall: TichuCall;
  made: boolean;
};

/** One round in the per-game history popup (derived from RoundLog). */
export type GameHistoryRound = {
  roundNumber: number;
  scoresAfterRound: [number, number];
  roundCardPoints: [number, number];
  tichuBonuses: [number, number];
  isDoubleVictory: boolean;
  calls: GameHistoryCall[];
};

// ===== Type Helpers =====

/** Cast an array to a fixed-length 4-tuple. Avoids `as unknown as [T,T,T,T]` throughout. */
export function toPlayers<T>(arr: T[]): [T, T, T, T] {
  return arr as unknown as [T, T, T, T];
}

// ===== Helpers =====

export function cardId(card: Card): string {
  if (card.type === 'special') return card.name;
  return `${card.suit}-${card.rank}`;
}

export function cardsEqual(a: Card, b: Card): boolean {
  return cardId(a) === cardId(b);
}

export function getPartnerSeat(seat: Seat): Seat {
  return ((seat + 2) % 4) as Seat;
}

export function getLeftSeat(seat: Seat): Seat {
  return ((seat + 3) % 4) as Seat;
}

export function getRightSeat(seat: Seat): Seat {
  return ((seat + 1) % 4) as Seat;
}

/**
 * The seat drawn on my screen's left / right. Normally the left opponent is
 * +3 and the right one +1; a mirrored table (`GameSettings.mirrorTable`)
 * swaps the two sides without changing any game logic.
 */
export function getScreenLeftSeat(seat: Seat, mirrored?: boolean): Seat {
  return mirrored ? getRightSeat(seat) : getLeftSeat(seat);
}

export function getScreenRightSeat(seat: Seat, mirrored?: boolean): Seat {
  return mirrored ? getLeftSeat(seat) : getRightSeat(seat);
}

/** Whether turns travel clockwise on screen: the play direction, flipped by a mirrored table. */
export function playsClockwiseOnScreen(settings: Pick<GameSettings, 'clockwise' | 'mirrorTable'>): boolean {
  return settings.clockwise !== !!settings.mirrorTable;
}

/**
 * Who leads after `seat` plays the Dog: their partner, or if the partner is out,
 * the next player still in after the partner in play direction. That can be the
 * Dog's own player when the opponent after the partner is out too.
 * `isOut` is read after the Dog is played.
 */
export function dogLeadSeat(seat: Seat, isOut: readonly boolean[], clockwise: boolean): Seat {
  const advance = clockwise ? getLeftSeat : getRightSeat;
  let next = getPartnerSeat(seat);
  for (let i = 0; i < 4 && isOut[next]; i++) next = advance(next);
  return next;
}

export function getTeamForSeat(seat: Seat): 0 | 1 {
  return (seat % 2) as 0 | 1;
}

export const RANK_NAMES: Record<NormalRank, string> = {
  2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8',
  9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K', 14: 'A',
};

export const SUIT_SYMBOLS: Record<Suit, string> = {
  jade: '🀅',
  sword: '⚔',
  pagoda: '🏯',
  star: '★',
};

export const MAGIC_SUIT_SYMBOLS: Record<MagicSuit, string> = {
  white: '☀',
  blue: '💧',
  black: '💀',
  red: '🔥',
  green: '🌲',
};

export const SPECIAL_NAMES: Record<SpecialCardName, string> = {
  mahjong: 'Mah Jong',
  dog: 'Dog',
  phoenix: 'Phoenix',
  dragon: 'Dragon',
};
