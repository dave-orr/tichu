import { Server, Socket } from 'socket.io';
import { toClientState, Seat, Card, NormalRank, GameSettings, RoundResult, InvitablePlayer, PartnerStats, RoomElos, PlayResult, GameSummary, GameHistoryRound, UserStats, TeamStats, Comeback, RoundLog, AchievementEvent, GameOutcome, achievementEvents, isThemeAchievement, forcedDragonRecipient, handReplayFromLog, engineRoundLog, type ReviewAi, type GameAnalysis, type BotInfo } from '@tichu/shared';
import {
  createRoom, joinRoom, reconnectToRoom, getDisconnectedSeats, getRoom, getRoomBySocket, removePlayer,
  leaveRoom, clearSocketUid, setRoomChangedCallback,
  canStartGame, startGame, handleGrandTichu, handleSmallTichu,
  handlePassCards, handleUndoPass, handlePlayCards, handlePassTurn, handleBomb,
  handleDragonGiveaway, handleMahJongWish, handleConcede, handleRespondConcede, handleWithdrawConcede, applyPlayResult,
  startNextRound, resetRoomForNewGame, swapSeats, shuffleWaitingSeats, Room, setSocketUid, getSocketUid,
  getSocketForUid, isUidOnline, isUidAvailable,
  createInvite, removeInvite, getInvite, getInvitesForUser,
  clearInvitesForRoom, closeRoom,
  setTrickCountdownTimer, clearTrickCountdownTimer, handleAwardTrick,
  setBombWindowTimer, clearBombWindowTimer,
  markSeatForAi, unmarkSeatForAi, isApiPlayer,
  setRoomGoneCallback, registerRestoredRoom, waitingRooms,
  MAX_ROOMS, MAX_ROOMS_PER_IP, roomCount, roomsCreatedFrom, pickRoomToReap,
} from './rooms.js';
import { isBotAvailable, availableBot, seatedBot } from './botPresence.js';
import { aiEngineAvailable, analyzeHand } from './aiEngine.js';
import { requestGameAnalysis, replaysFromLogs, seatOfUid } from './gameAnalysis.js';
import { persistRoom, deletePersistedRoom, loadPersistedRooms } from './persistence.js';
import { verifyIdToken, firebaseAdmin } from './firebase.js';
import { recordPlayedWith, buildRoundLog, saveRoundLog, loadGameRounds, saveGameSummary, fetchRecentGames, fetchGameHistory, fetchInvitableUsers, fetchPartnerStats, fetchTeamStats, fetchUserStats, fetchComebackRecord, fetchRoomElos, fetchHeadToHead, fetchHistoryAchievements, updateEloForGameEnd } from './stats.js';
import {
  isValidCard, isValidCardArray, isValidSeat, isValidNormalRank,
  isValidPlayerName, isValidPassCards, sanitizeSettings,
} from './validation.js';

type Handler = (...args: any[]) => unknown; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * Register a socket event handler that can't take the process down.
 *
 * Socket.IO dispatches listeners with no try/catch, and nothing catches
 * unhandled rejections, so a single malformed event (`emit('play-cards')`
 * with no payload → destructuring `undefined` throws; an async handler whose
 * client omitted the ack → `callback is not a function`) would crash the
 * server for every live game. A missing/null payload is normalised to `{}`
 * so destructuring handlers reach their validators; anything that still
 * throws or rejects is logged and dropped.
 */
function guarded(socket: Socket, event: string, fn: Handler): void {
  socket.on(event, (...args: unknown[]) => {
    if (args.length === 0 || args[0] == null) args[0] = {};
    try {
      const result = fn(...args);
      if (result instanceof Promise) {
        result.catch(err => console.error(`[socket] ${event} handler rejected:`, err));
      }
    } catch (err) {
      console.error(`[socket] ${event} handler threw:`, err);
    }
  });
}

// Simple per-socket rate limiter: max `limit` events per `windowMs`.
function createRateLimiter(windowMs: number, limit: number) {
  const counts = new Map<string, { count: number; resetAt: number }>();
  return {
    check(socketId: string): boolean {
      const now = Date.now();
      const entry = counts.get(socketId);
      if (!entry || now >= entry.resetAt) {
        counts.set(socketId, { count: 1, resetAt: now + windowMs });
        return true;
      }
      entry.count++;
      return entry.count <= limit;
    },
    cleanup(socketId: string): void {
      counts.delete(socketId);
    },
  };
}

const rateLimiter = createRateLimiter(1000, 20); // 20 events per second per socket

// Bomb-window guards.
// A bomb window auto-closes after this long so it can never defer trick
// resolution (or linger on others' screens) indefinitely.
const BOMB_WINDOW_MAX_MS = 8000;
// Anti-spam: the first few announces within a rolling window are free (so a
// player can freely change their mind), after which each announce arms an
// escalating cooldown before the next one is allowed.
const BOMB_ANNOUNCE_FREE = 3;
const BOMB_ANNOUNCE_WINDOW_MS = 10000;
const BOMB_ANNOUNCE_BASE_DELAY_MS = 1000;
const BOMB_ANNOUNCE_MAX_DELAY_MS = 15000;

// Returns 0 if the seat may announce a bomb now, otherwise the ms it must wait.
// On success, records the announce and arms an escalating cooldown once the
// seat exceeds its free quota within the rolling window.
function bombAnnounceRetryMs(room: Room, seat: Seat): number {
  const now = Date.now();
  let t = room.bombAnnounceThrottle.get(seat);
  if (!t || now - t.windowStart > BOMB_ANNOUNCE_WINDOW_MS) {
    t = { count: 0, windowStart: now, blockedUntil: 0 };
    room.bombAnnounceThrottle.set(seat, t);
  }
  if (now < t.blockedUntil) return t.blockedUntil - now;
  t.count++;
  if (t.count > BOMB_ANNOUNCE_FREE) {
    const over = t.count - BOMB_ANNOUNCE_FREE; // 1, 2, 3, ...
    const delay = Math.min(
      BOMB_ANNOUNCE_BASE_DELAY_MS * 2 ** (over - 1),
      BOMB_ANNOUNCE_MAX_DELAY_MS,
    );
    t.blockedUntil = now + delay;
  }
  return 0;
}

// Per-IP connection limiter: max concurrent connections from one IP
const MAX_CONNECTIONS_PER_IP = 8;
const connectionsPerIp = new Map<string, number>();

// Only trust the X-Forwarded-For header when explicitly told we're behind a
// trusted reverse proxy (TRUST_PROXY=1 in production). Otherwise a client can
// forge XFF to dodge the per-IP connection limit, so we use the real socket
// address. When trusted, XFF may be a comma-separated chain ("client, proxy1,
// proxy2") — the leftmost entry is the originating client.
const TRUST_PROXY = process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true';

function getIp(socket: Socket): string {
  if (TRUST_PROXY) {
    const xff = socket.handshake.headers['x-forwarded-for'];
    const raw = Array.isArray(xff) ? xff[0] : xff;
    const first = raw?.split(',')[0].trim();
    if (first) return first;
  }
  return socket.handshake.address || 'unknown';
}

/**
 * Register socket handlers and start restoring persisted rooms. Resolves once
 * the restore has finished (or failed): the caller must not accept connections
 * before then, or a player reconnecting right after a restart is told their
 * room is gone and the client drops its saved seat.
 */
