import { login, dueCard } from './login';
import { test, expect, type Page } from '@playwright/test';

async function setup(
	page: Page,
	position: Partial<Parameters<typeof dueCard>[0]> = {}
) {
	const reviews: boolean[] = [];
	await login(page.request, 'review');
	await page.route('**/api/deck', (route) => {
		if (route.request().method() === 'PATCH') {
			const card = route.request().postDataJSON().cards[0];
			if (card?.attempts.length) reviews.push(card.attempts.at(-1).solved);
			return route.fulfill({ json: { revision: 1 } });
		}
		return route.fulfill({
			json: {
				account: 'review',
				synced: Date.now() - 2 * 86400000,
				revision: 0,
				cards: [
					dueCard({
						id: '1XuvU',
						rating: 2187,
						fen: 'r4r2/1pp2p1k/p2p3p/b2n1P2/2qP2Q1/2P1R3/P4PPP/2R4K w - - 1 1',
						lastMove: 'f4d5',
						solution: ['e3h3', 'c4d3', 'h3d3'],
						themes: ['middlegame', 'short', 'crushing'],
						plays: 26463,
						...position
					})
				],
				fresh: {}
			}
		});
	});
	await page.goto('/');
	const button = (name: string) =>
		page.getByRole('button', { name, exact: true });
	await button('Start reviews →').click();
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
	const header = page.getByRole('banner');
	await expect(header.getByText('0 today')).toBeVisible();
	await expect(header.getByText('1 due now')).toBeVisible();
	await expect(header.getByText('0 repeats · 15 new left')).toBeVisible();
	await move('e3e2');
	await expect(page.getByText('Try again')).toBeVisible();
	await expect(button('Show solution')).toBeEnabled();
	await move('e3h3');
	await expect(button('Qd3')).toBeEnabled();
	await page.keyboard.press('ArrowLeft');
	await expect(button('Rh3')).toHaveAttribute('aria-current', 'step');
	await button('Return to puzzle →').click();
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
		const board = page.locator('cg-board');
		const engine = page.getByRole('img', { name: /^White evaluation / });
		await expect(button('Suspend puzzle')).toBeVisible();
		await expect(
			page.getByText('0 today').filter({ visible: true })
		).toBeVisible();
		await expect(page.getByText('0 repeats · 15 new left')).toBeVisible();
		await expect(
			page.getByRole('link', { name: /Open on Lichess/ })
		).toHaveAttribute('href', 'https://lichess.org/training/1XuvU');
		await expect(page.getByText('Play a move on the board.')).toBeHidden();
		await expect(button('Flip board')).toBeHidden();
		await expect(engine).toBeHidden();
		await expect
			.poll(async () => (await board.boundingBox())?.width)
			.toBeGreaterThanOrEqual(384);
		await button('Show solution').click();
		await expect(engine).toBeVisible();
		await expect(
			page.getByText('1 today').filter({ visible: true })
		).toBeVisible();
		expect((await board.boundingBox())!.width).toBeLessThan(350);
		expect((await engine.boundingBox())!.x).toBeGreaterThanOrEqual(0);
		await expect(button('Rxd3')).toHaveAttribute('aria-current', 'step');
		await button('Flip board').click();
		await expect(page.locator('.orientation-black')).toBeVisible();
		await button('Flip board').click();
		await button('Previous move').click();
		await expect(button('Qd3')).toHaveAttribute('aria-current', 'step');
		await button('Practice again').click();
		await expect(engine).toBeHidden();
		await expect
			.poll(async () => (await board.boundingBox())?.width)
			.toBeGreaterThanOrEqual(384);
		await move('e3h3');
		await expect(page.getByText('Keep going')).toBeVisible();
		await move('h3d3');
		await expect(page.getByText('Practice complete')).toBeVisible();
		expect(
			await page.evaluate(() => document.body.scrollWidth)
		).toBeLessThanOrEqual(390);
		expect(reviews).toEqual([false]);
	});
});

test('the last move stays on the board while saving and starting analysis', async ({
	page
}) => {
	await page.setViewportSize({ width: 950, height: 800 });
	const { button, move } = await setup(page);
	const board = page.locator('cg-board');
	const before = await board.boundingBox();
	await move('e3h3');
	await expect(button('Qd3')).toBeEnabled();
	let release!: () => void;
	const saving = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route('**/api/deck', async (route) => {
		await saving;
		await route.fallback();
	});
	const request = page.waitForRequest((r) => r.method() === 'PATCH');
	await move('h3d3');
	await request;
	try {
		await expect(board.locator('piece.black.queen')).toHaveCount(0, {
			timeout: 1000
		});
	} finally {
		release();
	}
	await expect(
		page.getByRole('img', { name: /^White evaluation / })
	).toBeVisible();
	expect(await board.boundingBox()).toEqual(before);
});

test('Stockfish analyzes after solving and explores without grading again', async ({
	page
}) => {
	const { reviews, button, move } = await setup(page);
	const engine = page.getByRole('img', { name: /^White evaluation / });
	await expect(engine).toHaveCount(0);
	await move('e3h3');
	await expect(button('Qd3')).toBeEnabled();
	await move('h3d3');
	await expect(engine).toBeVisible({ timeout: 10000 });
	await expect(engine.locator('b')).toHaveText(/^[+−]?(M\d+|\d+\.\d{2})$/);
	await expect(
		page.getByRole('region', { name: 'Stockfish analysis' })
	).toHaveCount(0);
	await expect(
		page.locator('cg-container svg:has(line[marker-end])')
	).toBeVisible();
	await button('First move').click();
	await move('e3e2');
	await expect(button('Return to solution')).toBeVisible();
	await expect(engine).toBeVisible();
	await button('Return to solution').click();
	await expect(button('Rxd3')).toHaveAttribute('aria-current', 'step');
	await button('Practice again').click();
	await expect(engine).toHaveCount(0);
	expect(reviews).toEqual([true]);
});

test('Stockfish warms before reveal and analyzes during playback', async ({
	page
}) => {
	const workers: string[] = [];
	page.on('worker', (worker) => {
		if (worker.url().includes('stockfish')) workers.push(worker.url());
	});
	const { button } = await setup(page);
	await expect.poll(() => workers.length).toBe(1);
	await page.clock.install();
	await page.clock.pauseAt(new Date(Date.now() + 1000));
	await button('Show solution').click();
	const engine = page.getByRole('img', { name: /^White evaluation / });
	await expect(engine).toBeVisible();
	await expect(button('Pause')).toBeVisible();
	await page.clock.runFor(2200);
	await expect(button('Rxd3')).toHaveAttribute('aria-current', 'step');
	await expect(engine).toBeVisible();
	expect(workers).toHaveLength(1);
});

test('canceling promotion leaves the grade open for an underpromotion', async ({
	page
}) => {
	const { button, move, reviews } = await setup(page, {
		fen: '6k1/2P2ppp/8/3b4/8/5P2/5KPP/8 w - - 0 43',
		lastMove: 'e6d5',
		solution: ['c7c8n']
	});
	await move('c7c8');
	await expect(button('Promote to Queen')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(button('Promote to Queen')).toBeHidden();
	expect(reviews).toEqual([]);
	await move('c7c8');
	await button('Promote to Knight').click();
	await expect(button('c8=N')).toBeVisible();
	await expect.poll(() => reviews).toEqual([true]);
});
