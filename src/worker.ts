import type { D1Database } from '@cloudflare/workers-types';
import type { Deck, Mistake } from './lib/mistakes/local';

function reply(body: unknown, status = 200) {
	return Response.json(body, {
		status,
		headers: { 'Cache-Control': 'private, no-store' }
	});
}

async function read(db: D1Database, account: string) {
	const [meta, rows] = await db.batch<Record<string, unknown>>([
		db
			.prepare('SELECT revision, synced, fresh FROM decks WHERE account = ?')
			.bind(account),
		db
			.prepare('SELECT data FROM mistakes WHERE account = ? ORDER BY rowid')
			.bind(account)
	]);
	const row = meta.results[0];
	return reply({
		account,
		revision: row?.revision ?? 0,
		synced: row?.synced ?? 0,
		fresh: row ? JSON.parse(String(row.fresh)) : {},
		cards: rows.results.map((r) => JSON.parse(String(r.data)))
	});
}

function validItem(item: Mistake) {
	return (
		typeof item?.puzzle?.id === 'string' &&
		/^[a-zA-Z0-9]+$/.test(item.puzzle.id) &&
		typeof item.puzzle.fen === 'string' &&
		Array.isArray(item.puzzle.solution) &&
		item.puzzle.solution.length > 0 &&
		Array.isArray(item.puzzle.themes) &&
		typeof item.suspended === 'boolean' &&
		Array.isArray(item.attempts) &&
		typeof item.card?.due === 'string' &&
		Number.isFinite(Date.parse(item.card.due))
	);
}

async function write(db: D1Database, account: string, request: Request) {
	const deck: Deck = await request.json().catch(() => null);
	if (
		!deck ||
		deck.account !== account ||
		!Number.isSafeInteger(deck.revision) ||
		deck.revision < 0 ||
		!Number.isSafeInteger(deck.synced) ||
		!deck.fresh ||
		typeof deck.fresh !== 'object' ||
		Array.isArray(deck.fresh) ||
		!Object.values(deck.fresh).every(Number.isSafeInteger) ||
		!Array.isArray(deck.cards) ||
		!deck.cards.every(validItem)
	)
		return reply({ error: 'Invalid deck update.' }, 400);

	// D1 batches are atomic. Only this request's successful revision change
	// can authorize its card upserts, even when another device just saved.
	const id = crypto.randomUUID();
	const mutations = [
		deck.revision === 0
			? db
					.prepare(
						'INSERT OR IGNORE INTO decks(account,revision,synced,fresh,write_id) VALUES (?,1,?,?,?)'
					)
					.bind(account, deck.synced, JSON.stringify(deck.fresh), id)
			: db
					.prepare(
						'UPDATE decks SET revision=revision+1,synced=?,fresh=?,write_id=? WHERE account=? AND revision=?'
					)
					.bind(
						deck.synced,
						JSON.stringify(deck.fresh),
						id,
						account,
						deck.revision
					)
	];
	// Keep JSON parameters below D1's per-value limit on large imports.
	for (let i = 0; i < deck.cards.length; i += 100) {
		mutations.push(
			db
				.prepare(
					`INSERT INTO mistakes(account,puzzle_id,data)
 SELECT ?,json_extract(value,'$.puzzle.id'),value FROM json_each(?)
 WHERE EXISTS(SELECT 1 FROM decks WHERE account=? AND write_id=?)
 ON CONFLICT(account,puzzle_id) DO UPDATE SET data=excluded.data`
				)
				.bind(
					account,
					JSON.stringify(deck.cards.slice(i, i + 100)),
					account,
					id
				)
		);
	}
	const [result] = await db.batch(mutations);
	if (!result.meta.changes)
		return reply(
			{ error: 'Your deck changed elsewhere. Reload before trying again.' },
			409
		);
	return reply({ revision: deck.revision + 1 });
}

export default {
	async fetch(request: Request, { DB }: { DB: D1Database }) {
		if (new URL(request.url).pathname !== '/api/deck') return reply({}, 404);
		if (!['GET', 'PATCH'].includes(request.method)) return reply({}, 405);
		const authorization = request.headers.get('Authorization');
		if (!authorization?.startsWith('Bearer ')) return reply({}, 401);
		try {
			const profile = await fetch('https://lichess.org/api/account', {
				headers: { Authorization: authorization },
				redirect: 'manual'
			});
			if (!profile.ok)
				return reply(
					{},
					[401, 403].includes(profile.status)
						? 401
						: profile.status === 429
							? 429
							: 502
				);
			const { id } = (await profile.json()) as { id: string };
			if (!id || typeof id !== 'string') return reply({}, 502);
			return request.method === 'GET'
				? await read(DB, id)
				: await write(DB, id, request);
		} catch {
			return reply({ error: 'Could not reach your deck. Try again.' }, 503);
		}
	}
};
