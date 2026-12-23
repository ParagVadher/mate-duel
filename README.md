# Mate Duel

A minimalist, real-time 1v1 chess checkmate puzzle duel. Two players race through **5 mate-in-1, mate-in-2, and mate-in-3 puzzles** with no accounts, no database, and strictly in-memory server state.

**Live:** https://chess.parag.uk

## Features

- **5-puzzle balanced duels:** Every match deals 2 Mate-in-1, 2 Mate-in-2, and 1 Mate-in-3 puzzles from a verified pool of **15,000 CC0 Lichess puzzles** (balanced White/Black to move).
- **Delayed depth hint & speed scoring:** The mate depth (`Mate in 1 / 2 / 3`) stays hidden for the first **10 seconds**. Solving earns **10 to 20 points** per puzzle based on speed (max **100** per duel); wrong moves and timeouts score **0**.
- **Per-puzzle timers:** `15s` (M1), `25s` (M2), `35s` (M3), server-authoritative, turning red in the last **10 seconds**.
- **Multi-move forced replies:** On M2 and M3 puzzles, each correct move automatically plays the opponent's forced reply independently per player.
- **Guest ratings & Elo (`K = 32`):** Guests start at `1200` with ratings persisted in `localStorage` (exact ties resolve as draws; mid-match disconnects forfeit).
- **Ghost-player fallback:** Solo players are paired with a simulated bot after a random **3 to 7 second** queue wait.
- **Post-match review & Last 5 Games:** Click any puzzle chip or recent game to inspect the starting position, first correct move arrow, wrong first move highlight, and full winning line (stored locally in `localStorage`).
- **Auto-detected country flags:** Displays both players' flags using Cloudflare `cf-ipcountry` headers with browser timezone/locale fallback.
- **Full-screen studio UI:** Resizable chessboard (clamped to viewport so no scrollbars appear), 5 board color themes, light/dark mode toggle, and responsive single-column mobile layout.
- **Security:** HTTP security headers and CSP, per-socket event rate limiting, strict WebSocket payload validation, and per-IP connection caps.

## Tech Stack

### Frontend
- **React 18** + **Vite 6**
- **chess.js** (client-side move legality, promotions, and review board handling)
- **react-chessboard** (interactive drag-and-drop and click-to-move board)
- **Socket.io Client** (real-time WebSocket communication)
- **CSS Custom Properties** (light/dark mode, board themes, responsive desktop/mobile layout)
- **Inter** (via Google Fonts) + custom SVG favicon
- **localStorage** (guest rating, theme, board color, board size, and recent match history)

### Backend
- **Node.js 22 LTS** (ES Modules)
- **Express 5** (static bundle serving, `/api/health`, security headers)
- **Socket.io 4** (matchmaking, room sync, move events, rate limiting, connection caps)
- **chess.js** (server-side validation and alternate checkmate detection, paired with O(1) UCI matching)
- **In-memory state** (`queue` array and `rooms` Map; no database required)

### Puzzle Data
- **Lichess Open Puzzle Database** (CC0 public domain) filtered and verified into `server/puzzles.json` (`6,000` M1 + `6,000` M2 + `3,000` M3, `~2.1 MB`)

### Infrastructure & Deployment
- **Terraform** (`hashicorp/aws`) provisioning a single free-tier eligible **AWS EC2** (`t3.micro`, Ubuntu 24.04 LTS, encrypted `gp3`, IMDSv2)
- **Caddy** (reverse proxy and WebSocket forwarding)
- **Cloudflare** (DNS `CNAME`, HTTPS proxy, DDoS protection, `cf-ipcountry` headers)
- **systemd** (`mate-duel.service` for auto-restart + `mate-duel-deploy.timer` polling `origin/main` every 60s for automatic zero-SSH deploys)

### Testing
- **Node.js Test Runner** (`node --test`) for Elo, scoring, matchmaking, multi-move M2/M3 validation, promotions, ties, timeouts, and disconnects
- Custom puzzle dataset verifier (`scripts/verify_puzzles.js`)

## Project Structure

```text
├── client/                  # React + Vite frontend
│   ├── public/favicon.svg
│   └── src/
│       ├── App.jsx
│       ├── index.css
│       ├── components/      # ChessBoardView, PlayerBar, PromotionPicker
│       ├── hooks/           # useGameSocket
│       └── utils/           # boardThemes, country, historyStorage
├── server/                  # Express + Socket.io backend
│   ├── index.js             # HTTP server, security middleware, Socket.io handlers
│   ├── matchmaking.js       # Isolated FIFO queue + 3-7s bot fallback
│   ├── gameManager.js       # Rooms, timers, scoring, M1-M3 validation
│   ├── elo.js               # Standard Elo (K = 32)
│   ├── puzzles.js           # Balanced puzzle picker
│   └── puzzles.json         # 15,000 verified CC0 Lichess puzzles
├── deploy/                  # EC2 bootstrap, Caddyfile, systemd units, auto-deploy script
├── terraform/               # AWS EC2 + Security Group IaC
├── scripts/verify_puzzles.js
└── tests/server.test.js
```

## Local Development

```bash
npm install
npm run dev
```

- **Frontend (Vite):** http://localhost:5173
- **Backend (Express + Socket.io):** http://localhost:3001

## Production & Verification

```bash
npm run verify:puzzles   # Validates all 15,000 puzzles in server/puzzles.json
npm test                 # Runs backend unit tests
npm run build            # Builds frontend into dist/
npm start                # Serves built app + WebSockets on PORT (default 3001)
```

## License

Puzzle data from the [Lichess Puzzle Database](https://database.lichess.org/) (CC0).
