# Implementation handoff

After implementing a change in ChessAnki, unless the user asks otherwise:

- Start or reuse the local development server with `npm run dev`. Verify the app responds, leave it running for the user, and include a clickable local URL in the final reply. Mention that the default server uses the live deck.
- Capture full-size screenshots of the affected screens and key states from the running implementation using isolated headless Playwright. Use test fixtures for reviews and other actions that would change live data. Keep screenshots outside the repo.
- Show each screenshot inline and include a direct link. For mobile changes, include a phone viewport. If there is no visible change or a screen cannot be captured, explain that briefly and report what was verified.
- Do not take over the user's browser or active tabs. Follow the user's browser automation instructions.
