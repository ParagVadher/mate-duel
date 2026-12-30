import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { Chess } from 'chess.js';
import { sanitizeRating } from './elo.js';
import { importGamePgnFromUrl } from './gameImport.js';
import { DURATION_BY_MATE_IN, GameManager } from './gameManager.js';
import { LiveChessManager } from './liveChessManager.js';
import { MatchmakingQueue, sanitizeCountryCode } from './matchmaking.js';
import { getPuzzleBreakdown, getPuzzleCount, getRandomPuzzle } from './puzzles.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, '..', 'dist');
const portfolioDir = path.resolve(__dirname, '..', 'portfolio');
const PORTFOLIO_HOSTS = new Set(
  (process.env.PORTFOLIO_HOSTS || 'portfolio.parag.uk,www.portfolio.parag.uk')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean),
);

const PORT = Number(process.env.PORT) || 3001;
const MAX_CONNECTIONS_PER_IP = Number(process.env.MAX_CONNECTIONS_PER_IP) || 25;
const SQUARE_RE = /^[a-h][1-8]$/;
const VALID_PROMOTIONS = new Set(['q', 'r', 'b', 'n']);

function getClientIp(socket) {
  const cfIp = socket.handshake.headers?.['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim();
  const forwarded = socket.handshake.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return socket.handshake.address || 'unknown';
}

function createRateLimiter(maxEvents, windowMs) {
  let count = 0;
  let resetAt = Date.now() + windowMs;
  return () => {
    const now = Date.now();
    if (now >= resetAt) {
      count = 0;
      resetAt = now + windowMs;
    }
    count += 1;
    return count <= maxEvents;
  };
}

function sanitizeMovePayload(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const { roomId, puzzleIndex, from, to, promotion } = raw;
  if (typeof roomId !== 'string' || roomId.length === 0 || roomId.length > 64) {
    return null;
  }
  if (typeof from !== 'string' || !SQUARE_RE.test(from)) return null;
  if (typeof to !== 'string' || !SQUARE_RE.test(to)) return null;
  if (from === to) return null;
  if (
    puzzleIndex !== undefined &&
    (!Number.isInteger(puzzleIndex) || puzzleIndex < 0 || puzzleIndex > 10)
  ) {
    return null;
  }
  if (promotion !== undefined && promotion !== null) {
    if (typeof promotion !== 'string' || !VALID_PROMOTIONS.has(promotion)) {
      return null;
    }
  }
  return {
    roomId,
    puzzleIndex,
    from,
    to,
    ...(promotion ? { promotion } : {}),
  };
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Basic security headers for all HTTP responses.
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
      "worker-src 'self' blob:",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data:",
      "connect-src 'self' ws: wss:",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
  );
  next();
});

const server = http.createServer(app);

const allowedOrigins = process.env.CLIENT_ORIGIN
  ? process.env.CLIENT_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean)
  : ['https://chess.parag.uk', 'http://localhost:5173', 'http://127.0.0.1:5173'];

const io = new Server(server, {
  maxHttpBufferSize: 16 * 1024,
  cors: {
    origin: allowedOrigins,
    methods: ['GET', 'POST'],
  },
});

const gameManager = new GameManager({
  emitToSocket: (socketId, event, payload) => {
    io.to(socketId).emit(event, payload);
  },
});

const matchmaking = new MatchmakingQueue({
  onHumanMatch: (playerA, playerB) => {
    gameManager.createHumanRoom(playerA, playerB);
  },
  onBotMatch: (player, bot) => {
    gameManager.createBotRoom(player, bot);
  },
});

const liveChess = new LiveChessManager({
  emitToSocket: (socketId, event, payload) => {
    io.to(socketId).emit(event, payload);
  },
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    puzzles: getPuzzleCount(),
    breakdown: getPuzzleBreakdown(),
    queueSize: matchmaking.getSize(),
    activeRooms: gameManager.getActiveRoomCount(),
    liveQueues: liveChess.getQueueCounts(),
    liveRooms: liveChess.getActiveRoomCount(),
  });
});

