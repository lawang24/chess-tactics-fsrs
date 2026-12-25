import { test, expect, type Page } from '@playwright/test';

async function setup(page: Page) {
	const reviews: boolean[] = [];
	await page.addInitScript(() =>
		sessionStorage.setItem(
			'mistakes.access',
			JSON.stringify({ token: 'mock-review' })
		)
	);
	await page.route('**/api/deck', (route) => {
		if (route.request().method() === 'PATCH') {
			const card = route.request().postDataJSON().cards[0];
			if (card?.attempts.length) reviews.push(card.attempts.at(-1).solved);
			return route.fulfill({ json: { revision: 1 } });
		}
		return route.fulfill({
			json: { account: 'review', synced: 0, revision: 0, cards: [], fresh: {} }
		});
	});
	await page.route('https://lichess.org/api/puzzle/activity*', (route) =>
		route.fulfill({
			json: {
				date: Date.now() - 86400000,
				win: false,
				puzzle: {
					id: '1XuvU',
					rating: 2187,
					fen: 'r4r2/1pp2p1k/p2p3p/b2n1P2/2qP2Q1/2P1R3/P4PPP/2R4K w - - 1 1',
					lastMove: 'f4d5',
					solution: ['e3h3', 'c4d3', 'h3d3'],
					themes: ['middlegame', 'short', 'crushing'],
					plays: 26463
				}
			}
		})
	);
	await page.goto('/');
	const button = (name: string) => page.getByRole('button', { name });
	await button('Review mistakes').click();
	const board = page.locator('cg-board');
	await expect(board).toBeVisible();
	async function move(uci: string) {
		const rect = await board.boundingBox();
		if (!rect) throw Error('Missing board');
		for (const square of [uci.slice(0, 2), uci.slice(2)]) {
			const position = {
				x: (rect.width * (square.charCodeAt(0) - 96.5)) / 8,
				y: (rect.height * (8.5 - Number(square[1]))) / 8
			};
			if (await page.evaluate(() => navigator.maxTouchPoints > 0))
				await board.tap({ position });
			else await board.click({ position });
		}
	}
	return { reviews, button, move };
}

test('a miss, a retry and a replay only record one grade', async ({ page }) => {
	const { reviews, button, move } = await setup(page);
	await move('e3e2');
	await expect(page.getByText('Try again')).toBeVisible();
	await expect(button('Show solution')).toBeEnabled();
	await move('e3h3');
	await expect(button('Qd3')).toBeEnabled();
	await page.keyboard.press('ArrowLeft');
	await expect(button('Rh3')).toHaveAttribute('aria-current', 'step');
	await button('Return to puzzle').click();
	await move('h3d3');
	await expect(page.getByText('Practice complete')).toBeVisible();
	await button('Replay').click();
	await expect(button('Pause')).toBeVisible();
	await page.keyboard.press('End');
	await expect(button('Rxd3')).toHaveAttribute('aria-current', 'step');
	await button('Practice again').click();
	await button('Show solution').click();
	await expect(button('Rxd3')).toBeVisible();
	expect(reviews).toEqual([false]);
});

test.describe('on a phone', () => {
	test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
	test('solution playback, flip, navigation and touch practice', async ({
		page
	}) => {
		const { reviews, button, move } = await setup(page);
		await button('Flip board').click();
		await expect(page.locator('.orientation-black')).toBeVisible();
		await button('Flip board').click();
		await button('Show solution').click();
		await expect(button('Rxd3')).toHaveAttribute('aria-current', 'step');
		await button('Previous move').click();
		await expect(button('Qd3')).toHaveAttribute('aria-current', 'step');
		await button('Practice again').click();
		await move('e3h3');
		await expect(button('Qd3')).toBeEnabled();
		await move('h3d3');
		await expect(page.getByText('Practice complete')).toBeVisible();
		expect(
			await page.evaluate(() => document.body.scrollWidth)
		).toBeLessThanOrEqual(390);
		expect(reviews).toEqual([false]);
	});
});