export function setupHandlers(io: Server): Promise<void> {
  // Delete a room's persisted snapshot whenever it is torn down.
  setRoomGoneCallback(deletePersistedRoom);
  // Re-broadcast when a room changes on a timer rather than a socket event
  // (a waiting-room seat freed after its grace period).
  setRoomChangedCallback(room => broadcastState(io, room));
  // Waiting rooms offer "Add bot" only while a bot is polling for seats, so
  // tell them when that changes.
  // The same when the bot is replaced by another (a redeploy), since the
  // button names it.
  const botKey = () => `${isBotAvailable()}|${JSON.stringify(availableBot())}`;
  let botWas = botKey();
  setInterval(() => {
    const now = botKey();
    if (now === botWas) return;
    botWas = now;
    for (const room of waitingRooms()) broadcastState(io, room);
  }, 2000).unref();

  // Restore any games that were live when the server last stopped, so players
  // can reconnect after a restart/redeploy. Best-effort, non-blocking.
  const restoreDone = loadPersistedRooms()
    .then(restored => {
      let count = 0;
      for (const room of restored) {
        if (!registerRestoredRoom(room)) continue;
        count++;
        // Timers don't survive a restart: a trick that was mid-countdown when
        // the snapshot was taken would otherwise never be awarded.
        if (room.state.trickCountdown) {
          const timer = setTimeout(() => {
            resolveTrickCountdown(io, room);
          }, room.state.trickCountdown.durationMs ?? 3000);
          setTrickCountdownTimer(room.code, timer);
        }
      }
      if (count > 0) {
        console.log(`Restored ${count} live room(s) from persistence`);
      }
    })
    .catch(err => console.error('Failed to restore persisted rooms:', err));

  io.on('connection', (socket: Socket) => {
    const ip = getIp(socket);
    const currentCount = connectionsPerIp.get(ip) ?? 0;
    if (currentCount >= MAX_CONNECTIONS_PER_IP) {
      socket.emit('error', { message: 'Too many connections' });
      socket.disconnect(true);
      return;
    }
    connectionsPerIp.set(ip, currentCount + 1);

    console.log(`Player connected: ${socket.id}`);

    // Rate limit all incoming events
    socket.use((event, next) => {
      if (rateLimiter.check(socket.id)) {
        next();
      } else {
        next(new Error('Rate limit exceeded'));
      }
    });

    // Authenticate and push pending invites
    function pushPendingInvites(uid: string) {
      for (const inv of getInvitesForUser(uid)) {
        socket.emit('invite-received', {
          inviteId: inv.id,
          roomCode: inv.roomCode,
          fromName: inv.fromName,
        });
      }
    }

    // Verify the handshake token if provided. This must not delay listener
    // registration below: events that arrive while verification is pending
    // (the client emits `authenticate` and `rejoin-room` immediately on
    // connect) would be dropped with no listener, and a socket that dropped
    // meanwhile would never run `disconnect`, leaking its per-IP slot.
    const token = socket.handshake.auth?.token;
    if (typeof token === 'string' && token) {
      verifyIdToken(token)
        .then(decoded => {
          if (!decoded || socket.disconnected) return;
          setSocketUid(socket.id, decoded.uid);
          attachSeatUid(socket.id, decoded.uid);
          console.log(`Authenticated user: ${decoded.uid}`);
          pushPendingInvites(decoded.uid);
        })
        .catch(err => console.error('Handshake token verification failed:', err));
    }

    /**
     * Detach this socket from whatever room it is in (deliberate leave), tell
     * the others, and drop the Socket.IO room membership so a later room that
     * reuses the code can't reach this socket.
     */
    function leaveCurrentRoom(): void {
      const left = leaveRoom(socket.id);
      if (!left) return;
      socket.leave(left.room.code);
      if (!left.destroyed) broadcastState(io, left.room);
    }

    // Handle late/refreshed authentication tokens without reconnecting
    guarded(socket, 'authenticate', async ({ token: newToken }: { token: unknown }, ack?: (data: { ok: boolean }) => void) => {
      const decoded = typeof newToken === 'string' && newToken ? await verifyIdToken(newToken) : null;
      if (decoded) {
        setSocketUid(socket.id, decoded.uid);
        attachSeatUid(socket.id, decoded.uid);
        pushPendingInvites(decoded.uid);
      }
      if (typeof ack === 'function') ack({ ok: !!decoded });
    });

    // The user signed out in this tab: stop attributing this socket (stats,
    // Elo, invites) to the account it was authenticated as.
    guarded(socket, 'sign-out', () => {
      clearSocketUid(socket.id);
      // The seat's recorded uid is what stats/Elo are keyed on at game end;
      // a signed-out player continues as a guest.
      const found = getRoomBySocket(socket.id);
      if (found) found.room.seatUids.delete(found.seat);
    });

    guarded(socket, 'leave-room', () => {
      leaveCurrentRoom();
    });

    guarded(socket, 'create-room', ({ playerName, randomPartners, settings, photoURL, sessionId }: { playerName: string; randomPartners?: boolean; settings?: Partial<GameSettings>; photoURL?: string | null; sessionId?: string }) => {
      if (!isValidPlayerName(playerName)) {
        socket.emit('error', { message: 'Invalid player name' });
        return;
      }
      leaveCurrentRoom();
      if (roomsCreatedFrom(ip) >= MAX_ROOMS_PER_IP) {
        socket.emit('error', { message: `There are already ${MAX_ROOMS_PER_IP} tables open from your network. Close one before starting another.` });
        return;
      }
      if (!makeSpaceForRoom(io)) {
        socket.emit('error', { message: 'The server is full right now. Try again in a few minutes.' });
        return;
      }
      const room = createRoom(socket.id, playerName, !!randomPartners, sanitizeSettings(settings), typeof sessionId === 'string' ? sessionId : undefined, ip);
      room.state.players[0].photoURL = typeof photoURL === 'string' ? photoURL : null;
      socket.join(room.code);
      socket.emit('room-created', { roomCode: room.code, randomPartners: room.randomPartners });
      broadcastState(io, room);
    });

    guarded(socket, 'join-room', ({ roomCode, playerName, photoURL, sessionId }: { roomCode: unknown; playerName: unknown; photoURL?: unknown; sessionId?: unknown }) => {
      if (!isValidPlayerName(playerName)) {
        socket.emit('error', { message: 'Invalid player name' });
        return;
      }
      if (typeof roomCode !== 'string') {
        socket.emit('error', { message: 'Room not found' });
        return;
      }
      leaveCurrentRoom();
      const result = joinRoom(roomCode, socket.id, playerName, typeof sessionId === 'string' ? sessionId : undefined);
      if ('error' in result) {
        socket.emit('error', { message: result.error });
        return;
      }
      const { room, seat } = result;
      room.state.players[seat].photoURL = typeof photoURL === 'string' ? photoURL : null;
      socket.join(room.code);
      io.to(room.code).emit('player-joined', { playerName, seat });
      // Confirm the seat before the state lands, so the client only remembers
      // a room it is actually in.
      socket.emit('room-joined', { roomCode: room.code, randomPartners: room.randomPartners });
      broadcastState(io, room);
      socket.emit('random-partners-updated', { randomPartners: room.randomPartners });
    });

    // Reconnect a returning player (refresh, crash, dropped connection) back to
    // their seat using their persistent client session token.
    guarded(socket, 'rejoin-room', ({ roomCode, sessionId, playerName, photoURL }: { roomCode: unknown; sessionId: unknown; playerName?: unknown; photoURL?: unknown }) => {
      const sess = typeof sessionId === 'string' && sessionId ? sessionId.slice(0, 8) : 'none';
      if (typeof roomCode !== 'string' || !roomCode || typeof sessionId !== 'string' || !sessionId) {
        console.log(`[rejoin] ${socket.id} bad-request room=${roomCode ?? 'none'} session=${sess} -> room-lost`);
        socket.emit('room-lost');
        return;
      }
      const result = reconnectToRoom(roomCode, socket.id, sessionId);
      if (!('error' in result)) {
        const { room, seat } = result;
        console.log(`[rejoin] ${socket.id} reconnected room=${roomCode} seat=${seat} session=${sess} phase=${room.state.phase}`);
        if (typeof photoURL === 'string' || photoURL === null) room.state.players[seat].photoURL = photoURL;
        socket.join(room.code);
        socket.emit('room-rejoined', {
          roomCode: room.code,
          randomPartners: room.randomPartners,
          isOrganizer: room.organizer === socket.id,
        });
        // The round-result event was emitted once when the round ended; a
        // player reloading on the results screen needs it again or they have
        // no "Next round" button and the table stalls for everyone.
        if (room.lastRoundResult && (room.state.phase === 'roundEnd' || room.state.phase === 'gameEnd')) {
          socket.emit('round-result', { result: room.lastRoundResult });
        }
        broadcastState(io, room);
        return;
      }
      // Couldn't reclaim the seat. If the room is still open for new players,
      // fall back to a fresh join; otherwise the session is truly lost.
      const room = getRoom(roomCode);
      const reason = room ? result.error : 'room-not-found';
      if (room && room.state.phase === 'waiting' && isValidPlayerName(playerName)) {
        const joined = joinRoom(roomCode, socket.id, playerName, sessionId);
        if (!('error' in joined)) {
          console.log(`[rejoin] ${socket.id} fresh-join room=${roomCode} seat=${joined.seat} session=${sess} (was: ${reason})`);
          joined.room.state.players[joined.seat].photoURL = typeof photoURL === 'string' ? photoURL : null;
          // The creator whose seat was freed while they were away gets their
          // organizer role back (unless it has since passed to someone else).
          if (joined.room.organizerSession && joined.room.organizerSession === sessionId) {
            joined.room.organizer = socket.id;
          }
          socket.join(joined.room.code);
          io.to(joined.room.code).emit('player-joined', { playerName, seat: joined.seat });
          socket.emit('room-rejoined', {
            roomCode: joined.room.code,
            randomPartners: joined.room.randomPartners,
            isOrganizer: joined.room.organizer === socket.id,
          });
          broadcastState(io, joined.room);
          return;
        }
      }
      console.log(`[rejoin] ${socket.id} failed room=${roomCode} session=${sess} reason=${reason} -> room-lost`);
      socket.emit('room-lost');
    });

    guarded(socket, 'check-room', ({ roomCode }: { roomCode: unknown }) => {
      const room = typeof roomCode === 'string' ? getRoom(roomCode) : undefined;
      if (!room) {
        socket.emit('room-lost');
      }
    });

    guarded(socket, 'start-game', () => {
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room } = found;
      if (room.organizer !== socket.id) {
        socket.emit('error', { message: 'Only the room creator can start the game' });
        return;
      }
      if (!canStartGame(room)) {
        socket.emit('error', { message: 'Cannot start game yet' });
        return;
      }
      startGame(room);
      clearInvitesForRoom(room.code);
      broadcastState(io, room);
    });

    guarded(socket, 'call-grand-tichu', ({ call }: { call: unknown }) => {
      if (typeof call !== 'boolean') return;
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room, seat } = found;
      handleGrandTichu(room, seat, call);
      broadcastState(io, room);
    });

    guarded(socket, 'call-small-tichu', () => {
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room, seat } = found;
      handleSmallTichu(room, seat);
      broadcastState(io, room);
    });

    guarded(socket, 'pass-cards', (data: unknown) => {
      if (!isValidPassCards(data)) {
        socket.emit('error', { message: 'Invalid card data' });
        return;
      }
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room, seat } = found;
      handlePassCards(room, seat, data);
      broadcastState(io, room);
    });

    guarded(socket, 'undo-pass', () => {
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room, seat } = found;
      if (!handleUndoPass(room, seat)) return;
      broadcastState(io, room);
    });

    guarded(socket, 'play-cards', ({ cards, phoenixAs }: { cards: unknown; phoenixAs?: unknown }) => {
      if (!isValidCardArray(cards)) {
        socket.emit('error', { message: 'Invalid card data' });
        return;
      }
      // Optional: which rank the Phoenix stands for in a straight it could
      // extend at either end. Anything else is ignored (default reading).
      const phoenixRank = Number.isInteger(phoenixAs) && (phoenixAs as number) >= 2 && (phoenixAs as number) <= 14
        ? phoenixAs as NormalRank : undefined;
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room, seat } = found;
      const result = handlePlayCards(room, seat, cards, phoenixRank);
      processPlayResult(io, room, seat, result);
    });

    guarded(socket, 'pass-turn', () => {
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room, seat } = found;
      const result = handlePassTurn(room, seat);
      processPlayResult(io, room, seat, result);
    });

    guarded(socket, 'bomb-announce', () => {
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room, seat } = found;
      if (room.state.phase !== 'playing') return;
      if (room.state.bombWindow) return; // already open — nothing to broadcast
      // A seat that is out or holds fewer than four cards has no bomb to play;
      // don't let it stall every trick with a window it can never use. (Card
      // counts are public, so this leaks nothing.)
      const me = room.state.players[seat];
      if (me.isOut || me.hand.length < 4) return;

      const retryMs = bombAnnounceRetryMs(room, seat);
      if (retryMs > 0) {
        socket.emit('error', {
          message: `Slow down — wait ${Math.ceil(retryMs / 1000)}s before announcing another bomb`,
        });
        return;
      }

      room.state = { ...room.state, bombWindow: true };
      broadcastState(io, room);

      // Auto-close the window so a held-open bomb window can't defer trick
      // resolution forever or linger on everyone's screens.
      clearBombWindowTimer(room.code);
      const timer = setTimeout(() => {
        clearBombWindowTimer(room.code);
        if (!room.state.bombWindow || room.state.phase !== 'playing') return;
        room.state = { ...room.state, bombWindow: false };
        // The open window held off auto-skipping; catch up now it's closed.
        autoSkipHelpless(io, room);
        broadcastState(io, room);
      }, BOMB_WINDOW_MAX_MS);
      setBombWindowTimer(room.code, timer);
    });

    guarded(socket, 'bomb-cancel', () => {
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room } = found;
      if (room.state.phase !== 'playing') return;
      if (!room.state.bombWindow) return; // nothing to cancel — skip the broadcast
      clearBombWindowTimer(room.code);
      room.state = { ...room.state, bombWindow: false };
      autoSkipHelpless(io, room);
      broadcastState(io, room);
    });

    guarded(socket, 'bomb', ({ cards }: { cards: unknown }) => {
      if (!isValidCardArray(cards)) {
        socket.emit('error', { message: 'Invalid card data' });
        return;
      }
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room, seat } = found;
      const result = handleBomb(room, seat, cards);
      // Only a bomb the engine accepted cancels the running trick countdown;
      // clearing it for a rejected bomb would leave the trick un-awardable.
      if (result.state !== room.state) clearTrickCountdownTimer(room.code);
      // Either way the bomb window closes (the player has acted on it).
      clearBombWindowTimer(room.code);
      const modifiedResult = { ...result, state: { ...result.state, bombWindow: false } };
      processPlayResult(io, room, seat, modifiedResult);
    });

    guarded(socket, 'give-dragon-trick', ({ to }: { to: unknown }) => {
      if (!isValidSeat(to)) {
        socket.emit('error', { message: 'Invalid seat' });
        return;
      }
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room, seat } = found;
      const result = handleDragonGiveaway(room, seat, to);
      processPlayResult(io, room, seat, result);
    });

    guarded(socket, 'mah-jong-wish', ({ rank }: { rank: unknown }) => {
      if (rank !== null && !isValidNormalRank(rank)) {
        socket.emit('error', { message: 'Invalid rank' });
        return;
      }
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room, seat } = found;
      processMahJongWish(io, room, seat, rank as NormalRank | null);
    });

    guarded(socket, 'concede', () => {
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room, seat } = found;
      const result = handleConcede(room, seat);
      if (result.state !== room.state) clearTrickCountdownTimer(room.code);
      processPlayResult(io, room, seat, result);
    });

    // An opponent accepts or declines a pending concession.
    guarded(socket, 'concede-respond', ({ accept }: { accept: unknown }) => {
      if (typeof accept !== 'boolean') return;
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room, seat } = found;
      const offer = room.state.concedeOffer;
      const result = handleRespondConcede(room, seat, accept);
      if (result.state === room.state) return;
      if (!accept && offer) {
        io.to(room.code).emit('concede-declined', { seat, by: offer.by });
      }
      processPlayResult(io, room, seat, result);
    });

    guarded(socket, 'concede-withdraw', () => {
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room, seat } = found;
      const before = room.state;
      handleWithdrawConcede(room, seat);
      if (room.state === before) return;
      // Play resumes; skip anyone who was left helpless while paused.
      autoSkipHelpless(io, room);
      broadcastState(io, room);
    });

    // Any player on the game-over screen can reopen the table for a new game.
    guarded(socket, 'play-again', () => {
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room } = found;
      if (!resetRoomForNewGame(room)) return;
      broadcastState(io, room);
    });

    guarded(socket, 'next-round', () => {
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room, seat } = found;
      if (room.state.phase === 'roundEnd') {
        if (!room.state.roundEndReady.includes(seat)) {
          room.state.roundEndReady.push(seat);
        }
        if (room.state.roundEndReady.length === 4) {
          startNextRound(room);
        }
        broadcastState(io, room);
      }
    });

    // End-of-hand review: the organizer opens the hand that just ended face
    // up for the whole table. Anyone seated can then move the shared
    // position; only the step number travels, the hand was sent once.
    guarded(socket, 'start-review', () => {
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room } = found;
      if (room.organizer !== socket.id) {
        socket.emit('error', { message: 'Only the room creator can start a review' });
        return;
      }
      if ((room.state.phase !== 'roundEnd' && room.state.phase !== 'gameEnd') || !room.lastReplay) return;
      if (!room.review) room.review = { replay: room.lastReplay, step: 0, by: null, ai: room.lastReplayAi };
      broadcastState(io, room);
    });

    // AI suggestions for the reviewed hand: anyone seated can ask; the engine
    // runs once per hand and the answer goes to the whole table (each player
    // chooses whether to show it).
    guarded(socket, 'review-ai', () => {
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room } = found;
      const review = room.review;
      if (!review || review.replay !== room.lastReplay) return;
      if (room.lastReplayAi && room.lastReplayAi.status !== 'error') return;
      const replay = review.replay;
      const log = engineRoundLog(replay);
      const settle = (ai: ReviewAi) => {
        if (room.lastReplay !== replay) return; // the table moved on to the next hand
        room.lastReplayAi = ai;
        if (room.review?.replay === replay) room.review.ai = ai;
        broadcastState(io, room);
      };
      if (!log) {
        settle({ status: 'error', message: 'This hand is missing a pass, so the AI cannot replay it' });
        return;
      }
      settle({ status: 'working' });
      analyzeHand(log).then(settle, (e: Error) => settle({ status: 'error', message: e.message }));
    });

    // AI analysis of a finished game, for the asking player's own seat: from
    // the game-over screen (the table's game, any seated player, account or
    // not) or from the history (a game the signed-in player took part in).
    // Updates arrive as `game-analysis` events, the full answer once ready.
    guarded(socket, 'analyze-game', ({ gameId }: { gameId: unknown }) => {
      if (typeof gameId !== 'string' || !/^[\w-]{1,64}$/.test(gameId)) return;
      const send = (analysis: GameAnalysis) => socket.emit('game-analysis', analysis);
      const fail = (message: string) => send({ gameId, seat: 0, status: 'error', message, done: 0, total: 0, hands: [] });
      const found = getRoomBySocket(socket.id);
      if (found && found.room.state.phase === 'gameEnd' && found.room.accumulator.gameId === gameId) {
        const { room, seat } = found;
        if (room.state.settings.learningMode) return fail('Learning-mode games are practice, so they are not analysed');
        const last = room.lastReplay;
        const stop = requestGameAnalysis(gameId, seat, async () => replaysFromLogs(await loadGameRounds(null, gameId), last), send);
        socket.once('disconnect', stop);
        return;
      }
      const uid = getSocketUid(socket.id);
      if (!uid) return fail('Sign in to analyse games from your history');
      loadGameRounds(uid, gameId).then(logs => {
        if (!logs) return fail('That game is not in your history');
        const seat = seatOfUid(logs, uid);
        if (seat == null) return fail('That game is not in your history');
        const stop = requestGameAnalysis(gameId, seat, async () => replaysFromLogs(logs, null), send);
        socket.once('disconnect', stop);
      }).catch(err => {
        console.error('Failed to load a game to analyse:', err);
        fail('Could not load that game, try again');
      });
    });

    guarded(socket, 'review-step', ({ step }: { step: unknown }) => {
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room, seat } = found;
      const review = room.review;
      if (!review || typeof step !== 'number' || !Number.isInteger(step)) return;
      // Frames: the deal, after passing, one per action, and the end.
      const last = review.replay.actions.length + 2;
      const next = Math.max(0, Math.min(last, step));
      if (next === review.step) return;
      review.step = next;
      review.by = seat;
      io.to(room.code).emit('review-step', { step: next, by: seat });
      persistRoom(room);
    });

    guarded(socket, 'end-review', () => {
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room } = found;
      if (room.organizer !== socket.id) {
        socket.emit('error', { message: 'Only the room creator can end the review' });
        return;
      }
      if (!room.review) return;
      room.review = null;
      broadcastState(io, room);
    });

    guarded(socket, 'update-settings', ({ settings }: { settings: unknown }) => {
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room } = found;
      if (room.organizer !== socket.id) {
        socket.emit('error', { message: 'Only the room creator can change settings' });
        return;
      }
      if (room.state.phase !== 'waiting') {
        socket.emit('error', { message: 'Cannot change settings after game has started' });
        return;
      }
      room.state.settings = { ...room.state.settings, ...sanitizeSettings(settings) };
      broadcastState(io, room);
    });

    // Mid-game: mirror how the table is drawn for everyone, so turns visually
    // run the other way. Display only: seats, turn order and partnerships
    // are untouched, so it is safe in any phase.
    guarded(socket, 'set-mirror-table', ({ mirrored }: { mirrored: unknown }) => {
      if (typeof mirrored !== 'boolean') {
        socket.emit('error', { message: 'Invalid table direction' });
        return;
      }
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room } = found;
      if (room.organizer !== socket.id) {
        socket.emit('error', { message: 'Only the room creator can change the play direction' });
        return;
      }
      if (!!room.state.settings.mirrorTable === mirrored) return;
      room.state.settings = { ...room.state.settings, mirrorTable: mirrored };
      broadcastState(io, room);
    });

    guarded(socket, 'update-random-partners', ({ randomPartners }: { randomPartners: boolean }) => {
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room } = found;
      if (room.organizer !== socket.id) {
        socket.emit('error', { message: 'Only the room creator can change settings' });
        return;
      }
      if (room.state.phase !== 'waiting') {
        socket.emit('error', { message: 'Cannot change settings after game has started' });
        return;
      }
      room.randomPartners = !!randomPartners;
      io.to(room.code).emit('random-partners-updated', { randomPartners: room.randomPartners });
    });

    guarded(socket, 'swap-seats', ({ seatA, seatB }: { seatA: unknown; seatB: unknown }) => {
      if (!isValidSeat(seatA) || !isValidSeat(seatB)) {
        socket.emit('error', { message: 'Invalid seat' });
        return;
      }
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room } = found;
      if (room.organizer !== socket.id) {
        socket.emit('error', { message: 'Only the room creator can rearrange seats' });
        return;
      }
      if (swapSeats(room, seatA, seatB)) {
        broadcastState(io, room);
      }
    });

    guarded(socket, 'shuffle-seats', () => {
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room } = found;
      if (room.organizer !== socket.id) {
        socket.emit('error', { message: 'Only the room creator can rearrange seats' });
        return;
      }
      if (shuffleWaitingSeats(room)) {
        broadcastState(io, room);
      }
    });

    guarded(socket, 'close-room', () => {
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room } = found;
      if (room.organizer !== socket.id) {
        socket.emit('error', { message: 'Only the room creator can cancel the room' });
        return;
      }
      // Tell everyone (including the organizer) to return to the start screen,
      // then tear the room down completely.
      io.to(room.code).emit('room-closed');
      io.in(room.code).socketsLeave(room.code);
      closeRoom(room.code);
    });

    // Abandon an in-progress game: everyone returns to the lobby and the room
    // (with its snapshot) is deleted. Rounds already logged stay in history;
    // the unfinished game gets no summary or Elo. The organizer may do this
    // any time; anyone else only once a player has dropped, so a table stuck
    // waiting on someone who left isn't held hostage by an absent organizer.
    guarded(socket, 'end-game', () => {
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room, seat } = found;
      if (room.state.phase === 'waiting') return;
      if (room.organizer !== socket.id && getDisconnectedSeats(room).length === 0) {
        socket.emit('error', { message: 'Only the room creator can end the game while everyone is connected' });
        return;
      }
      const by = room.state.players[seat].name;
      console.log(`[end-game] room=${room.code} ended by seat=${seat} phase=${room.state.phase}`);
      io.to(room.code).emit('room-closed', { reason: `${by} ended the game.` });
      io.in(room.code).socketsLeave(room.code);
      sseNotifyCallback?.(room.code, -1 as Seat, 'room-closed', { reason: `${by} ended the game.` });
      closeRoom(room.code);
    });

    // ===== AI Seat Management =====

    guarded(socket, 'mark-seat-ai', ({ seat }: { seat: unknown }) => {
      if (!isValidSeat(seat)) {
        socket.emit('error', { message: 'Invalid seat' });
        return;
      }
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room } = found;
      if (room.organizer !== socket.id) {
        socket.emit('error', { message: 'Only the room creator can manage AI seats' });
        return;
      }
      if (!isBotAvailable()) {
        socket.emit('error', { message: "Bots aren't available right now" });
        return;
      }
      const result = markSeatForAi(room, seat);
      if (result.error) {
        socket.emit('error', { message: result.error });
        return;
      }
      broadcastState(io, room);
    });

    guarded(socket, 'unmark-seat-ai', ({ seat }: { seat: unknown }) => {
      if (!isValidSeat(seat)) {
        socket.emit('error', { message: 'Invalid seat' });
        return;
      }
      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room } = found;
      if (room.organizer !== socket.id) {
        socket.emit('error', { message: 'Only the room creator can manage AI seats' });
        return;
      }
      unmarkSeatForAi(room, seat);
      broadcastState(io, room);
    });

    // ===== Invite System =====

    guarded(socket, 'fetch-players', async (callback: (data: { players: InvitablePlayer[]; needsAuth?: boolean }) => void) => {
      const uid = getSocketUid(socket.id);
      if (!uid) {
        callback({ players: [], needsAuth: true });
        return;
      }

      let allUsers: Awaited<ReturnType<typeof fetchInvitableUsers>>['allUsers'];
      let playedWithUids: Awaited<ReturnType<typeof fetchInvitableUsers>>['playedWithUids'];
      try {
        ({ allUsers, playedWithUids } = await fetchInvitableUsers(uid));
      } catch (err) {
        console.error('Failed to fetch invitable users:', err);
        callback({ players: [] });
        return;
      }

      const players: InvitablePlayer[] = allUsers.map(u => ({
        uid: u.uid,
        displayName: u.displayName,
        photoURL: u.photoURL,
        playedWith: playedWithUids.has(u.uid),
        isOnline: isUidOnline(u.uid),
        isAvailable: isUidAvailable(u.uid),
      }));

      // Sort: available+played-with first, then available, then online, then offline
      players.sort((a, b) => {
        const scoreA = (a.isAvailable ? 4 : a.isOnline ? 2 : 0) + (a.playedWith ? 1 : 0);
        const scoreB = (b.isAvailable ? 4 : b.isOnline ? 2 : 0) + (b.playedWith ? 1 : 0);
        if (scoreB !== scoreA) return scoreB - scoreA;
        return a.displayName.localeCompare(b.displayName);
      });

      callback({ players });
    });

    guarded(socket, 'fetch-partner-stats', async (callback: (data: { partners: PartnerStats[]; needsAuth?: boolean }) => void) => {
      const uid = getSocketUid(socket.id);
      if (!uid) {
        callback({ partners: [], needsAuth: true });
        return;
      }
      try {
        const partners = await fetchPartnerStats(uid);
        callback({ partners });
      } catch (err) {
        console.error('Failed to fetch partner stats:', err);
        callback({ partners: [] });
      }
    });

    guarded(socket, 'fetch-user-stats', async (callback: (data: { stats: UserStats | null; needsAuth?: boolean }) => void) => {
      const uid = getSocketUid(socket.id);
      if (!uid) {
        callback({ stats: null, needsAuth: true });
        return;
      }
      try {
        callback({ stats: await fetchUserStats(uid) });
      } catch (err) {
        console.error('Failed to fetch user stats:', err);
        callback({ stats: null });
      }
    });

    guarded(socket, 'fetch-team-stats', async ({ partnerUid }: { partnerUid: unknown }, callback: (data: { team: TeamStats | null; needsAuth?: boolean }) => void) => {
      const uid = getSocketUid(socket.id);
      if (!uid) {
        callback({ team: null, needsAuth: true });
        return;
      }
      if (typeof partnerUid !== 'string' || !partnerUid || partnerUid === uid) {
        callback({ team: null });
        return;
      }
      try {
        callback({ team: await fetchTeamStats(uid, partnerUid) });
      } catch (err) {
        console.error('Failed to fetch team stats:', err);
        callback({ team: null });
      }
    });

    guarded(socket, 'fetch-recent-games', async (callback: (data: { games: GameSummary[]; needsAuth?: boolean }) => void) => {
      const uid = getSocketUid(socket.id);
      if (!uid) {
        callback({ games: [], needsAuth: true });
        return;
      }
      try {
        callback({ games: await fetchRecentGames(uid) });
      } catch (err) {
        console.error('Failed to fetch recent games:', err);
        callback({ games: [] });
      }
    });

    guarded(socket, 'fetch-comeback-record', async (callback: (data: { record: Comeback | null; needsAuth?: boolean }) => void) => {
      const uid = getSocketUid(socket.id);
      if (!uid) {
        callback({ record: null, needsAuth: true });
        return;
      }
      try {
        callback({ record: await fetchComebackRecord(uid) });
      } catch (err) {
        console.error('Failed to fetch comeback record:', err);
        callback({ record: null });
      }
    });

    guarded(socket, 'fetch-game-history', async ({ gameId }: { gameId: string }, callback: (data: { rounds: GameHistoryRound[]; needsAuth?: boolean }) => void) => {
      const uid = getSocketUid(socket.id);
      if (!uid) {
        callback({ rounds: [], needsAuth: true });
        return;
      }
      try {
        const rounds = await fetchGameHistory(uid, gameId);
        callback({ rounds: rounds ?? [] });
      } catch (err) {
        console.error('Failed to fetch game history:', err);
        callback({ rounds: [] });
      }
    });

    guarded(socket, 'fetch-room-elos', async (callback: (data: RoomElos) => void) => {
      const empty: RoomElos = { seatElos: [null, null, null, null], teamElos: [null, null] };
      const found = getRoomBySocket(socket.id);
      if (!found) {
        callback(empty);
        return;
      }
      try {
        callback(await fetchRoomElos(found.room));
      } catch (err) {
        console.error('Failed to fetch room elos:', err);
        callback(empty);
      }
    });

    guarded(socket, 'send-invite', ({ targetUid }: { targetUid: unknown }) => {
      const fromUid = getSocketUid(socket.id);
      if (!fromUid || typeof targetUid !== 'string' || !targetUid) return;

      const found = getRoomBySocket(socket.id);
      if (!found) return;
      const { room, seat } = found;

      const fromName = room.state.players[seat].name;
      const invite = createInvite(room.code, fromUid, fromName, targetUid);
      if (!invite) return;

      const targetSocketId = getSocketForUid(targetUid);
      if (targetSocketId) {
        io.to(targetSocketId).emit('invite-received', {
          inviteId: invite.id,
          roomCode: invite.roomCode,
          fromName: invite.fromName,
        });
      }
    });

    guarded(socket, 'respond-invite', ({ inviteId, accept, playerName, photoURL, sessionId }: { inviteId: string; accept: boolean; playerName?: string; photoURL?: string | null; sessionId?: string }) => {
      const invite = getInvite(inviteId);
      if (!invite) {
        socket.emit('error', { message: 'Invite expired or not found' });
        return;
      }

      const uid = getSocketUid(socket.id);
      if (uid !== invite.targetUid) return;

      removeInvite(inviteId);

      if (!accept || !playerName) return;

      if (!isValidPlayerName(playerName)) {
        socket.emit('error', { message: 'Invalid player name' });
        return;
      }

      leaveCurrentRoom();
      const result = joinRoom(invite.roomCode, socket.id, playerName, typeof sessionId === 'string' ? sessionId : undefined);
      if ('error' in result) {
        socket.emit('error', { message: result.error });
        return;
      }

      const { room, seat } = result;
      room.state.players[seat].photoURL = typeof photoURL === 'string' ? photoURL : null;
      socket.join(room.code);
      io.to(room.code).emit('player-joined', { playerName, seat });
      broadcastState(io, room);

      socket.emit('room-joined-via-invite', {
        roomCode: room.code,
        randomPartners: room.randomPartners,
      });
    });

    // ===== User Profile (via Admin SDK) =====

    guarded(socket, 'load-profile', async (callback: (data: ({ profile: unknown } | { error: string }) & { needsAuth?: boolean }) => void) => {
      const uid = getSocketUid(socket.id);
      if (!uid) {
        callback({ error: 'Not authenticated', needsAuth: true });
        return;
      }
      if (!firebaseAdmin) {
        callback({ error: 'Not authenticated' });
        return;
      }
      try {
        const db = firebaseAdmin.firestore();
        const docRef = db.collection('users').doc(uid);
        const docSnap = await docRef.get();

        // Get display info from Firebase Auth
        let authUser: { displayName?: string; email?: string; photoURL?: string } = {};
        try {
          const userRecord = await firebaseAdmin.auth().getUser(uid);
          authUser = {
            displayName: userRecord.displayName,
            email: userRecord.email,
            photoURL: userRecord.photoURL,
          };
        } catch { /* ignore */ }

        if (docSnap.exists) {
          const data = docSnap.data()!;
          // Update display info on each login
          // Firestore rejects `undefined` values, so fall through to null.
          await docRef.set({
            displayName: authUser.displayName || data.displayName || null,
            email: authUser.email || data.email || null,
            photoURL: authUser.photoURL ?? data.photoURL ?? null,
          }, { merge: true });

          callback({
            profile: {
              uid,
              displayName: data.displayName || authUser.displayName || 'Player',
              email: data.email || authUser.email || '',
              photoURL: authUser.photoURL ?? data.photoURL ?? null,
              stats: await fetchUserStats(uid),
              preferences: {
                preferredName: data.preferences?.preferredName || (authUser.displayName?.split(' ')[0]) || 'Player',
                lastSettings: data.preferences?.lastSettings,
                lastRandomPartners: data.preferences?.lastRandomPartners,
              },
            },
          });
        } else {
          // New user — create profile
          const displayName = authUser.displayName || 'Player';
          const newProfile = {
            displayName,
            email: authUser.email || '',
            photoURL: authUser.photoURL ?? null,
            stats: {},
            preferences: {
              preferredName: displayName.split(' ')[0] || 'Player',
            },
            createdAt: new Date().toISOString(),
          };
          await docRef.set(newProfile);
          callback({
            profile: { uid, ...newProfile, stats: await fetchUserStats(uid) },
          });
        }
      } catch (err) {
        console.error('Failed to load profile:', err);
        callback({ error: 'Failed to load profile' });
      }
    });

    guarded(socket, 'save-settings', async ({ settings, randomPartners }: { settings: unknown; randomPartners?: unknown }) => {
      const uid = getSocketUid(socket.id);
      if (!uid || !firebaseAdmin) return;
      try {
        const db = firebaseAdmin.firestore();
        const docRef = db.collection('users').doc(uid);
        const prefs: Record<string, unknown> = { lastSettings: sanitizeSettings(settings) };
        if (typeof randomPartners === 'boolean') {
          prefs.lastRandomPartners = randomPartners;
        }
        await docRef.set({ preferences: prefs }, { merge: true });
      } catch (err) {
        console.error('Failed to save settings:', err);
      }
    });

    guarded(socket, 'disconnect', () => {
      console.log(`Player disconnected: ${socket.id}`);
      const found = getRoomBySocket(socket.id);
      removePlayer(socket.id);
      // Let remaining players see the disconnected indicator right away.
      if (found) {
        const room = getRoom(found.room.code);
        if (room) broadcastState(io, room);
      }
      rateLimiter.cleanup(socket.id);
      const count = connectionsPerIp.get(ip) ?? 1;
      if (count <= 1) {
        connectionsPerIp.delete(ip);
      } else {
        connectionsPerIp.set(ip, count - 1);
      }
    });
  });

  return restoreDone;
}

