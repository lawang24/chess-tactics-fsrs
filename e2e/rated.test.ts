import { login, seedReviews } from './login';
import { test, expect, type Page } from '@playwright/test';

async function setup(page: Page, account: string) {
	await login(page.request, account);
	const entry = (id: string) => ({
		game: { pgn: 'e4 e5 Bc4 Nc6 Qh5 Nf6' },
		puzzle: {
			id,
			solution: ['h5f7'],
			rating: 1200,
			plays: 100,
			themes: ['mateIn1']
		}
	});
	const posts: unknown[] = [];
	let gets = 0;
	await page.route('**/api/puzzle/batch/**', (route) => {
		const req = route.request();
		expect(req.headers().authorization).toBeUndefined();
		if (req.method() === 'GET') {
			gets++;
			return route.fulfill({
				json: { puzzles: [entry('abc12')], glicko: { rating: 1500 } }
			});
		}
		const body = req.postDataJSON();
		posts.push(body);
		if (account === 'unconfirmed')
			return route.fulfill({ json: { rounds: [] } });
		return route.fulfill({
			json: {
				rounds: [
					{ ...body.solutions[0], ratingDiff: posts.length === 1 ? 10 : -12 }
				],
				puzzles: [entry('def34')],
				glicko: { rating: posts.length === 1 ? 1510 : 1498 }
			}
		});
	});
	await page.goto('/');
	const button = (name: string) => page.getByRole('button', { name });
	await button('Start rated puzzles').click();
	const board = page.locator('cg-board');
	await expect(board).toBeVisible();
	async function move(to: string) {
		const rect = (await board.boundingBox())!;
		for (const square of ['h5', to])
			await board.click({
				position: {
					x: (rect.width * (square.charCodeAt(0) - 96.5)) / 8,
					y: (rect.height * (8.5 - Number(square[1]))) / 8
				}
			});
	}
	return { button, move, posts, gets: () => gets };
}

test('rated results count once, next puzzle is bundled and misses persist', async ({
	page
}) => {
	const { button, move, posts, gets } = await setup(page, 'rated');
	await move('f7');
	await expect(page.getByText('Puzzle Rating 1200')).toBeVisible();
	await expect(
		page.getByLabel('Lichess rating changed from 1500 to 1510')
	).toContainText('+10');
	await button('Practice again').click();
	await move('f7');
	await expect(page.getByText('+10')).toBeVisible();
	await button('Next rated puzzle').click();
	await expect(page.getByText(/Puzzle #def34/)).toBeVisible();
	await expect(page.getByText('+10')).toHaveCount(0);
	await move('h4');
	await expect(
		page.getByLabel('Lichess rating changed from 1510 to 1498')
	).toContainText('−12');
	await expect(page.getByText(/was incorrect/)).toBeVisible();
	await expect(button('Show solution')).toBeEnabled();
	await move('f7');
	await expect(page.getByText('Practice complete')).toBeVisible();
	await expect(page.getByText('−12')).toBeVisible();
	await button('Back to today').click();
	await page.reload();
	await expect(page.getByText('1 active review puzzle')).toBeVisible();
	await expect(page.getByText('2 / 15 rated today')).toBeVisible();
	expect(gets()).toBe(1);
	expect(posts).toEqual([
		{ solutions: [{ id: 'abc12', win: true, rated: true }] },
		{ solutions: [{ id: 'def34', win: false, rated: true }] }
	]);
});

test('revealing submits a loss and an unconfirmed result is never replayed', async ({
	page
}) => {
	const { button, posts } = await setup(page, 'unconfirmed');
	await button('Show solution (rated loss)').click();
	await expect(page.getByRole('alert')).toContainText('Result unconfirmed');
	await button('Sync now').click();
	await expect(page.getByText('0 / 15 rated today')).toBeVisible();
	expect(posts).toEqual([
		{ solutions: [{ id: 'abc12', win: false, rated: true }] }
	]);
});

test('reviews come first and a rated miss returns unrated beyond the daily cap', async ({
	page
}) => {
	const account = 'combined';
	await seedReviews(
		page.request,
		account,
		[
			{
				id: 'abc12',
				rating: 1700,
				fen: '7k/8/6K1/8/8/8/8/R7 w - - 0 1',
				lastMove: 'g8h8',
				solution: ['a1a8'],
				themes: ['mateIn1'],
				plays: 800
			}
		],
		2
	);
	await page.clock.setFixedTime(new Date(new Date().setHours(12, 0, 0, 0)));
	let history = 0;
	await page.route('**/api/puzzle/activity**', (route) => {
		history++;
		return route.abort();
	});
	const entry = {
		game: { pgn: 'e4 e5 Bc4 Nc6 Qh5 Nf6' },
		puzzle: {
			id: 'def34',
			solution: ['h5f7'],
			rating: 1200,
			plays: 100,
			themes: ['mateIn1']
		}
	};
	let submits = 0;
	await page.route('**/api/puzzle/batch/**', (route) => {
		if (route.request().method() === 'GET')
			return route.fulfill({ json: { puzzles: [entry] } });
		submits++;
		return route.fulfill({
			json: { rounds: route.request().postDataJSON().solutions, puzzles: [] }
		});
	});
	await page.goto('/');
	const button = (name: string) => page.getByRole('button', { name });
	await button('Start reviews').click();
	const board = page.locator('cg-board');
	await expect(board).toBeVisible();
	const rect = (await board.boundingBox())!;
	for (const rank of [7.5, 0.5])
		await board.click({
			position: { x: rect.width / 16, y: (rect.height * rank) / 8 }
		});
	await button('Next rated puzzle').click();
	await button('Show solution (rated loss)').click();
	await button('Review early').click();
	await expect(page.getByText('2 / 2 today')).toBeVisible();
	await expect(page.getByText('2 due soon')).toBeVisible();
	await expect(page.getByText(/Puzzle #def34/)).toBeVisible();
	await expect(button('Show solution')).toHaveText('Show solution');
	expect(submits).toBe(1);
	expect(history).toBe(0);
});
