/**
 * Whether a bot (`tichu live`, dave-orr/Tichu-ai) is ready to fill AI seats,
 * and which bot it is.
 *
 * While it has room for more seats the bot polls `POST /api/join` every few
 * seconds, so a recent poll means a seat marked for AI now will be filled.
 * The waiting room offers "Add bot" only then, so nobody marks a seat that no
 * bot will take. (A bot already playing its maximum number of seats stops
 * polling, and correctly counts as unavailable.)
 *
 * Each poll and join also carries the bot's identity (`BotInfo`: its spec
 * and build, see shared/src/botInfo.ts), shown on the Add bot button and
 * under each seated bot.
 */
import type { BotInfo } from '@tichu/shared';

/** How long after its last poll a bot still counts as available. */
export const BOT_PRESENCE_TTL_MS = 15_000;

let lastPollAt = 0;
let lastBot: BotInfo | null = null;

export function noteBotPoll(info: BotInfo | null = null, now = Date.now()): void {
  lastPollAt = now;
  lastBot = info;
}

export function isBotAvailable(now = Date.now()): boolean {
  return lastPollAt > 0 && now - lastPollAt < BOT_PRESENCE_TTL_MS;
}

/** The bot that is polling for seats, if it is and it said who it is. */
export function availableBot(now = Date.now()): BotInfo | null {
  return isBotAvailable(now) ? lastBot : null;
}

/**
 * Which bot took each seat, by the API player id the join returned (unique
 * per join, and it follows the bot across seat moves). Bounded: the oldest
 * joins go first. Not persisted, so after a server restart seated bots show
 * no label until they next join.
 */
const seatedBots = new Map<string, BotInfo>();
const MAX_SEATED = 2000;

export function noteBotSeated(player: string, info: BotInfo | null): void {
  if (!info) return;
  seatedBots.set(player, info);
  if (seatedBots.size > MAX_SEATED) {
    const oldest = seatedBots.keys().next().value;
    if (oldest !== undefined) seatedBots.delete(oldest);
  }
}

export function seatedBot(player: string): BotInfo | null {
  return seatedBots.get(player) ?? null;
}
