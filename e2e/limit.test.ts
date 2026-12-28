import { login } from './login';
import { expect, test } from '@playwright/test';

test('preserves login and retries once after a deck rate limit', async ({
	page
}) => {
	await page.clock.install();
	await login(page.request, 'limit');
	let attempts = 0;
	let writes = 0;
	await page.route('**/api/deck', (route) => {
		expect(route.request().headers().authorization).toBeUndefined();
		if (route.request().method() === 'PATCH') {
			writes++;
			return route.fulfill({ json: { revision: 2 } });
		}
		if (++attempts === 1)
			return route.fulfill({
				status: 429,
				headers: { 'Retry-After': '90' }
			});
		return route.fulfill({
			json: {
				account: 'limit',
				revision: 1,
				synced: Date.now() - 86400000,
				cards: [],
				fresh: {}
			}
		});
	});
	await page.goto('/');
	await expect(page.getByRole('alert')).toContainText('loading your deck');
	await page.reload();
	await expect(page.getByRole('alert')).toContainText('Retrying sync');
	await page.clock.fastForward(70000);
	await page.evaluate(() => window.dispatchEvent(new Event('focus')));
	expect(attempts).toBe(1);
	await page.clock.fastForward(22000);
	await expect(page.getByText('limit · Synced')).toBeVisible();
	expect(attempts).toBe(2);
	expect(writes).toBe(0);
});