// SSE push callback, set by api.ts
let sseBroadcastCallback: ((room: Room) => void) | null = null;
export function setSseBroadcastCallback(cb: (room: Room) => void): void {
  sseBroadcastCallback = cb;
}

// Notify callback for per-seat events (need-mah-jong-wish, need-dragon-choice), set by api.ts
let sseNotifyCallback: ((roomCode: string, seat: Seat, event: string, data?: unknown) => void) | null = null;
export function setSseNotifyCallback(cb: (roomCode: string, seat: Seat, event: string, data?: unknown) => void): void {
  sseNotifyCallback = cb;
}

export function broadcastState(io: Server, room: Room): void {
  const aiOpenSeats = Array.from(room.aiOpenSeats);
  const botAvailable = isBotAvailable();
  // Which bot would answer "Add bot", and which bot sits in each AI seat.
  const bot = availableBot();
  const seatBots: Record<number, BotInfo> = {};
  for (const p of room.state.players) {
    const info = p.isAi ? seatedBot(p.id) : null;
    if (info) seatBots[p.seat] = info;
  }
  const disconnectedSeats = getDisconnectedSeats(room);
  // The organizer can change without a socket event (the creator's waiting-
  // room seat expired and the role passed on), so every broadcast says who
  // holds it instead of relying on the one-time room-created/rejoined reply.
  const organizerSeat = room.playerSockets.get(room.organizer) ?? null;
  for (const [socketId, seat] of room.playerSockets) {
    if (isApiPlayer(socketId)) continue;
    // Self-heal the persistent seat->uid map from live, authenticated sockets so
    // a player who later disconnects is still attributed at game end. Set-only:
    // a not-yet-authenticated socket must not wipe a previously-known uid.
    const uid = getSocketUid(socketId);
    if (uid) room.seatUids.set(seat, uid);
    const analysisGameId = room.state.phase === 'gameEnd' && !room.state.settings.learningMode ? room.accumulator.gameId : undefined;
    const clientState = { ...toClientState(room.state, seat), review: room.review, reviewAvailable: !!room.lastReplay, reviewAiAvailable: aiEngineAvailable(), analysisGameId };
    io.to(socketId).emit('game-state', { state: clientState, aiOpenSeats, disconnectedSeats, organizerSeat, botAvailable, bot, seatBots });
  }
  sseBroadcastCallback?.(room);
  room.lastActivityAt = Date.now();
  // Snapshot the room (debounced) so it survives a server restart.
  persistRoom(room);
}

