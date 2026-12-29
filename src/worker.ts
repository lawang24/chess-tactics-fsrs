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
			.prepare(
				'SELECT revision, synced, fresh, review_limit, training_settings FROM decks WHERE account = ?'
			)
			.bind(account),
		db
			.prepare('SELECT data FROM mistakes WHERE account = ? ORDER BY rowid')
			.bind(account)
	]);
	const row = meta.results[0];
	return reply({
		account,
		revision: row?.revision ?? 0,
		reviewLimit: row?.review_limit ?? null,
		settings: row?.training_settings
			? JSON.parse(String(row.training_settings))
			: null,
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

function validSettings(settings: NonNullable<Deck['settings']>) {
	const { newPuzzleLimit, retention, retirementDays, learnAheadMinutes } =
		settings;
	return (
		Number.isSafeInteger(newPuzzleLimit) &&
		newPuzzleLimit >= 0 &&
		Number.isSafeInteger(retention) &&
		retention >= 1 &&
		retention <= 99 &&
		Number.isSafeInteger(retirementDays) &&
		retirementDays >= 0 &&
		Number.isSafeInteger(learnAheadMinutes) &&
		learnAheadMinutes >= 0 &&
		learnAheadMinutes <= 1440 &&
		Object.keys(settings).length === 4
	);
}

async function write(db: D1Database, account: string, request: Request) {
	const deck: Deck = await request.json().catch(() => null);
	if (
		!deck ||
		deck.account !== account ||
		!Number.isSafeInteger(deck.revision) ||
		deck.revision < 0 ||
		(deck.reviewLimit != null &&
			(!Number.isSafeInteger(deck.reviewLimit) || deck.reviewLimit < 1)) ||
		(deck.settings != null && !validSettings(deck.settings)) ||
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
	const settings = deck.settings ? JSON.stringify(deck.settings) : null;
	const mutations = [
		deck.revision === 0
			? db
					.prepare(
						'INSERT OR IGNORE INTO decks(account,revision,synced,fresh,write_id,review_limit,training_settings) VALUES (?,1,?,?,?,?,?)'
					)
					.bind(
						account,
						deck.synced,
						JSON.stringify(deck.fresh),
						id,
						deck.reviewLimit ?? null,
						settings
					)
			: db
					.prepare(
						'UPDATE decks SET revision=revision+1,synced=?,fresh=?,write_id=?,review_limit=CASE WHEN ? THEN ? ELSE review_limit END,training_settings=COALESCE(?,training_settings) WHERE account=? AND revision=?'
					)
					.bind(
						deck.synced,
						JSON.stringify(deck.fresh),
						id,
						Number(deck.reviewLimit !== undefined),
						deck.reviewLimit ?? null,
						settings,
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

const lifetime = 90 * 86400;
const sessionName = '__Host-chess-session';
const flowName = '__Host-chess-flow';
const client = 'chessanki';
const encoder = new TextEncoder();

function cookie(request: Request, name: string) {
	return request.headers
		.get('Cookie')
		?.split(';')
		.map((s) => s.trim())
		.find((s) => s.startsWith(name + '='))
		?.slice(name.length + 1);
}

function setCookie(
	response: Response,
	name: string,
	value: string,
	seconds: number
) {
	response.headers.append(
		'Set-Cookie',
		name +
			'=' +
			value +
			'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' +
			seconds
	);
	return response;
}

function encode(bytes: Uint8Array) {
	return btoa(String.fromCharCode(...bytes))
		.replaceAll('+', '-')
		.replaceAll('/', '_')
		.replace(/=+$/, '');
}
async function digest(value: string) {
	return encode(
		new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)))
	);
}
function randomSecret() {
	return encode(crypto.getRandomValues(new Uint8Array(32)));
}

// The random cookie supplies the encryption key. D1 alone can't recover a token.
function sessionKey(secret: string) {
	return crypto.subtle.importKey(
		'jwk',
		{ kty: 'oct', k: secret },
		'AES-GCM',
		false,
		['encrypt', 'decrypt']
	);
}
function lichess(path: string, init: RequestInit) {
	const headers = new Headers(init.headers);
	headers.set('User-Agent', client + '/1.0');
	return fetch('https://lichess.org' + path, {
		...init,
		headers,
		redirect: 'manual'
	});
}
function failure(upstream: Response) {
	const response = reply({}, upstream.status === 429 ? 429 : 502);
	const retry = upstream.headers.get('Retry-After');
	if (retry) response.headers.set('Retry-After', retry);
	return response;
}

async function login(request: Request, db: D1Database, oldId: string) {
	const {
		code,
		state,
		redirect
	}: { code?: string; state?: string; redirect: string } = await request.json();
	const origin = new URL(request.url).origin;
	if (
		redirect !== origin + '/' &&
		!/^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/.test(redirect)
	)
		return reply({}, 400);
	const params = { client_id: client, redirect_uri: redirect };
	if (code === undefined) {
		const verifier = randomSecret();
		const nonce = crypto.randomUUID();
		const query = new URLSearchParams({
			...params,
			state: nonce,
			scope: 'puzzle:read puzzle:write',
			response_type: 'code',
			code_challenge_method: 'S256',
			code_challenge: await digest(verifier)
		});
		return setCookie(
			reply({ url: 'https://lichess.org/oauth?' + query }),
			flowName,
			nonce + '.' + verifier,
			600
		);
	}
	const [nonce, verifier] = cookie(request, flowName)?.split('.') ?? [];
	if (!code || !verifier || !state || state !== nonce) return reply({}, 400);
	const exchange = await lichess('/api/token', {
		method: 'POST',
		body: new URLSearchParams({
			...params,
			grant_type: 'authorization_code',
			code,
			code_verifier: verifier
		})
	});
	if (!exchange.ok) return failure(exchange);
	const {
		access_token: token,
		scope,
		expires_in
	}: {
		access_token: string;
		scope?: string;
		expires_in?: number;
	} = await exchange.json();
	if (!token) return reply({}, 502);
	const profile = await lichess('/api/account', {
		headers: { Authorization: 'Bearer ' + token }
	});
	if (!profile.ok) return failure(profile);
	const { id: account }: { id: string } = await profile.json();
	if (!account || typeof account !== 'string') return reply({}, 502);
	const canWrite =
		scope === undefined || scope.split(' ').includes('puzzle:write');
	const seconds = Math.min(lifetime, expires_in ?? lifetime);
	const secret = randomSecret();
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const encrypted = await crypto.subtle.encrypt(
		{ name: 'AES-GCM', iv, additionalData: encoder.encode(account) },
		await sessionKey(secret),
		encoder.encode(token)
	);
	await db.batch([
		db
			.prepare('DELETE FROM sessions WHERE expires <= ? OR id = ?')
			.bind(Date.now(), oldId),
		db
			.prepare(
				'INSERT INTO sessions(id,token,iv,account,can_write,expires) VALUES(?,?,?,?,?,?)'
			)
			.bind(
				await digest(secret),
				encrypted,
				iv.buffer,
				account,
				Number(canWrite),
				Date.now() + seconds * 1000
			)
	]);
	const response = setCookie(reply({ account, canWrite }), flowName, '', 0);
	return setCookie(response, sessionName, secret, seconds);
}

interface Session {
	account: string;
	can_write: number;
	token: number[];
	iv: number[];
}

async function handle(request: Request, db: D1Database) {
	const url = new URL(request.url);
	const path = url.pathname;
	const method = request.method;
	// Require a non-simple request and never grant cross-origin preflights.
	if (
		request.headers.get('X-Chess-App') !== '1' ||
		(request.headers.has('Origin') &&
			request.headers.get('Origin') !== url.origin)
	)
		return reply({}, 403);
	const secret = cookie(request, sessionName);
	const id = secret ? await digest(secret) : '';
	if (path === '/api/login' && method === 'POST') return login(request, db, id);
	async function logout(status: number) {
		if (id) await db.prepare('DELETE FROM sessions WHERE id=?').bind(id).run();
		return setCookie(reply({}, status), sessionName, '', 0);
	}
	if (path === '/api/session' && method === 'DELETE') return logout(200);
	const session =
		secret &&
		(await db
			.prepare(
				'SELECT account,can_write,token,iv FROM sessions WHERE id=? AND expires>?'
			)
			.bind(id, Date.now())
			.first<Session>());
	if (path === '/api/session' && method === 'GET')
		return reply(
			session
				? { account: session.account, canWrite: !!session.can_write }
				: null
		);
	if (!secret || !session) return reply({}, 401);
	const { account } = session;
	if (request.headers.get('X-Chess-Account') !== account) return reply({}, 401);
	if (path === '/api/deck') {
		if (method === 'GET') return read(db, account);
		if (method === 'PATCH') return write(db, account, request);
		return reply({}, 405);
	}
	const batch =
		/^\/api\/puzzle\/batch\/[a-zA-Z0-9]+$/.test(path) &&
		['GET', 'POST'].includes(method);
	if (!batch) return reply({}, 404);
	if (method === 'POST' && !session.can_write) return reply({}, 403);
	const plaintext = await crypto.subtle.decrypt(
		{
			name: 'AES-GCM',
			iv: new Uint8Array(session.iv),
			additionalData: encoder.encode(account)
		},
		await sessionKey(secret),
		new Uint8Array(session.token)
	);
	const upstream = await lichess(path + url.search, {
		method,
		headers: {
			Authorization: 'Bearer ' + new TextDecoder().decode(plaintext),
			Accept: 'application/json',
			'Content-Type': 'application/json'
		},
		body: method === 'POST' ? request.body : undefined
	});
	if ([401, 403].includes(upstream.status)) return logout(401);
	if (!upstream.ok) return failure(upstream);
	return new Response(upstream.body, {
		headers: {
			'Content-Type': 'application/json',
			'Cache-Control': 'private, no-store'
		}
	});
}

export default {
	async fetch(request: Request, { DB }: { DB: D1Database }) {
		try {
			return await handle(request, DB);
		} catch {
			return reply(
				{ error: 'Could not reach the chess service. Try again.' },
				503
			);
		}
	}
};
