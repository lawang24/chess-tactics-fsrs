import { login, app, seedReviews } from './login';
import { expect, test } from '@playwright/test';

const puzzles = [
	{
		id: 'abc12',
		rating: 1700,
		fen: '7k/8/6K1/8/8/8/8/R7 w - - 0 1',
		lastMove: 'g8h8',
		solution: ['a1a8'],
		themes: ['mateIn1'],
		plays: 800
	},
	{
		id: '1XuvU',
		rating: 2187,
		fen: 'r4r2/1pp2p1k/p2p3p/b2n1P2/2qP2Q1/2P1R3/P4PPP/2R4K w - - 1 1',
		lastMove: 'f4d5',
		solution: ['e3h3', 'c4d3', 'h3d3'],
		themes: ['middlegame', 'short', 'crushing'],
		plays: 26463
	}
];
for (const [puzzle, drag] of [
	[puzzles[0], false],
	[puzzles[1], false],
	[puzzles[1], true]
] as const) {
	test(
		'suspend, restore and solve ' +
			puzzle.id +
			(drag ? ' by drag' : ' by click'),
		async ({ page }) => {
			const code = puzzle.id + '-' + drag;
			await seedReviews(page.request, code, [puzzle], 1);
			await page.clock.setFixedTime(new Date(new Date().setHours(12, 0, 0, 0)));
			await page.context().clearCookies();
			await page.route('https://lichess.org/**', async (route) => {
				const url = new URL(route.request().url());
				if (url.pathname === '/oauth') {
					expect(url.searchParams.get('scope')).toBe(
						'puzzle:read puzzle:write'
					);
					expect(url.searchParams.get('code_challenge_method')).toBe('S256');
					const location =
						url.searchParams.get('redirect_uri') +
						'?code=' +
						code +
						'&state=' +
						url.searchParams.get('state');
					return route.fulfill({ status: 302, headers: { location } });
				}
				return route.abort();
			});
			await page.goto('/');
			const button = (name: string) => page.getByRole('button', { name });
			await button('Connect Lichess').click();
			await expect(page.getByText('1 active review puzzle')).toBeVisible();
			await button('Start reviews').click();
			await button('Suspend puzzle').click();
			await button('Undo').click();
			await button('Start reviews').click();
			await button('Suspend puzzle').click();
			await expect(button('Suspended (1)')).toBeVisible();
			await page.reload();
			await button('Suspended (1)').click();
			await button('Restore').click();
			await button('← Today').click();
			await button('Start reviews').click();
			const board = page.locator('cg-board');
			await expect(board).toBeVisible();
			const rect = await board.boundingBox();
			if (!rect) throw new Error('Missing board');
			for (const move of puzzle.solution.filter((_, i) => i % 2 === 0)) {
				const position = (square: string) => ({
					x: (rect.width * (square.charCodeAt(0) - 97 + 0.5)) / 8,
					y: (rect.height * (8.5 - Number(square[1]))) / 8
				});
				const from = position(move.slice(0, 2));
				const to = position(move.slice(2, 4));
				if (drag) {
					await board.dragTo(board, {
						sourcePosition: from,
						targetPosition: to
					});
				} else {
					await board.click({ position: from });
					await board.click({ position: to });
				}
				if (move === 'e3h3') {
					// Wait for the forced reply ...Qd3 before trying Rxd3.
					await expect
						.poll(async () => {
							const queen = await board
								.locator('piece.black.queen')
								.boundingBox();
							return queen && Math.round(((queen.x - rect.x) * 8) / rect.width);
						})
						.toBe(3);
				}
			}
			await expect(page.getByRole('heading', { name: 'Solved' })).toBeVisible();
			await expect(button('Review early')).toBeEnabled();
			await button('ChessAnki').click();
			await expect(page.getByText('1 repeat available early')).toBeVisible();
			await page.reload();
			await expect(button('Review early')).toBeEnabled();
			await expect(
				page.getByRole('heading', { name: '1 / 1 puzzles reviewed today' })
			).toBeVisible();
		}
	);
}

test('D1 isolates accounts and rejects stale edits atomically', async ({
	request,
	playwright,
	baseURL
}) => {
	const url = '/api/deck';
	expect((await request.get(url, { headers: app })).status()).toBe(401);
	const headers = await login(request, 'alice');
	const other = await playwright.request.newContext({ baseURL });
	const bob = await login(other, 'bob');
	const empty = await (await request.get(url, { headers })).json();
	expect(empty.account).toBe('alice');
	const item = {
		puzzle: puzzles[0],
		card: { due: new Date().toISOString() },
		attempts: [],
		suspended: false,
		missed: Date.now()
	};
	for (const reviewLimit of [0, -1, 1.5, '10']) {
		expect(
			(
				await request.patch(url, { headers, data: { ...empty, reviewLimit } })
			).status()
		).toBe(400);
	}
	const settings = {
		newPuzzleLimit: 15,
		retention: 90,
		retirementDays: 30,
		learnAheadMinutes: 20
	};
	for (const invalid of [
		{ retention: 100 },
		{ newPuzzleLimit: -1 },
		{ retirementDays: 1.5 },
		{ learnAheadMinutes: -1 }
	]) {
		const response = await request.patch(url, {
			headers,
			data: { ...empty, settings: { ...settings, ...invalid } }
		});
		expect(response.status()).toBe(400);
	}
	const data = { ...empty, cards: [item], reviewLimit: 9, settings };
	expect((await other.patch(url, { headers: bob, data })).status()).toBe(400);
	expect((await request.patch(url, { headers, data })).status()).toBe(200);
	expect(
		(
			await request.patch(url, {
				headers,
				data: { ...data, cards: [{ ...item, suspended: true }] }
			})
		).status()
	).toBe(409);
	const updates = await Promise.all(
		[true, false].map((suspended) =>
			request.patch(url, {
				headers,
				data: {
					...data,
					reviewLimit: undefined,
					revision: 1,
					cards: [{ ...item, suspended }]
				}
			})
		)
	);
	expect(updates.map((r) => r.status()).sort()).toEqual([200, 409]);
	const saved = await (await request.get(url, { headers })).json();
	expect(saved.revision).toBe(2);
	expect(saved.reviewLimit).toBe(9);
	expect(
		(await (await other.get(url, { headers: bob })).json()).reviewLimit
	).toBeNull();
	expect(saved.cards).toEqual([{ ...item, suspended: updates[0].ok() }]);
	expect((await (await other.get(url, { headers: bob })).json()).cards).toEqual(
		[]
	);
	await other.dispose();
});

