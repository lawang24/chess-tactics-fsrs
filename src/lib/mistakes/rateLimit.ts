// A refresh during a 429 must not restart the request loop.
const key = 'mistakes.rateLimit';

export function cooldown() {
	const saved = sessionStorage.getItem(key);
	if (!saved) return null;
	const limit: { until: number; message: string } = JSON.parse(saved);
	if (limit.until > Date.now()) return limit;
	sessionStorage.removeItem(key);
	return null;
}

export function checkLimit(response: Response, action: string) {
	if (response.status !== 429) return;
	const header = response.headers.get('Retry-After');
	const retry = Number(header);
	const until = Math.max(
		Date.now() + 60000,
		Number.isFinite(retry)
			? Date.now() + retry * 1000
			: Date.parse(header ?? '') || 0
	);
	const message = 'Lichess rate limit (429) while ' + action + '.';
	sessionStorage.setItem(key, JSON.stringify({ until, message }));
	throw new Error(message);
}
