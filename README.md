# ChessAnki

Play rated puzzles on [Lichess](https://lichess.org) and practice the ones you miss. The [FSRS scheduler](https://github.com/open-spaced-repetition/ts-fsrs) uses your review history to decide when to show each puzzle again.

## Training

Connect your Lichess account to grant puzzle read and write access. The first sync checks your latest 100 puzzle attempts. Use **Sync now** to import new activity and pick up reviews from another device.

- **Rated puzzles** count toward a daily goal of 15. Your first result goes to Lichess. A wrong legal move or showing the solution counts as a loss.
- **Reviews** cover up to 30 distinct puzzles per day by default, starting with the oldest due. Change the **Daily review limit** in **Settings** for your account across devices. Previous browser-only limits are ignored. Same-day retries are extra. Reviews and practice never affect your Lichess rating.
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

Apply any pending SQL files in `migrations/` in order before deploying the Worker and client together. The account review limit requires `0003_review_limit.sql`.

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
