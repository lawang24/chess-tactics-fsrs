import { test, expect, type Page } from '@playwright/test';

async function setup(page: Page, account: string) {
	await page.addInitScript(
		(token) =>
			sessionStorage.setItem(
				'mistakes.access',
				JSON.stringify({ token, canWrite: true })
			),
		'mock-' + account
	);
	await page.route('https://lichess.org/api/puzzle/activity**', (route) =>
		route.fulfill({ body: '' })
	);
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
	await page.route('https://lichess.org/api/puzzle/batch/**', (route) => {
		const req = route.request();
		expect(req.headers().authorization).toBe('Bearer mock-' + account);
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
				rounds: body.solutions,
				puzzles: [entry('def34')],
				glicko: { rating: 1510 }
			}
		});
	});
	await page.goto('/');
	const button = (name: string) => page.getByRole('button', { name });
	await button('Play rated puzzles').click();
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
	await expect(page.getByText('Win recorded on Lichess.')).toBeVisible();
	await button('Next puzzle').click();
	await expect(page.getByText(/Puzzle #def34/)).toBeVisible();
	await move('h4');
	await expect(page.getByText(/was incorrect/)).toBeVisible();
	await expect(button('Show solution')).toBeEnabled();
	await move('f7');
	await expect(page.getByText('Practice complete')).toBeVisible();
	await button('Back to today').click();
	await page.reload();
	await expect(page.getByText('1 active mistake')).toBeVisible();
	await expect(page.getByText('2 / 15 played')).toBeVisible();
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
	await expect(page.getByText('0 / 15 played')).toBeVisible();
	expect(posts).toEqual([
		{ solutions: [{ id: 'abc12', win: false, rated: true }] }
	]);
});
