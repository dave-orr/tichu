import {
  engineRoundLog, handReplayFromLog,
  type AnalyzedHand, type GameAnalysis, type HandReplay, type RoundLog, type Seat,
} from '@tichu/shared';
import { aiEngineAvailable, evaluateHand } from './aiEngine.js';
import { loadStoredAnalysis, saveStoredAnalysis, type StoredAnalysis } from './stats.js';

/**
 * "AI analysis" of a finished game for one player: the engine grades the
 * player's decisions hand by hand (`evaluateHand`), and the result is kept
 * with the game (`games/{gameId}/analysis/{seat}`), so each seat of a game is
 * analysed once, whoever asks and from wherever (the game-over screen or the
 * history). While it runs, everyone waiting on it gets progress updates.
 */

/** Bump to have stored analyses redone (e.g. after the engine's grading changes). */
const ANALYSIS_VERSION = 1;
/** Games analysed or waiting at once; beyond this, ask to try later. */
const MAX_RUNNING = 3;
/** Finished analyses kept in memory (the full answer, hands included). */
const CACHE_MAX = 40;

type Listener = (analysis: GameAnalysis) => void;
type Job = { analysis: GameAnalysis; listeners: Set<Listener> };

const jobs = new Map<string, Job>();
let running = 0;

const keyOf = (gameId: string, seat: Seat) => `${gameId}:${seat}`;

/** Where the hands come from: the round logs of the game (null if it can't be read). */
export type HandSource = () => Promise<HandReplay[] | null>;

/**
 * Ask for `seat`'s analysis of a game. `listener` hears the current state at
 * once, then every update until it's ready (or failed). Returns a function
 * that stops listening.
 */
export function requestGameAnalysis(gameId: string, seat: Seat, source: HandSource, listener: Listener): () => void {
  const key = keyOf(gameId, seat);
  let job = jobs.get(key);
  if (job && job.analysis.status === 'error') {
    jobs.delete(key);
    job = undefined;
  }
  if (!job) {
    if (!aiEngineAvailable()) {
      listener(failed(gameId, seat, 'The AI engine is not installed on this server'));
      return () => {};
    }
    if (running >= MAX_RUNNING) {
      listener(failed(gameId, seat, 'The AI is busy with other games, try again in a few minutes'));
      return () => {};
    }
    job = { analysis: { gameId, seat, status: 'working', done: 0, total: 0, hands: [] }, listeners: new Set() };
    jobs.set(key, job);
    trimCache();
    run(job, source);
  }
  const j = job;
  j.listeners.add(listener);
  listener(progressOf(j.analysis));
  return () => { j.listeners.delete(listener); };
}

function failed(gameId: string, seat: Seat, message: string): GameAnalysis {
  return { gameId, seat, status: 'error', message, done: 0, total: 0, hands: [] };
}

/** Updates while working carry no hands (they're sent once, when ready). */
function progressOf(a: GameAnalysis): GameAnalysis {
  return a.status === 'working' ? { ...a, hands: [] } : a;
}

function notify(job: Job) {
  const a = progressOf(job.analysis);
  for (const l of job.listeners) l(a);
  if (job.analysis.status !== 'working') job.listeners.clear();
}

function trimCache() {
  while (jobs.size > CACHE_MAX) {
    const oldest = [...jobs.entries()].find(([, j]) => j.analysis.status !== 'working');
    if (!oldest) return;
    jobs.delete(oldest[0]);
  }
}

async function run(job: Job, source: HandSource) {
  running++;
  const { gameId, seat } = job.analysis;
  try {
    const replays = await source();
    if (!replays || replays.length === 0) throw new Error('This game has no hand-by-hand record to analyse');
    job.analysis.total = replays.length;

    const stored = await loadStoredAnalysis(gameId, seat).catch(() => null);
    const saved = stored?.version === ANALYSIS_VERSION ? stored : null;
    const hands: AnalyzedHand[] = [];
    let fresh = false;
    for (const replay of replays) {
      const prior = saved?.hands.find(h => h.roundNumber === replay.roundNumber);
      if (prior) {
        hands.push({ replay, seat: prior.seat, decisions: prior.decisions, ...(prior.skipped ? { skipped: prior.skipped } : {}) });
      } else {
        hands.push(await analyzeHand(replay, seat));
        fresh = true;
      }
      job.analysis.done = hands.length;
      notify(job);
    }
    job.analysis = { ...job.analysis, status: 'ready', hands };
    notify(job);
    if (fresh) {
      const toStore: StoredAnalysis = {
        version: ANALYSIS_VERSION,
        createdAt: Date.now(),
        hands: hands.map(h => ({ roundNumber: h.replay.roundNumber, seat: h.seat, decisions: h.decisions, ...(h.skipped ? { skipped: h.skipped } : {}) })),
      };
      saveStoredAnalysis(gameId, seat, toStore).catch(err => console.error('[game-analysis] could not save:', err));
    }
  } catch (e) {
    console.error(`[game-analysis] ${gameId} seat ${seat}:`, e);
    job.analysis = { ...job.analysis, status: 'error', message: e instanceof Error ? e.message : 'The AI could not analyse this game', hands: [] };
    notify(job);
  } finally {
    running--;
  }
}

async function analyzeHand(replay: HandReplay, seat: Seat): Promise<AnalyzedHand> {
  if (replay.actions.length === 0) return { replay, seat, decisions: [], skipped: 'This hand was played before play-by-play records were kept' };
  const log = engineRoundLog(replay);
  if (!log) return { replay, seat, decisions: [], skipped: 'This hand is missing a pass, so the AI cannot replay it' };
  try {
    return { replay, seat, decisions: await evaluateHand(log, seat) };
  } catch (e) {
    return { replay, seat, decisions: [], skipped: e instanceof Error ? e.message : 'The AI could not analyse this hand' };
  }
}

/** The hands of a game from its round logs (oldest first), with `extra` (the hand just played, which may not be saved yet) merged in. */
export function replaysFromLogs(logs: RoundLog[] | null, extra: HandReplay | null): HandReplay[] {
  const byRound = new Map<number, HandReplay>();
  for (const log of logs ?? []) byRound.set(log.roundNumber, handReplayFromLog(log));
  if (extra) byRound.set(extra.roundNumber, extra);
  return [...byRound.values()].sort((a, b) => a.roundNumber - b.roundNumber);
}

/** Seat `uid` played in a game (the seat that holds it in most hands), or null. */
export function seatOfUid(logs: RoundLog[], uid: string): Seat | null {
  const counts = [0, 0, 0, 0];
  for (const log of logs) for (const p of log.players) if (p.uid === uid) counts[p.seat]++;
  const best = counts.indexOf(Math.max(...counts));
  return counts[best] > 0 ? best as Seat : null;
}
