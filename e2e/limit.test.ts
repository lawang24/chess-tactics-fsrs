import { login } from './login';
import { expect, test } from '@playwright/test';

for (const stage of ['account', 'history']) {
	test(
		'preserves login and retries once after ' + stage + ' rate limit',
		async ({ page }) => {
			await page.clock.install();
			await page.goto('/');
			await login(page.request, 'limit');
			let attempts = 0;
			let writes = 0;
			await page.route('**/api/deck', (route) => {
				expect(route.request().headers().authorization).toBeUndefined();
				if (route.request().method() === 'PATCH') {
					writes++;
					return route.fulfill({ json: { revision: 2 } });
				}
				if (stage === 'account' && ++attempts === 1)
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
			await page.route('**/api/puzzle/activity**', (route) => {
				if (stage === 'history' && ++attempts === 1)
					return route.fulfill({ status: 429 });
				return route.fulfill({ body: '' });
			});
			await page.reload();
			await expect(page.getByRole('alert')).toContainText(
				stage === 'account' ? 'loading your deck' : 'syncing puzzle history'
			);
			await page.reload();
			await expect(page.getByRole('alert')).toContainText('Retrying sync');
			await page.clock.fastForward(stage === 'account' ? 70000 : 40000);
			await page.evaluate(() => window.dispatchEvent(new Event('focus')));
			expect(attempts).toBe(1);
			await page.clock.fastForward(22000);
			await expect(page.getByText('Up to date.')).toBeVisible();
			expect(attempts).toBe(2);
			expect(writes).toBe(0);
		}
	);
}