/**
 * At the room cap, close idle rooms (empty ones first, see `pickRoomToReap`)
 * until one more fits. False if every room is in use.
 */
function makeSpaceForRoom(io: Server): boolean {
  while (roomCount() >= MAX_ROOMS) {
    const room = pickRoomToReap();
    if (!room) return false;
    const reason = 'This table was closed after a long time without play, to make room for new games.';
    console.log(`[reap] closing idle room=${room.code} phase=${room.state.phase} idle=${Math.round((Date.now() - room.lastActivityAt) / 60000)}m`);
    io.to(room.code).emit('room-closed', { reason });
    io.in(room.code).socketsLeave(room.code);
    sseNotifyCallback?.(room.code, -1 as Seat, 'room-closed', { reason });
    closeRoom(room.code);
  }
  return true;
}

/** Notify a specific seat about an event (handles both socket and API players) */
function notifySeat(io: Server, room: Room, seat: Seat, event: string, data?: unknown): void {
  const socketId = room.seatPlayers.get(seat);
  if (!socketId) return;
  if (isApiPlayer(socketId)) {
    sseNotifyCallback?.(room.code, seat, event, data);
  } else {
    io.to(socketId).emit(event, data);
  }
}

/**
 * Shared post-action logic for play-cards, pass-turn, bomb, give-dragon-trick, concede.
 * Handles: applyPlayResult, notifications, trick countdown, round result, auto-skip, broadcast.
 */
