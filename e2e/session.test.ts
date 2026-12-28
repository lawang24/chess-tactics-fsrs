import { test, expect } from '@playwright/test';
import { login, app } from './login';

test('persistent cookie restores the session and disconnect invalidates it', async ({
	page,
	browser,
	baseURL
}) => {
	const headers = await login(page.request, 'persistent');
	const cookies = (await page.context().cookies()).filter(
		(c) => c.name === '__Host-chess-session'
	);
	expect(cookies).toHaveLength(1);
	expect(cookies[0]).toMatchObject({
		httpOnly: true,
		secure: true,
		sameSite: 'Lax'
	});
	expect(cookies[0].expires).toBeGreaterThan(Date.now() / 1000 + 86400);
	const reopened = await browser.newContext({
		baseURL,
		storageState: { cookies, origins: [] }
	});
	try {
		const tab = await reopened.newPage();
		await tab.goto('/');
		await expect(tab.getByText('persistent · Synced')).toBeVisible();
		expect(
			await tab.evaluate(() => [
				document.cookie,
				JSON.stringify(localStorage),
				JSON.stringify(sessionStorage)
			])
		).toEqual(['', '{}', '{}']);
		await tab.getByText('Deck & backup').click();
		await tab.getByRole('button', { name: 'Disconnect' }).click();
		await expect(
			tab.getByRole('button', { name: 'Connect Lichess' })
		).toBeVisible();
		expect((await page.request.get('/api/deck', { headers })).status()).toBe(
			401
		);
	} finally {
		await reopened.close();
	}
});

test('refuses a bad OAuth state, cross-site writes and requests after revocation', async ({
	request
}) => {
	expect(
		(
			await request.post('/api/login', {
				headers: app,
				data: {
					redirect: 'http://127.0.0.1:5189/',
					code: 'bad',
					state: 'invalid'
				}
			})
		).status()
	).toBe(400);
	const headers = await login(request, 'revoked');
	expect(
		(
			await request.delete('/api/session', {
				headers: { ...headers, Origin: 'https://other.example' }
			})
		).status()
	).toBe(403);
	expect((await request.get('/api/deck', { headers })).status()).toBe(200);
	expect(
		(await request.get('/api/puzzle/batch/mix?nb=1', { headers })).status()
	).toBe(401);
	expect((await request.get('/api/deck', { headers })).status()).toBe(401);
});

test('the Worker forwards a rated result only for the signed-in account', async ({
	request
}) => {
	const headers = await login(request, 'player');
	const path = '/api/puzzle/batch/mix?nb=1';
	const data = { solutions: [{ id: 'abc12', win: true, rated: true }] };
	expect(
		(
			await request.post(path, {
				headers: { ...headers, 'X-Chess-Account': 'other' },
				data
			})
		).status()
	).toBe(401);
	const result = await request.post(path, { headers, data });
	expect(await result.json()).toEqual({ rounds: data.solutions });
});
