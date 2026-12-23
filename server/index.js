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

io.on('connection', (socket) => {
  socket.on('join_queue', (payload = {}) => {
    if (gameManager.isInGame(socket.id)) {
      return;
    }
    const rating = sanitizeRating(payload?.rating);
    const cfCountry = socket.handshake.headers?.['cf-ipcountry'];
    const country = sanitizeCountryCode(payload?.country) || sanitizeCountryCode(cfCountry);
    matchmaking.enqueue(socket.id, rating, country);
  });

  socket.on('leave_queue', () => {
    matchmaking.dequeue(socket.id);
  });

  socket.on('submit_move', (payload = {}) => {
    gameManager.submitMove(socket.id, payload);
  });

  socket.on('disconnect', () => {
    matchmaking.dequeue(socket.id);
    gameManager.handleDisconnect(socket.id);
  });
});

server.listen(PORT, () => {
  console.log(`Mate-in-1 Duel server listening on http://localhost:${PORT} (${getPuzzleCount()} puzzles loaded)`);
});