export function processPlayResult(io: Server, room: Room, seat: Seat, result: PlayResult): void {
  applyPlayResult(room, result);

  if (result.needMahJongWish) {
    notifySeat(io, room, seat, 'need-mah-jong-wish');
  }
  if (result.needDragonChoice && result.state.dragonGiveawayBy != null) {
    if (autoGiveForcedDragon(io, room)) return;
    notifySeat(io, room, result.state.dragonGiveawayBy, 'need-dragon-choice');
  }
  if (result.trickCountdownStarted) {
    const timer = setTimeout(() => {
      resolveTrickCountdown(io, room);
    }, result.state.trickCountdown?.durationMs ?? 3000);
    setTrickCountdownTimer(room.code, timer);
    broadcastState(io, room);
    return;
  }
  if (result.roundResult) handleRoundResult(io, room, result.roundResult);
  if (!result.roundResult) autoSkipHelpless(io, room);
  broadcastState(io, room);
}

/**
 * The Mah Jong player names (or declines) their wish. The turn was held on
 * them while they chose, so auto-skipping was paused; once it moves on, skip
 * whoever can't follow (e.g. a 2-card hand facing a Mah Jong straight).
 */
export function processMahJongWish(io: Server, room: Room, seat: Seat, rank: NormalRank | null): void {
  handleMahJongWish(room, seat, rank);
  autoSkipHelpless(io, room);
  broadcastState(io, room);
}

