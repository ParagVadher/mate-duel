import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { sanitizeRating } from './elo.js';
import { GameManager } from './gameManager.js';
import { MatchmakingQueue, sanitizeCountryCode } from './matchmaking.js';
import { getPuzzleBreakdown, getPuzzleCount } from './puzzles.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, '..', 'dist');

const PORT = Number(process.env.PORT) || 3001;

const app = express();
const server = http.createServer(app);
const allowedOrigins = process.env.CLIENT_ORIGIN
  ? process.env.CLIENT_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean)
  : ['http://localhost:5173', 'http://127.0.0.1:5173'];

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

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    puzzles: getPuzzleCount(),
    breakdown: getPuzzleBreakdown(),
    queueSize: matchmaking.getSize(),
    activeRooms: gameManager.getActiveRoomCount(),
  });
});

if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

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

io.on('connection', (socket) => {
  const cfCountry = socket.handshake.headers?.['cf-ipcountry'];
  const queryCountry = socket.handshake.query?.country;
  const initialCountry = sanitizeCountryCode(cfCountry) || sanitizeCountryCode(queryCountry);
  connectedUsers.set(socket.id, initialCountry);

  // Send immediate snapshot to the joining socket and throttle global updates.
  socket.emit('presence', buildPresencePayload());
  schedulePresenceBroadcast();

  socket.on('join_queue', (payload = {}) => {
    if (gameManager.isInGame(socket.id)) {
      return;
    }
    const rating = sanitizeRating(payload?.rating);
    const country =
      sanitizeCountryCode(payload?.country) || connectedUsers.get(socket.id) || null;
    if (country && connectedUsers.get(socket.id) !== country) {
      connectedUsers.set(socket.id, country);
      schedulePresenceBroadcast();
    }
    matchmaking.enqueue(socket.id, rating, country);
  });

  socket.on('leave_queue', () => {
    matchmaking.dequeue(socket.id);
  });

  socket.on('submit_move', (payload = {}) => {
    gameManager.submitMove(socket.id, payload);
  });

  socket.on('disconnect', () => {
    connectedUsers.delete(socket.id);
    schedulePresenceBroadcast();
    matchmaking.dequeue(socket.id);
    gameManager.handleDisconnect(socket.id);
  });
});

server.listen(PORT, () => {
  console.log(`Mate-in-1 Duel server listening on http://localhost:${PORT} (${getPuzzleCount()} puzzles loaded)`);
});