test('imports a browser deck and keeps it in a fresh browser context', async ({
	page,
	browser
}) => {
	await login(page.request, 'migration');
	const account = 'migration';
	const legacy = {
		account,
		cards: [
			{
				puzzle: puzzles[0],
				missed: Date.now(),
				attempts: [],
				suspended: true,
				card: {
					due: new Date().toISOString(),
					state: 1,
					reps: 1,
					stability: 1,
					difficulty: 5
				}
			}
		]
	};
	await page.goto('/');
	await page.evaluate(
		(legacy) =>
			new Promise<void>((resolve, reject) => {
				const open = indexedDB.open('chess-tactics-local', 1);
				open.onupgradeneeded = () => open.result.createObjectStore('decks');
				open.onsuccess = () => {
					const tx = open.result.transaction('decks', 'readwrite');
					tx.objectStore('decks').put(legacy, legacy.account);
					tx.oncomplete = () => {
						open.result.close();
						resolve();
					};
					tx.onerror = () => reject(tx.error);
				};
			}),
		legacy
	);
	await page.reload();
	await page.getByText('Deck & backup').click();
	await page.getByRole('button', { name: 'Import browser deck (1)' }).click();
	await expect(
		page.getByText('Browser deck merged.', { exact: false })
	).toBeVisible();
	const second = await browser.newPage();
	try {
		await login(second.request, 'migration');
		await second.goto(page.url());
		await expect(
			second.getByRole('button', { name: 'Suspended (1)' })
		).toBeVisible();
	} finally {
		await second.close();
	}
});

test('daily review limit updates the queue and syncs across browsers', async ({
	page,
	browser
}) => {
	await seedReviews(page.request, 'dailyLimit', puzzles);
	await page.addInitScript(() =>
		localStorage.setItem('chessanki:reviewLimit:dailyLimit', '12')
	);
	await page.goto('/');
	await expect(page.getByText('2 reviews due')).toBeVisible();
	await page.getByText('Settings', { exact: true }).click();
	const input = page.getByLabel('Daily puzzle limit');
	const save = page.getByRole('button', { name: 'Save settings' });
	await expect(page.getByLabel('Unlimited')).toBeChecked();
	await page.getByLabel('Unlimited').uncheck();
	await page.getByLabel('New rated puzzles per day').fill('6');
	await page.getByLabel('Desired retention').fill('95');
	await page.getByLabel('Retirement interval').fill('45');
	await page.getByLabel('Learn ahead').fill('5');
	await input.fill('0');
	await save.click();
	await expect(page.getByText('2 reviews due')).toBeVisible();
	await input.fill('1');
	await save.click();
	await expect(page.getByText('1 review due')).toBeVisible();
	await page.reload();
	await expect(page.getByText('0 / 1 puzzles reviewed today')).toBeVisible();
	await expect(page.getByText('1 review due')).toBeVisible();
	const second = await browser.newPage();
	try {
		await login(second.request, 'dailyLimit');
		await second.goto('/');
		await expect(
			second.getByText('0 / 1 puzzles reviewed today')
		).toBeVisible();
		await second.getByText('Settings', { exact: true }).click();
		await expect(second.getByLabel('New rated puzzles per day')).toHaveValue(
			'6'
		);
		await expect(second.getByLabel('Desired retention')).toHaveValue('95');
		await expect(second.getByLabel('Retirement interval')).toHaveValue('45');
		await expect(second.getByLabel('Learn ahead')).toHaveValue('5');
		await second.getByLabel('Daily puzzle limit').fill('2');
		await second.getByRole('button', { name: 'Save settings' }).click();
		await expect(second.getByText('2 reviews due')).toBeVisible();
		await page.getByRole('button', { name: 'Sync now' }).click();
		await expect(page.getByText('0 / 2 puzzles reviewed today')).toBeVisible();
		await page.getByText('Settings', { exact: true }).click();
		await expect(input).toHaveValue('2');
		await page.getByRole('button', { name: 'Restore defaults' }).click();
		await save.click();
		await expect(page.getByText('0 / 15 rated today')).toBeVisible();
		await page.reload();
		await expect(
			page.getByText('Up to 15 new rated puzzles after reviews.')
		).toBeVisible();
		await page.getByText('Settings', { exact: true }).click();
		await expect(page.getByLabel('Unlimited')).toBeChecked();
	} finally {
		await second.close();
	}
});