/**
 * When a Dragon trick is awaiting its giveaway but an opponent went out first,
 * the recipient is forced (see forcedDragonRecipient): give it straight away
 * instead of asking, through the same path as a player's choice so it is
 * logged and can end the round. Returns true when it did (and broadcast).
 */
function autoGiveForcedDragon(io: Server, room: Room): boolean {
  const giver = room.state.dragonGiveawayBy;
  const to = forcedDragonRecipient(room.state);
  if (giver == null || to == null) return false;
  const result = handleDragonGiveaway(room, giver, to);
  if (result.state === room.state) return false;
  processPlayResult(io, room, giver, result);
  return true;
}

/**
 * Auto-skip players who can't possibly beat the current play based on card count alone.
 * Only skips when: hand size < combo length (can't match) AND hand size < 4 (no bomb possible).
 * Uses only public information (card count) to avoid leaking private hand info.
 */
function autoSkipHelpless(io: Server, room: Room): void {
  let iterations = 0;
  while (iterations < 4) {
    const state = room.state;
    if (state.phase !== 'playing') break;
    if (state.currentTrick === null) break; // leading — can't auto-skip
    if (state.dragonGiveaway || state.bombWindow || state.trickCountdown || state.concedeOffer) break;
    // The turn is held on the Mah Jong player until they wish; it isn't a turn to skip.
    if (state.mahJongWishPending) break;

    const seat = state.turnIndex;
    const player = state.players[seat];
    if (player.isOut) break;

    const handSize = player.hand.length;
    if (handSize >= 4) break; // could have a bomb
    // For consecutive pairs, the combo length is total cards (e.g. 6 for 3 consecutive pairs)
    if (handSize >= state.currentTrick.length) break; // enough cards to potentially play

    // Auto-pass this player
    const result = handlePassTurn(room, seat, true);
    // A pass the engine refused changed nothing: don't announce a skip.
    if (result.state === state) break;
    applyPlayResult(room, result);

    // Notify all players about the auto-skip
    io.to(room.code).emit('turn-auto-skipped', { seat });

    if (result.trickCountdownStarted) {
      // Start countdown — stop auto-skipping
      const timer = setTimeout(() => {
        resolveTrickCountdown(io, room);
      }, result.state.trickCountdown?.durationMs ?? 3000);
      setTrickCountdownTimer(room.code, timer);
      break;
    }

    if (result.roundResult) handleRoundResult(io, room, result.roundResult);

    iterations++;
  }
}

