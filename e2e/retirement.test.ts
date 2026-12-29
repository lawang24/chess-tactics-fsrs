import { expect, test } from '@playwright/test';
import { createEmptyCard, fsrs, Rating } from 'ts-fsrs';
import { login } from './login';

test('a long interval retires the solved puzzle and keeps daily credit', async ({
	page
}) => {
	const account = 'retirement';
	await login(page.request, account);
	const scheduler = fsrs();
	const missed = Date.now() - 30 * 86400000;
	let card = createEmptyCard(new Date(missed));
	const attempts = [];
	card = scheduler.repeat(card, card.due)[Rating.Again].card;
	for (let i = 0; i < 5; i++) {
		attempts.push({ time: card.due.getTime(), solved: true });
		card = scheduler.repeat(card, card.due)[Rating.Good].card;
	}
	const puzzle = {
		id: 'abc12',
		rating: 1700,
		fen: '7k/8/6K1/8/8/8/8/R7 w - - 0 1',
		lastMove: 'g8h8',
		solution: ['a1a8'],
		themes: ['mateIn1'],
		plays: 800
	};
	await page.route('**/api/deck', (route) =>
		route.fulfill({
			json:
				route.request().method() === 'PATCH'
					? { revision: 1 }
					: {
							account,
							synced: Date.now(),
							revision: 0,
							reviewLimit: 1,
							fresh: {},
							cards: [{ puzzle, missed, card, attempts, suspended: false }]
						}
		})
	);
	await page.goto('/');
	await page.getByRole('button', { name: 'Start reviews' }).click();
	const board = page.locator('cg-board');
	await expect(board).toBeVisible();
	const rect = (await board.boundingBox())!;
	for (const rank of [7.5, 0.5])
		await board.click({
			position: { x: rect.width / 16, y: (rect.height * rank) / 8 }
		});
	await expect(page.getByText(/Retired from review/)).toBeVisible();
	await expect(page.getByText('Suspend puzzle')).toHaveCount(0);
	await page.getByRole('button', { name: 'Finish session' }).click();
	await expect(page.getByText('0 active review puzzles')).toBeVisible();
	await expect(page.getByText('1 / 1 puzzles reviewed today')).toBeVisible();
});
