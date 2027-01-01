# ChessAnki

Play rated puzzles on [Lichess](https://lichess.org) and practice the ones you miss. The [FSRS scheduler](https://github.com/open-spaced-repetition/ts-fsrs) uses your review history to decide when to show each puzzle again.

## Training

Connect your Lichess account to train in one session. **Sync now** refreshes your saved ChessAnki deck across devices. ChessAnki does not fetch your Lichess puzzle history. Previously imported puzzles without a ChessAnki attempt stay in your backup and out of the queue.

- **Reviews** start with due learning and relearning puzzles, oldest due first. Among other due puzzles, FSRS prioritizes those you’re least likely to remember. Earlier due dates break ties. This order applies before the daily limit. Reviews and practice never affect your Lichess rating.
- **New puzzles** come directly from Lichess when no reviews are due. The next button indicates when play becomes rated. A wrong move or showing the solution counts as a loss. Only misses enter FSRS. Each time you advance, due reviews take priority again.
- **Study days** start at 4 AM local time. Reviews scheduled in days become available at that boundary. Learning and relearning steps measured in minutes keep their exact delays.
- **Daily puzzle limit** defaults to unlimited. Existing account limits are preserved. A finite limit covers distinct puzzles across both modes, with same-day repeats extra. **New rated puzzles per day** defaults to 15. For example, with a daily limit of 20 and 8 due reviews, you can play 12 new puzzles. Set new puzzles to 0 for reviews only.
- **Desired retention** defaults to 90%. Changes affect future grades without recalculating existing due dates. **Retirement interval** removes puzzles from rotation when their scheduled interval exceeds 30 days by default. Changing the threshold updates the queue immediately. Set it to 0 to disable retirement.
- **Learn ahead** offers learning and relearning repeats up to 20 minutes early within the same study day once other work runs out. Set it to 0 to wait until each review is due.
- **Suspended puzzles** stay out of the queue until you restore them. Your review history stays intact.

## Getting started

Use Node.js 22.19 or later and npm.

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Vite and select **Connect Lichess**. **Development and preview use the production deck on chessanki.app.** Sign in separately on localhost with the same Lichess account. Reviews, imports and suspensions update the live deck. The dev server forwards sign-in, deck and puzzle requests under `/api/` to the deployed Worker, which uses the production D1 database bound as `DB`.

For isolated deck storage or local Worker changes, run `CHESS_LOCAL_DB=1 npm run dev`. This uses simulated D1 in `.cloudflare/local-d1` and still connects to real Lichess. Restart Vite after editing the Worker.

## Data and backups

A Cloudflare Worker verifies your Lichess account and saves your deck in D1. Sign in once per browser for up to 90 days. The Worker exchanges the OAuth code, stores the encrypted Lichess token in D1 and makes authenticated puzzle requests. A Secure, HTTP-only cookie holds the random session key. Disconnecting deletes that browser’s server session and keeps your deck. Clearing site data or revoking Lichess access also requires signing in again.

Apply any pending SQL files in `migrations/` in order before deploying the Worker and client together. Account settings require `0003_review_limit.sql` and `0004_training_settings.sql`.

Loading and saving reviews requires an internet connection. Use **Deck & backup** to export or import JSON for the same account. Imports keep existing reviews and suspensions. If you used an earlier browser-only version, open it on the original browser and address to export your deck. **Import browser deck** can also read an existing IndexedDB deck when the app runs at that same address.

## Development

```sh
npm run check
npm run lint
npx playwright install chromium
npm test
npm run build
```

The tests use Vitest and Playwright. Browser tests mock Lichess and use an isolated local database.
