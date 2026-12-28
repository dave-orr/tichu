# Tichu Project Notes

## Site

Production site: https://tichu.squidbox.com

Deployed manually on the host with `scripts/deploy.sh`: pm2 runs the built
server as the process `tichu` (`ecosystem.config.js`), behind a reverse proxy.
`dist/` is git-ignored in every workspace, so a deploy **must** run
`npm run build` (shared → server → client) or the server crash-loops on a
missing `@tichu/shared`. pm2 must run with its cwd inside `server/`, since
dotenv resolves `server/.env` against `process.cwd()`. Every boot logs a
banner naming the Node version, cwd, whether `.env` loaded, the port and its
source — read it first when triaging. Deploy steps and outage triage:
`docs/DEPLOY.md`.

Before restarting, check live games: `scripts/rooms.sh` on the host, or the
web dashboard at `/admin` (`server/src/admin.ts`). Both need `ADMIN_TOKEN` in
`server/.env`; without it the data routes are disabled.

## Architecture

Monorepo with three workspaces: `shared/` (game logic, types) → `server/` (Node+Socket.IO) → `client/` (React+Vite+Tailwind).

## Live-Game Persistence & Reconnection

Rooms live in-memory in `server/src/rooms.ts`. Players reconnect via a
persistent client session token (`client/src/utils/session.ts` →
`rejoin-room` handler → `reconnectToRoom`). If a player drops for good, a
substitute can fill in mid-game: `joinRoom` takes over any currently
*disconnected* seat (keeping its hand/tricks) when the game is past `waiting`,
reachable by sharing the room code (shown in-game, top-right) or via invite.
The same gear menu has **Leave game** (deliberate `leave-room`: frees the seat
for a substitute; the room is deleted at once if no seat still holds a
reconnect session) and **End game for everyone** (`end-game`: organizer any
time, anyone once a seat is disconnected; deletes the room, no game summary or
Elo, already-logged rounds stay). To survive a server
restart/redeploy, each room is snapshotted to Firestore (`liveRooms/{code}`,
JSON blob, debounced) by `server/src/persistence.ts`; snapshots are reloaded
on startup and deleted on room teardown, with an `expireAt` TTL backstop.
Room limits (`rooms.ts`): an IP may have `MAX_ROOMS_PER_IP` rooms open
(`Room.creatorIp`); at `MAX_ROOMS`, `create-room` first closes one via
`pickRoomToReap` (no human connected, longest quiet first; else quiet for
`IDLE_ROOM_MS`) and refuses only when nothing qualifies.

