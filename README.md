# Mate Duel (M1–M3)

Minimalist, real-time 1v1 multiplayer chess puzzle duel. Two guests race through a **5-puzzle speed round** drawn from **3,000 verified Lichess mate-in-1, mate-in-2, and mate-in-3 puzzles**—no accounts, no database, strictly in-memory state.

## Puzzle Pool & Rules

- **3,000 verified CC0 Lichess puzzles** (`1,000` Mate-in-1, `1,000` Mate-in-2, `1,000` Mate-in-3; balanced White/Black to move, ~432 KB JSON, loaded once into RAM at startup).
- **5-puzzle balanced match:** Every match deals `2` Mate-in-1, `2` Mate-in-2, and `1` Mate-in-3 in shuffled order.
- **Timers per puzzle:** `15s` for Mate-in-1, `25s` for Mate-in-2, `35s` for Mate-in-3 (server-authoritative).
- **Multi-move play:** On Mate-in-2 and Mate-in-3 puzzles, each correct player move triggers the opponent's forced reply automatically until checkmate. Validation uses O(1) UCI matching against the verified line (falling back to `chess.js` only to accept alternate legal checkmates).
- **Scoring:** `10` base points + up to `10` speed bonus (`10–20 pts` per puzzle, max `100 pts` per match); `0 pts` for wrong/illegal moves or timeouts.
- **Match outcome:** Highest total score after 5 puzzles wins (`K = 32` Elo; exact tie = draw; mid-match disconnect = forfeit).
- **Cold-start fallback:** If no human joins within 5s, a simulated bot fills the match and plays all 5 puzzles.

## Quick Start

```bash
npm install
npm run dev
```

- **Frontend (Vite):** http://localhost:5173
- **Backend (Express + Socket.io):** http://localhost:3001

For a single production server serving the built client:

```bash
npm run build
npm start
```

## Verification Scripts

```bash
npm run verify:puzzles   # Validates all 3,000 puzzles in server/puzzles.json
npm test                 # Runs backend Elo, matchmaking, scoring, and M1/M2/M3 tests
```