/**
 * Resolve a trick countdown: award the trick to the winner after the 2-second delay.
 */
function resolveTrickCountdown(io: Server, room: Room): void {
  if (!room.state.trickCountdown) return;

  // If someone is considering a bomb, wait for them
  if (room.state.bombWindow) {
    const timer = setTimeout(() => {
      resolveTrickCountdown(io, room);
    }, 500);
    setTrickCountdownTimer(room.code, timer);
    return;
  }

  const result = handleAwardTrick(room);
  applyPlayResult(room, result);

  if (result.needDragonChoice && result.state.dragonGiveawayBy != null) {
    if (autoGiveForcedDragon(io, room)) return;
    notifySeat(io, room, result.state.dragonGiveawayBy, 'need-dragon-choice');
  }

  autoSkipHelpless(io, room);
  broadcastState(io, room);
}

/**
 * A round just ended: work out what the table earned, announce the result
 * (achievements ride along, so a reconnect replaying `lastRoundResult` sees
 * them too), then do the bookkeeping.
 */
function handleRoundResult(io: Server, room: Room, engineResult: RoundResult): void {
  const state = room.state;
  const roundEnded = state.phase === 'roundEnd' || state.phase === 'gameEnd';
  const log = roundEnded ? buildRoundLog(room, engineResult) : null;
  // Learning-mode games are practice (every hand is face up): no
  // achievements, round logs, game summary or Elo.
  const practice = !!state.settings.learningMode;
  const roundResult: RoundResult = log && !practice ? { ...engineResult, achievements: roundAchievements(room, log) } : engineResult;

  room.lastRoundResult = roundResult;
  // Keep the hand so the table can review it face up.
  room.lastReplay = log ? handReplayFromLog(log) : null;
  room.review = null;
  room.lastReplayAi = null;
  io.to(room.code).emit('round-result', { result: roundResult });
  sseNotifyCallback?.(room.code, -1 as Seat, 'round-result', { result: roundResult });
  if (!log || practice) return;

  // Save round log (fire-and-forget)
  saveRoundLog(log).catch(err =>
    console.error('Failed to save round log:', err)
  );

  // Stats are derived from the round logs + game summaries at read time; the
  // only per-user bookkeeping here is the invite list's "played with".
  recordPlayedWith(room).catch(err =>
    console.error('Failed to record played-with:', err)
  );

  // If game is over, write the summary and update Elo ratings
  const isGameEnd = state.phase === 'gameEnd';
  if (isGameEnd) {
    // Top-level game summary so players can browse their recent games; once
    // it's written, compute and broadcast the pairings' head-to-head record
    // (sequenced so the just-finished game is included in the count).
    const saved = saveGameSummary(room)
      .catch(err => console.error('Failed to save game summary:', err));
    saved
      .then(() => fetchHeadToHead(room))
      .then(h2h => {
        if (h2h && h2h.games > 0) {
          io.to(room.code).emit('head-to-head', h2h);
        }
      })
      .catch(err => console.error('Failed to fetch head-to-head record:', err));
    // Win streaks span games and theme badges are once per player, so both
    // are only known once the summary is saved; they join the game-over
    // screen's achievements when they arrive.
    saved
      .then(() => fetchHistoryAchievements(room))
      .then(events => {
        if (events.length === 0) return;
        if (room.lastRoundResult) {
          room.lastRoundResult = {
            ...room.lastRoundResult,
            achievements: [...(room.lastRoundResult.achievements ?? []), ...events],
          };
        }
        io.to(room.code).emit('streak-achievements', { events });
      })
      .catch(err => console.error('Failed to compute history achievements:', err));

    // Elo: recompute ratings, then broadcast the changes to the room so the
    // game-over screen can show new ratings and deltas.
    updateEloForGameEnd(room)
      .then(update => {
        if (update) {
          io.to(room.code).emit('elo-update', update);
          sseNotifyCallback?.(room.code, -1 as Seat, 'elo-update', update);
        }
      })
      .catch(err => console.error('Failed to update Elo ratings:', err));
  }
}