app.get('/api/puzzle', (req, res) => {
  const excludeId = typeof req.query.exclude === 'string' ? req.query.exclude : null;
  let puzzle = getRandomPuzzle();
  if (excludeId && puzzle.id === excludeId) {
    puzzle = getRandomPuzzle();
  }
  const mateIn = puzzle.mateIn || 1;
  res.json({
    id: puzzle.id,
    mateIn,
    fen: puzzle.fen,
    moves: puzzle.moves,
    solution: puzzle.solution,
    durationMs: DURATION_BY_MATE_IN[mateIn] || 15000,
  });
});

const importRateLimits = new Map();

function checkImportRateLimit(ip) {
  const now = Date.now();
  const windowMs = 5 * 60 * 1000;
  const maxReqs = 20;
  const rec = importRateLimits.get(ip);
  if (!rec || now >= rec.resetAt) {
    importRateLimits.set(ip, { count: 1, resetAt: now + windowMs });
    return true;
  }
  rec.count += 1;
  return rec.count <= maxReqs;
}

app.get('/api/import-game', async (req, res) => {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
  const ip =
    String(req.headers['cf-connecting-ip'] || req.ip || 'unknown')
      .split(',')[0]
      .trim();

  if (!checkImportRateLimit(ip)) {
    return res.status(429).json({
      error: 'Too many game import requests. Please wait a minute and try again.',
    });
  }

  try {
    const result = await importGamePgnFromUrl(rawUrl, Chess);
    return res.json(result);
  } catch (err) {
    return res.status(400).json({
      error: err?.message || 'Could not import game from URL.',
    });
  }
});

if (fs.existsSync(portfolioDir)) {
  const servePortfolio = express.static(portfolioDir, { index: 'index.html' });
  app.use((req, res, next) => {
    const reqHost = String(req.headers.host || '').split(':')[0].trim().toLowerCase();
    if (!PORTFOLIO_HOSTS.has(reqHost)) return next();
    if (req.path.startsWith('/api/')) return next();
    return servePortfolio(req, res, () => {
      if (req.method === 'GET' || req.method === 'HEAD') {
        res.sendFile(path.join(portfolioDir, 'index.html'));
      } else {
        next();
      }
    });
  });
}

if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const connectionsByIp = new Map();

// Guard against basic single-IP connection flooding.
io.use((socket, next) => {
  const ip = getClientIp(socket);
  const current = connectionsByIp.get(ip) || 0;
  if (current >= MAX_CONNECTIONS_PER_IP) {
    return next(new Error('Too many connections from this IP'));
  }
  connectionsByIp.set(ip, current + 1);
  socket.data.clientIp = ip;
  return next();
});

/*
// --- Players online / top countries presence tracking (temporarily disabled) ---
const connectedUsers = new Map(); // socketId -> sanitized country code or null
let presenceBroadcastTimer = null;

function buildPresencePayload() {
  const counts = new Map();
  for (const code of connectedUsers.values()) {
    if (code) {
      counts.set(code, (counts.get(code) || 0) + 1);
    }
  }
  const topCountries = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([code, count]) => ({ code, count }));

  return {
    online: connectedUsers.size,
    topCountries,
  };
}

function schedulePresenceBroadcast() {
  if (presenceBroadcastTimer) return;
  presenceBroadcastTimer = setTimeout(() => {
    presenceBroadcastTimer = null;
    io.emit('presence', buildPresencePayload());
  }, 1500);
}
*/

