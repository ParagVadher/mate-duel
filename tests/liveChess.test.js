import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LiveChessManager } from '../server/liveChessManager.js';

function createRecorder() {
  const events = [];
  return {
    events,
    emitToSocket(socketId, event, payload) {
      events.push({ socketId, event, payload });
    },
    forSocket(socketId, event) {
      return events.filter((e) => e.socketId === socketId && (!event || e.event === event));
    },
  };
}

test('LiveChessManager pairs strangers by matching time control only', () => {
  const rec = createRecorder();
  const mgr = new LiveChessManager({ emitToSocket: rec.emitToSocket.bind(rec), rng: () => 0 });

  try {
    assert.deepEqual(mgr.enqueue('s1', 1200, 'IN', 'blitz'), { status: 'queued', timeControl: 'blitz' });
    assert.deepEqual(mgr.enqueue('s2', 1250, 'US', 'bullet'), { status: 'queued', timeControl: 'bullet' });
    assert.equal(mgr.getActiveRoomCount(), 0);

    const matched = mgr.enqueue('s3', 1300, 'GB', 'blitz');
    assert.equal(matched.status, 'matched');
    assert.equal(mgr.getActiveRoomCount(), 1);
    assert.deepEqual(mgr.getQueueCounts(), { bullet: 1, blitz: 0, rapid: 0 });

    const s1Match = rec.forSocket('s1', 'live_match_found')[0].payload;
    const s3Match = rec.forSocket('s3', 'live_match_found')[0].payload;
    assert.equal(s1Match.color, 'w');
    assert.equal(s3Match.color, 'b');
    assert.equal(s1Match.opponentCountry, 'GB');
    assert.equal(s3Match.opponentCountry, 'IN');
  } finally {
    mgr.clearAll();
  }
});

test('LiveChessManager enforces turn order, plays Scholar mate, updates Elo, and emits valid PGN', () => {
  let clock = 1000;
  const rec = createRecorder();
  const mgr = new LiveChessManager({
    emitToSocket: rec.emitToSocket.bind(rec),
    now: () => clock,
    rng: () => 0,
  });

  try {
    mgr.enqueue('w', 1200, 'IN', 'blitz');
    mgr.enqueue('b', 1200, 'DE', 'blitz');
    const roomId = rec.forSocket('w', 'live_match_found')[0].payload.roomId;

    // Black cannot move first.
    assert.equal(mgr.submitMove('b', { roomId, from: 'e7', to: 'e5' }).reason, 'not_your_turn');

    // Scholar's mate: 1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#
    clock += 1000;
    assert.equal(mgr.submitMove('w', { roomId, from: 'e2', to: 'e4' }).ok, true);
    clock += 1000;
    assert.equal(mgr.submitMove('b', { roomId, from: 'e7', to: 'e5' }).ok, true);
    clock += 1000;
    assert.equal(mgr.submitMove('w', { roomId, from: 'd1', to: 'h5' }).ok, true);
    clock += 1000;
    assert.equal(mgr.submitMove('b', { roomId, from: 'b8', to: 'c6' }).ok, true);
    clock += 1000;
    assert.equal(mgr.submitMove('w', { roomId, from: 'f1', to: 'c4' }).ok, true);
    clock += 1000;
    assert.equal(mgr.submitMove('b', { roomId, from: 'g8', to: 'f6' }).ok, true);
    clock += 1000;
    const mate = mgr.submitMove('w', { roomId, from: 'h5', to: 'f7' });
    assert.equal(mate.ok, true);
    assert.equal(mate.gameOver, true);

    const wOver = rec.forSocket('w', 'live_game_over')[0].payload;
    const bOver = rec.forSocket('b', 'live_game_over')[0].payload;
    assert.equal(wOver.result, 'win');
    assert.equal(wOver.reason, 'checkmate');
    assert.equal(wOver.newRating, 1216);
    assert.equal(bOver.result, 'loss');
    assert.equal(bOver.newRating, 1184);
    assert.match(wOver.pgn, /Qxf7#/);
    assert.match(wOver.pgn, /1-0/);
    assert.equal(mgr.getActiveRoomCount(), 0);
  } finally {
    mgr.clearAll();
  }
});

test('LiveChessManager supports resign, draw offers, and disconnect forfeits', () => {
  const rec = createRecorder();
  const mgr = new LiveChessManager({ emitToSocket: rec.emitToSocket.bind(rec), rng: () => 0 });

  try {
    // Draw agreement
    mgr.enqueue('w1', 1200, 'US', 'rapid');
    mgr.enqueue('b1', 1200, 'CA', 'rapid');
    const r1 = rec.forSocket('w1', 'live_match_found')[0].payload.roomId;
    assert.equal(mgr.offerDraw('w1', r1), true);
    assert.equal(rec.forSocket('b1', 'live_draw_offer').length, 1);
    assert.equal(mgr.respondDraw('b1', r1, true), true);
    assert.equal(rec.forSocket('w1', 'live_game_over')[0].payload.result, 'draw');
    assert.equal(rec.forSocket('w1', 'live_game_over')[0].payload.reason, 'agreement');

    // Resign
    mgr.enqueue('w2', 1200, 'US', 'bullet');
    mgr.enqueue('b2', 1200, 'FR', 'bullet');
    const r2 = rec.forSocket('w2', 'live_match_found')[0].payload.roomId;
    assert.equal(mgr.resign('w2', r2), true);
    assert.equal(rec.forSocket('b2', 'live_game_over')[0].payload.result, 'win');
    assert.equal(rec.forSocket('b2', 'live_game_over')[0].payload.reason, 'resign');

    // Disconnect forfeit
    mgr.enqueue('w3', 1200, 'GB', 'blitz');
    mgr.enqueue('b3', 1200, 'JP', 'blitz');
    assert.equal(mgr.handleDisconnect('b3'), true);
    assert.equal(rec.forSocket('w3', 'live_game_over')[0].payload.result, 'win');
    assert.equal(rec.forSocket('w3', 'live_game_over')[0].payload.reason, 'opponent_disconnected');
    assert.equal(mgr.getActiveRoomCount(), 0);
  } finally {
    mgr.clearAll();
  }
});