/**
 * A socket that finished signing in after it took its seat (the handshake
 * token is verified asynchronously while the client joins straight away, or
 * a token arrives later via `authenticate`): attribute the seat to the account
 * now. Without this the seat plays as a guest, so the game is missing from the
 * player's history and their partner's per-partner stats.
 */
function attachSeatUid(socketId: string, uid: string): void {
  const found = getRoomBySocket(socketId);
  if (!found || found.room.seatUids.get(found.seat) === uid) return;
  found.room.seatUids.set(found.seat, uid);
  persistRoom(found.room);
}

/**
 * Achievements earned in the round that just ended or, if it ended the game,
 * across the whole game (game-level ones included). Earlier rounds are kept,
 * slimmed, for the achievements that span rounds (Hat Trick, comebacks,
 * leads); what each round earned is kept separately, since the slimmed logs
 * no longer carry the plays and hands it was computed from.
 */
function roundAchievements(room: Room, log: RoundLog): AchievementEvent[] {
  const rounds = [...room.gameRoundLogs.filter(r => r.roundNumber !== log.roundNumber), log];
  const scores: [number, number] = [room.state.teams[0].score, room.state.teams[1].score];
  const outcome: GameOutcome | undefined = room.state.phase === 'gameEnd'
    ? {
      finalScores: scores,
      winningTeam: scores[0] === scores[1] ? null : scores[0] > scores[1] ? 0 : 1,
      theme: room.state.settings.theme ?? 'papercraft',
    }
    : undefined;
  const all = achievementEvents(rounds, outcome);
  const thisRound = all.filter(e => e.roundNumber === log.roundNumber);
  room.gameAchievements = [...room.gameAchievements.filter(e => e.roundNumber !== log.roundNumber), ...thisRound];
  // Hands and plays only matter within their own round; drop them so the
  // room snapshot stays small. Bombs stay: Rain of Bombs counts them across
  // the whole game.
  room.gameRoundLogs = [...rounds.slice(0, -1), {
    ...log,
    players: log.players.map(p => ({ ...p, initialHand: [], firstEight: undefined })),
    plays: undefined,
    actions: undefined,
  }];
  // A round's results show that round's achievements; the game-over screen
  // shows everything earned across the game.
  // Theme badges are once per player, which needs each player's history:
  // fetchHistoryAchievements sends them after the summary is saved.
  return outcome ? [...room.gameAchievements, ...all.filter(e => e.roundNumber === null && !isThemeAchievement(e.id))] : thisRound;
}
