# Code Smells & Improvement TODO

Open correctness bugs and design smells. Security-specific items live in
`SECURITY_TODO.md`. Each item is tagged **[confirmed]** (traced the logic) or
**[suspected]** (needs a repro/test).

---

## Stats / persistence correctness

### S3. `playedWith` array grows unbounded — MED [confirmed]
**`server/src/stats.ts`** Every round `arrayUnion`s all co-player uids with no cap.
Over time this inflates write size, read cost (`fetchInvitableUsers` reads the whole
list), and risks the 1 MiB Firestore document limit.

### S4. `fetchInvitableUsers` "recent users" fill is not recent — LOW
**`server/src/stats.ts`** The comment says the remaining invite slots are filled "by last
activity" but the query has no `orderBy`, so the results are arbitrary, not recent.

## Game rules / server — from the 2026-12-21 bug pass

### R1. Small Tichu can't be called during passing — MED [confirmed]
**`shared/src/engine.ts` `callSmallTichu`, `Game.tsx` `canCallTichu`** Both require
`phase === 'playing'`, but `RULES.md` allows a Tichu call any time before your
first card, which includes the passing phase (calling before you pass is a
common way to tell your partner what to send). Needs a rules decision, then the
engine guard, the button, and the round log's `smallTichu` action ordering.

### R2. Same account in two seats breaks Elo / stats — LOW [suspected]
**`server/src/stats.ts` `updateEloForGameEnd`, `rooms.ts` `seatUids`** Nothing stops
one signed-in account from taking two seats (two tabs). The Elo transaction then
writes the same user doc twice (last write wins), the pairing key becomes
`uid_uid`, and history counts the game twice. Refuse a second seat for a uid
already seated, or skip rating such games.

### R3. Wish enforcement counts bombs — LOW [needs a rules decision]
**`shared/src/engine.ts` `canPlayWishedRankFromHand`** `findPlayableCombos` includes
bombs, so a player whose only way to play the wished rank is a bomb containing
it can't pass and must bomb. That matches the common reading of the official
rules, but `RULES.md` doesn't say either way; document the choice there.

### R4. Small server leaks — LOW [confirmed]
- `rooms.ts` `invitesByTarget` keeps an empty `Set` per invited uid forever.
- The AI API's `bomb` action doesn't clear the bomb-window timer (the socket
  handler does); harmless, since the timer re-checks `bombWindow`.
- `end-game` / `close-room` leave API players' SSE streams open until the bot
  notices the room is gone.

## Client correctness / React

### C6. Misc client smells — LOW
- `Card.tsx` — the `large`/`small` size classes (`w-36 h-[216px]`, `w-16 h-24`) never
  apply: the `.card { @apply w-24 h-36 ... }` rule in `index.css` comes after the
  `@tailwind utilities` layer, so it wins the cascade and every card renders at the
  base 96×144 size. The inner glyph/text scaling for `large`/`small` still applies,
  and sibling layout (`PassCards` slot placeholders, `Hand` overlap `×1.5`,
  `renderMiniCard` wrappers) is sized assuming the modifiers work — fixing the cascade
  would change every card's size, so re-tune those alongside. [confirmed]

## Cross-cutting design smells — MED/LOW
- **Duplicated event-detection logic:** `useGameEvents` (`GameAnnouncement.tsx`) and
  `useEventLog` (`EventLog.tsx`) independently re-derive the same transitions (tichu calls,
  dog, going-out) from prev-vs-current state with near-identical loops —
  two sources of truth that can drift.
- **Duplicated constants:** `RANKS [2..14]` / `SPECIALS` redefined in `CardsSeen.tsx`,
  `MahJongWish.tsx`, and the rank list in `Game.tsx` `comboLabel` — should come from
  `@tichu/shared`.
- **Fragile layout math:** `Card.tsx` hand-computes rotated card-strip geometry
  (`40 + (n-1)*20`, `stripWidth = 56`) that must stay in sync with `.card-back` CSS and the
  `-20/-28/-6px` overlaps scattered across `Card/Hand/SeatPlay`; a CSS size change silently
  breaks it. `PlayerPanel.tsx` also hardcodes `min-h/min-w`.
- **Prop drilling:** the whole `useSocket` return is threaded through `Game`/`Lobby` as
  props (`client/src/pages/Game.tsx`, `Lobby.tsx`); a React context provider would be
  cleaner and avoid passing the large object through component trees.
