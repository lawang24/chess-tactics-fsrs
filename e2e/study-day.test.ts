import { test, expect } from '@playwright/test';
import { login, dueCard } from './login';
import { State } from 'ts-fsrs';

test.use({ timezoneId: 'America/New_York', locale: 'en-US' });
test('an existing day-long review becomes available at 4 AM local time', async ({
	page
}) => {
	const account = 'overnight';
	await login(page.request, account);
	const late = new Date('2026-12-28T22:00:00-05:00');
	await page.clock.install({ time: new Date('2026-12-29T03:59:30-05:00') });
	const item = dueCard({
		id: 'abc12',
		rating: 1700,
		fen: '7k/8/6K1/8/8/8/8/R7 w - - 0 1',
		lastMove: 'g8h8',
		solution: ['a1a8'],
		themes: ['mateIn1'],
		plays: 800
	});
	item.missed = late.getTime();
	item.attempts = [{ time: late.getTime(), solved: true }];
	Object.assign(item.card, {
		state: State.Review,
		scheduled_days: 1,
		last_review: late,
		due: new Date('2026-12-29T22:00:00-05:00')
	});
	await page.route('**/api/deck', (route) =>
		route.fulfill({
			json: {
				account,
				synced: late.getTime(),
				reviewLimit: 20,
				revision: 1,
				fresh: {},
				cards: [item]
			}
		})
	);
	await page.goto('/');
	await expect(page.getByText('1 / 20 puzzles reviewed today')).toBeVisible();
	await expect(page.getByText(/Next review.*4:00 AM/)).toBeVisible();
	await page.clock.fastForward(31000);
	await expect(page.getByText('0 / 20 puzzles reviewed today')).toBeVisible();
	await expect(page.getByText('1 review due')).toBeVisible();
});
