# Chess Tactics FSRS

Play rated puzzles on [Lichess](https://lichess.org) and practice the ones you miss. The [FSRS scheduler](https://github.com/open-spaced-repetition/ts-fsrs) uses your review history to decide when to show each puzzle again.

## Training

Connect your Lichess account to grant puzzle read and write access. The first sync checks your latest 100 puzzle attempts. Use **Sync now** to import new activity and pick up reviews from another device.

- **Rated puzzles** count toward a daily goal of 15. Your first result goes to Lichess. A wrong legal move or showing the solution counts as a loss.
- **Reviews** cover up to 30 distinct puzzles per day, starting with the oldest due. Same-day retries are extra. Reviews and practice never affect your Lichess rating.
- **Suspended puzzles** stay out of the queue until you restore them. Your review history stays intact.

## Getting started

Use Node.js 22.19 or later and npm.

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Vite and select **Connect Lichess**. Local development uses a simulated Cloudflare D1 database in `.cloudflare/local-d1`. The schema is created on first use. Restart Vite after editing the Worker.

## Data and backups

A Cloudflare Worker verifies your Lichess account and saves your deck in D1. The access token stays in the tab’s session storage and travels to the Worker for verification. Disconnecting clears the local session and keeps your deck. Loading and saving reviews requires an internet connection.

Use **Deck & backup** to export or import JSON for the same account. Imports keep existing reviews and suspensions. If you used an earlier browser-only version, open it on the original browser and address to export your deck. **Import browser deck** can also read an existing IndexedDB deck when the app runs at that same address.

## Development

```sh
npm run check
npm run lint
npx playwright install chromium
npm test
npm run build
```

The tests use Vitest and Playwright. Browser tests mock Lichess and use an isolated local database.