**One-time setup:** the TTL backstop needs a Firestore TTL policy on the
`expireAt` field (Admin SDK can't create it):
`gcloud firestore fields ttl update expireAt --collection-group=liveRooms --project=<FIREBASE_PROJECT_ID>`

Finished-game history (`games`, `games/*/rounds`) is kept indefinitely by
design — do not add TTL there.

## Game Rules

`RULES.md` (repo root) is the authoritative, complete rules reference.
**Always read it before editing gameplay-affecting code** — especially
`shared/src/engine.ts`, `combinations.ts`, `scoring.ts`, `deck.ts`, and
`types.ts` card helpers. Verify changes against it rather than from memory.

## Changelog ("What's new")

`shared/src/changelog.ts` (`CHANGELOG`) is the player-facing changelog, shown
by `client/src/components/WhatsNew.tsx` from the front page (signed-in
players) and the waiting room. Entries merged since the player's last finished
game (newest `finishedAt` from `fetch-recent-games`, taken before the page was
opened) are highlighted. **Every PR adds its own entry at the top**: one short
player-facing line; new achievements and themes are counted
(`achievements: n` / `themes: n`) and never named, to keep the surprise; use
`kind: 'internal'` for behind-the-scenes work, and a `YYYY-MM-DD` `mergedAt`
when the merge time isn't known yet. The data is committed, so production
never calls GitHub. History starts at #80.

## TODO Trackers

`CODE_SMELLS_TODO.md` (bugs / code smells grouped by severity) and
`SECURITY_TODO.md` (security findings) track known outstanding issues. These
files list **only live, unresolved issues** — when fixing a bug, check whether
either file references it and, if so, delete that entry in the same change
rather than marking it done. Completed work lives in the commit history, not in
these files.

### Key Files

- `shared/src/types.ts` — All types, GameSettings, card helpers, RANK_NAMES, seat helpers
- `shared/src/engine.ts` — Core game logic: playCards, applyPasses, setMahJongWish, passTurn, toClientState
- `shared/src/combinations.ts` — Combo identification (identifyCombo) and comparison (canBeat, isBomb)
- `shared/src/scoring.ts` — Round scoring, card point values
- `shared/src/deck.ts` — Deck creation, shuffle, sortHand
- `shared/src/stats.ts` — Player / partner / pairing stats derived from game history (pure, tested)
- `shared/src/achievements.ts` — Counting achievements derived from game history (pure, tested); some read the per-round `plays` log / `firstEight`, which only newer round logs carry. The same detector runs live at each round end (`roundAchievements` in `handler.ts`); results ride on `RoundResult.achievements`. Badge art: `scripts/gen-achievement-art.py` → `client/public/achievements/`. Theme achievements (`THEME_ACHIEVEMENTS`: every seat earns one for finishing a game on that theme's table, read from `GameSummary.theme`, which older summaries lack) are once-only (`AchievementDef.once`: the stats page caps them at 1; live, `fetchHistoryAchievements` in `server/src/stats.ts` awards them only for a player's first game on the theme, after the summary is saved) have badges drawn in their own theme's style by `scripts/gen-theme-achievement-art.py` (Papercraft's `crafty` stays in the main script; Gnomes' `gnome-sweet-gnome` comes from `scripts/gen-gnomes-art.py`)
- Card art (special cards + suit symbols, papercraft SVG): `scripts/gen-card-art.py` → `client/public/cards/`, used by `client/src/components/Card.tsx`
- Themes (`GameSettings.theme`, chosen by the room creator: `ThemeGallery`, full size on the create screen and compact in the waiting room): `client/src/theme.ts` (context + `cardArt()`); colours are CSS variables defined per theme in `client/tailwind.config.js` (Kawaii is a light theme, so it inverts the ramps), theme-specific surfaces under `[data-theme=...]` in `index.css`; Kawaii art: `scripts/gen-kawaii-art.py` → `client/public/cards/kawaii/` (same file names as the papercraft set); Halloween art: `scripts/gen-halloween-art.py` → `client/public/cards/halloween/`. Classic Baroque (`baroque`) is a full-face theme: one painted WebP per card in `client/public/cards/baroque/` (`jade_2.webp`, `stars_q.webp`, `mah_jong.webp`…, converted at quality 95 from the artist's 300×420 PNG pack). `Card.tsx` draws the whole image for themes in `FULL_FACE_THEMES` (`theme.ts`, `faceArt()`), filling the usual 2:3 card box. Its back, panel icons and Dog / Dragon animation frames (a shiba and a serpentine Chinese dragon) come from `scripts/gen-baroque-art.py` → the same folder, under the papercraft file names. Magic (`magic`) is a second full-face theme (`client/public/cards/magic/`, converted at quality 95 from the artist's 300×420 PNGs, named `<colour>_<rank>.webp`) with five suits (`MAGIC_SUITS`): each game draws four at random when it starts (`pickThemeSuits` in `deck.ts` → `GameState.themeSuits`, provided to the client via `ThemeSuitsContext`); its back, icons and animation frames come from `scripts/gen-magic-art.py` (watercolour style, thin sepia ink with a displacement-filter wobble; Dog: the card's golden retriever with its two fairies, on the Baroque rig; card back and icons: the Mah Jong card's black lotus; Dragon: the card's five-headed dragon, gold body with one head per realm colour). Kids' Table (`kids-table`, Thanksgiving, seasonal: retired from the picker after the holiday; set it selectable again next November) is a pip-based crayon theme like Halloween: all its art comes from `scripts/gen-kids-table-art.py` → `client/public/cards/kids-table/` (hatch-pattern fills and a displacement-filter wobble; the kids' scribbled words are Gochi Hand outlines, read from `node_modules/@fontsource/gochi-hand`, so the generator needs `npm install` and `pip install fonttools`); its display font is Gochi Hand, while ranks and scores stay in Nunito. Gnomes (`gnomes`, Christmas, seasonal: retire it from the picker after the holidays, and set it selectable again next December) is a third full-face theme in stitched wool felt: `scripts/gen-gnomes-art.py` draws everything in it (faces, back, animation frames, table texture and its achievement badge) as filter-heavy SVG that Chromium renders to WebP, so it needs `npm install`, Pillow and Playwright; suits are spruce (jade), mitten (sword), bell (pagoda) and Dala horse (star); its display font is Sniglet, scores stay in Nunito. Magic is currently the default theme (`DEFAULT_SETTINGS.theme`); Halloween and Kids' Table (seasonal) and Kawaii are retired from the picker. A theme is hidden from the picker (and rejected by the server for new rooms) via `selectable: false` in `THEMES` (`shared/src/types.ts`); rooms already on it keep drawing it, and a saved `lastSettings` theme that's no longer selectable falls back to the default on the create screen
- `shared/src/replay.ts` — Hand review ("review in learning mode"): `handReplayFromLog` turns a finished round's log into a `HandReplay`, `buildReplayFrames` steps it into face-up table moments (pure, tested). The server keeps the last hand on `Room.lastReplay`; the organizer's `start-review` opens `Room.review` (sent once in the state), after which anyone seated moves the shared position with `review-step`, which only broadcasts the step number. UI: `client/src/components/HandReview.tsx`. Its "AI suggestions" toggle (per viewer) has the server run the AI engine once per hand (`review-ai` → `server/src/aiEngine.ts`, which pipes `engineRoundLog(replay)` into `tichu analyze` from the dave-orr/tichu-ai checkout next to this repo, the one deploy.sh builds; `TICHU_AI`, `AI_REVIEW_BOT`, `AI_REVIEW_THREADS` in `server/.env`); the answer (`ReviewAi`: each seat's pass, every on-turn play/pass with a choice, the wish, the Dragon gift, each decided from that seat's own view) rides on `ReviewSession.ai` and is cached as `Room.lastReplayAi`. Learning mode itself (`GameSettings.learningMode`) sends every hand as `ClientGameState.openHands` and skips achievements, round logs, game summary and Elo
- `shared/src/analysis.ts` — "AI analysis of my play" for a finished game: types (`GameAnalysis`, `GradedDecision`) and `summarizeAnalysis` (which disagreements count as big: at least `MIN_DELTA` points of win chance and `SIGNIFICANCE`× their standard error; pure, tested). The server (`server/src/gameAnalysis.ts`, socket `analyze-game` → `game-analysis` events) runs `tichu evaluate --seat S` from the same tichu-ai checkout once per hand (`evaluateHand` in `aiEngine.ts`: niced, one hand at a time, `AI_ANALYSIS_DEALS`), which plays the player's choice and the AI's out on guessed deals and reports the gap in points and win chance (hand view from 0-0, game view from the real score). Results are stored per seat in `games/{gameId}/analysis/{seat}` (bump `ANALYSIS_VERSION` to redo them). Reached from the game-over screen (`ClientGameState.analysisGameId`) and from a game in the history (`GameHistoryModal`, via `AnalyzeGameContext`); UI: `client/src/components/GameAnalysis.tsx`, whose rows open the hand in `HandReview`'s `personal` mode
- `server/src/handler.ts` — All socket event handlers, broadcastState
- `server/src/rooms.ts` — Room CRUD, game state management, seat swapping/shuffling
- `server/src/stats.ts` — Round logs, game summaries, Elo, and history-derived stats queries (Firestore)
- `client/src/pages/Game.tsx` — Main game UI (all phases: grandTichu, passing, playing)
- `client/src/pages/Lobby.tsx` — Room creation, joining, waiting room with setup options
- `client/src/hooks/useSocket.ts` — Socket connection, all emit wrappers, client state
- `client/src/hooks/useAuth.ts` — Firebase auth, Google sign-in
- `client/src/components/` — Card, Hand, PlayArea, ScoreBoard, PassCards, CardsSeen, MahJongWish, DragonGiveaway, RoundResults, GrandTichuPrompt
- Phone layout: a narrow upright viewport (`isCompactViewport` in `client/src/layout.ts`) doesn't get the 1300×900 desktop table scaled down; `FitToViewport` switches to a 400px-wide canvas and publishes `CompactLayoutContext` (`useCompactLayout()`). `Game.tsx` then renders its compact branch (`client/src/components/compact/`: `CompactScoreBar`, `CompactSeat` chips with `data-seat-panel`, `CompactTrick` in the middle, `CompactHand` in two overlapping rows), and the Grand Tichu / passing screens, `PassCards`, `GrandTichuPrompt`, `CardsSeen` and `EventLog` have compact variants. Shared dialogs keep their desktop classes; `index.css` scales `text-2xl`…`text-7xl` down under `[data-layout=compact]`. A phone held sideways (`isLandscapePhoneViewport`: wider than tall, under 500px tall) gets the same compact pieces on a 390px-tall canvas as wide as the screen (`usePhoneLayout()` gives `landscape` and the canvas size): partner in the top bar, opponents at either end of the table, the hand in one row (`CompactHand` `maxRows`) with Pass / Play in a column beside it, your seat strip riding on the hand panel's top edge, and the Grand Tichu / passing screens laid out in rows. `DesktopCanvas` (the hand review) fits the desktop design into either phone canvas

### Key Patterns

- **State flow**: Server holds full GameState → `broadcastState()` calls `toClientState(state, seat)` per player (hides other hands) → client receives via `game-state` socket event
- **New socket event**: Add handler in `handler.ts` → add emit wrapper in `useSocket.ts`
- **New game setting**: Add to `GameSettings` + `DEFAULT_SETTINGS` in `types.ts` → check `gameState.settings.X` in components → add checkbox in Lobby waiting room setup options
- **Teams**: Seats 0&2 (Team 0) vs 1&3 (Team 1). Relative seating from mySeat: +1=right, +2=partner, +3=left. The organizer can mirror the table mid-game (gear menu → `set-mirror-table` → `GameSettings.mirrorTable`): display only, it swaps the screen sides of +1 and +3 so turns visually run the other way. Place anything side-dependent with `getScreenLeftSeat` / `getScreenRightSeat` and show direction with `playsClockwiseOnScreen`; pass targets (`left`/`right`) stay +3/+1

### Toolchain

Node 22.22.2+ (`.nvmrc` pins the major; CI reads the same file) and npm 12+.
The Node floor is npm 12's requirement — it also keeps us off Node 20, which
reached EOL in April 2026.

npm 12 blocks dependency install scripts unless allowlisted in `allowScripts`.
No allowlist is needed today: the five packages that declare install scripts
(`esbuild` ×2, `fsevents`, `protobufjs`, `@firebase/util`) are not load-bearing
here — esbuild resolves its binary through `optionalDependencies`. If a future
dependency genuinely needs its postinstall, `npm approve-scripts <pkg>` writes
the entry and it gets committed like any other config.

### Build & Test

- `npm run build` — Builds shared → server → client in order
- `npm test` — Runs vitest in shared/ (the only package with tests)

## Environment Files

### server/.env
Contains Firebase Admin SDK credentials (`FIREBASE_PRIVATE_KEY`, etc.). **This file is git-ignored and must never be committed.** It is not present in the repository. See `server/.env.example` for the required keys, and obtain the actual values from the Firebase console (Project Settings > Service Accounts).