io.on('connection', (socket) => {
  const allowJoinQueue = createRateLimiter(5, 10000);
  const allowLeaveQueue = createRateLimiter(10, 10000);
  const allowSubmitMove = createRateLimiter(12, 10000);
  const allowLiveMove = createRateLimiter(25, 10000);
  const allowLiveAction = createRateLimiter(10, 10000);

  /*
  const cfCountry = socket.handshake.headers?.['cf-ipcountry'];
  const queryCountry = socket.handshake.query?.country;
  const initialCountry = sanitizeCountryCode(cfCountry) || sanitizeCountryCode(queryCountry);
  connectedUsers.set(socket.id, initialCountry);
  socket.emit('presence', buildPresencePayload());
  schedulePresenceBroadcast();
  */

  socket.on('join_queue', (payload = {}) => {
    if (!allowJoinQueue()) return;
    if (!payload || typeof payload !== 'object') return;
    if (gameManager.isInGame(socket.id)) return;

    const rating = sanitizeRating(payload.rating);
    const cfCountry = socket.handshake.headers?.['cf-ipcountry'];
    const country = sanitizeCountryCode(cfCountry) || sanitizeCountryCode(payload.country);
    /*
    if (country && connectedUsers.get(socket.id) !== country) {
      connectedUsers.set(socket.id, country);
      schedulePresenceBroadcast();
    }
    */
    matchmaking.enqueue(socket.id, rating, country);
  });

  socket.on('leave_queue', () => {
    if (!allowLeaveQueue()) return;
    matchmaking.dequeue(socket.id);
  });

  socket.on('submit_move', (payload) => {
    if (!allowSubmitMove()) return;
    const sanitized = sanitizeMovePayload(payload);
    if (!sanitized) return;
    gameManager.submitMove(socket.id, sanitized);
  });

  // --- Live 1v1 Chess vs Strangers ---
  socket.on('live_join_queue', (payload = {}) => {
    if (!allowJoinQueue()) return;
    if (!payload || typeof payload !== 'object') return;
    if (gameManager.isInGame(socket.id) || liveChess.isInGame(socket.id)) return;
    matchmaking.dequeue(socket.id);

    const rating = sanitizeRating(payload.rating);
    const cfCountry = socket.handshake.headers?.['cf-ipcountry'];
    const country = sanitizeCountryCode(cfCountry) || sanitizeCountryCode(payload.country);
    liveChess.enqueue(socket.id, rating, country, payload.timeControl);
  });

  socket.on('live_leave_queue', () => {
    if (!allowLeaveQueue()) return;
    liveChess.dequeue(socket.id);
  });

  socket.on('live_move', (payload) => {
    if (!allowLiveMove()) return;
    const sanitized = sanitizeMovePayload(payload);
    if (!sanitized) return;
    liveChess.submitMove(socket.id, sanitized);
  });

  socket.on('live_resign', (payload = {}) => {
    if (!allowLiveAction()) return;
    const roomId = typeof payload?.roomId === 'string' ? payload.roomId : null;
    liveChess.resign(socket.id, roomId);
  });

  socket.on('live_offer_draw', (payload = {}) => {
    if (!allowLiveAction()) return;
    const roomId = typeof payload?.roomId === 'string' ? payload.roomId : null;
    liveChess.offerDraw(socket.id, roomId);
  });

  socket.on('live_respond_draw', (payload = {}) => {
    if (!allowLiveAction()) return;
    const roomId = typeof payload?.roomId === 'string' ? payload.roomId : null;
    liveChess.respondDraw(socket.id, roomId, Boolean(payload?.accept));
  });

  socket.on('disconnect', () => {
    const ip = socket.data.clientIp;
    if (ip) {
      const remaining = (connectionsByIp.get(ip) || 1) - 1;
      if (remaining <= 0) {
        connectionsByIp.delete(ip);
      } else {
        connectionsByIp.set(ip, remaining);
      }
    }
    /*
    connectedUsers.delete(socket.id);
    schedulePresenceBroadcast();
    */
    matchmaking.dequeue(socket.id);
    gameManager.handleDisconnect(socket.id);
    liveChess.handleDisconnect(socket.id);
  });
});

server.listen(PORT, () => {
  console.log(`Mate-in-1 Duel server listening on http://localhost:${PORT} (${getPuzzleCount()} puzzles loaded)`);
});
