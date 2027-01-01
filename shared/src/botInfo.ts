/**
 * What the bot (`tichu live`, dave-orr/Tichu-ai) says about itself each time
 * it asks for a seat: the bot spec it plays, with `best` spelled out
 * (`dnet:nets/dnet4-c2849.dnet`), and the git commit it was built from. The
 * waiting room shows it so people can tell which bot is live. Older bots
 * send neither.
 */
export type BotInfo = {
  bot: string;
  build: string | null;
};

const MAX_BOT = 100;
const MAX_BUILD = 40;
/** Printable ASCII without spaces: bot specs and commit ids need nothing else. */
const SAFE = /^[\x21-\x7e]+$/;

function field(v: unknown, max: number): string | null {
  return typeof v === 'string' && v.length <= max && SAFE.test(v) ? v : null;
}

/** The bot's identity from a join request body, or null if it sent none (or junk). */
export function parseBotInfo(body: unknown): BotInfo | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  const bot = field(b.bot, MAX_BOT);
  if (!bot) return null;
  return { bot, build: field(b.build, MAX_BUILD) };
}

/**
 * A bot spec with its model paths cut to the file's stem, and a family
 * prefix dropped when the stem repeats it: `dnet:nets/dnet4-c2849.dnet` →
 * `dnet4-c2849`, `dsearch:runs/big` → `dsearch:big`, `h2` → `h2`.
 */
export function botShortName(spec: string): string {
  const parts = spec.split(':').map(p => (p.includes('/') ? p.slice(p.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '') : p));
  const out: string[] = [];
  for (const p of parts) {
    const prev = out[out.length - 1];
    if (prev !== undefined && p.startsWith(prev) && /^[a-z]+$/.test(prev)) out[out.length - 1] = p;
    else out.push(p);
  }
  return out.join(':');
}

/** How the waiting room names a bot: `dnet4-c2849 · 2ca812c`. */
export function botLabel(info: BotInfo): string {
  const name = botShortName(info.bot);
  return info.build ? `${name} · ${info.build}` : name;
}
