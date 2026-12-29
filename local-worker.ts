import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { getRequest, setResponse } from '@sveltejs/kit/node';
import type { ViteDevServer, PreviewServer } from 'vite';
import type { V4MiniflareOptions } from 'miniflare';

export async function localWorker(test = false) {
	const { Miniflare, Response, convertV4MiniflareOptions } =
		await import('miniflare');
	const options: V4MiniflareOptions = {
		modules: true,
		script: stripTypeScriptTypes(readFileSync('src/worker.ts', 'utf8')),
		compatibilityDate: '2026-12-17',
		d1Databases: ['DB'],
		d1Persist: test ? false : '.cloudflare/local-d1',
		...(test
			? {
					outboundService: async (req) => {
						if (req.url === 'https://lichess.org/api/token') {
							const params = new URLSearchParams(await req.text());
							if (!params.get('code_verifier'))
								return new Response(null, { status: 400 });
							return Response.json({
								access_token: 'mock-' + params.get('code'),
								scope: 'puzzle:read puzzle:write'
							});
						}
						if (
							req.headers.get('Authorization')?.startsWith('Bearer mock-') &&
							req.url.startsWith('https://lichess.org/api/puzzle/')
						) {
							if (req.headers.get('Authorization') === 'Bearer mock-revoked')
								return new Response(null, { status: 401 });
							if (req.method === 'POST' && req.url.includes('/batch/')) {
								const { solutions }: { solutions: unknown[] } = JSON.parse(
									await req.text()
								);
								return Response.json({ rounds: solutions });
							}
							return new Response('');
						}

						const token = req.headers
							.get('Authorization')
							?.match(/^Bearer mock-([\w-]+)$/);
						return token && req.url === 'https://lichess.org/api/account'
							? Response.json({ id: token[1] })
							: new Response(null, { status: 401 });
					}
				}
			: {})
	};
	const mf = new Miniflare(convertV4MiniflareOptions(options));
	const db = await mf.getD1Database('DB');
	for (const [file, table] of [
		['0001_decks', 'decks'],
		['0002_sessions', 'sessions']
	]) {
		const schema = readFileSync('migrations/' + file + '.sql', 'utf8');
		if (
			!(await db
				.prepare('SELECT 1 FROM sqlite_master WHERE name=?')
				.bind(table)
				.first())
		) {
			await db.batch(
				schema
					.split(';')
					.filter((s) => s.trim())
					.map((s) => db.prepare(s))
			);
		}
	}
	for (const [file, column] of [
		['0003_review_limit', 'review_limit'],
		['0004_training_settings', 'training_settings']
	]) {
		if (
			!(await db
				.prepare("SELECT 1 FROM pragma_table_info('decks') WHERE name=?")
				.bind(column)
				.first())
		) {
			await db
				.prepare(readFileSync('migrations/' + file + '.sql', 'utf8'))
				.run();
		}
	}
	return mf;
}

export async function mountWorker(server: ViteDevServer | PreviewServer) {
	const test = process.env.CHESS_E2E === '1';
	const mf =
		test || process.env.CHESS_LOCAL_DB === '1' ? await localWorker(test) : null;
	if (mf) server.httpServer?.once('close', () => void mf.dispose());
	else
		server.config.logger.info(
			'Deck API: https://chessanki.app (production reads and writes)'
		);
	server.middlewares.use(async (req, res, next) => {
		if (!req.url?.startsWith('/api/')) return next();
		try {
			const base = 'http://' + req.headers.host;
			const request = await getRequest({ request: req, base });
			const origin = request.headers.get('origin');
			if (
				(origin && origin !== base) ||
				request.headers.get('x-chess-app') !== '1'
			) {
				res.writeHead(403).end();
				return;
			}
			const headers = new Headers();
			for (const name of ['content-type', 'x-chess-app', 'x-chess-account']) {
				const value = request.headers.get(name);
				if (value) headers.set(name, value);
			}
			// Forward only this app's two cookies to the fixed production origin.
			const cookies = request.headers
				.get('cookie')
				?.split(';')
				.map((s) => s.trim())
				.filter((s) => /^__Host-chess-(flow|session)=/.test(s));
			if (cookies?.length) headers.set('Cookie', cookies.join('; '));
			const init = {
				method: request.method,
				headers: Object.fromEntries(headers),
				body: request.body ? await request.text() : undefined
			};
			const response = mf
				? await mf.dispatchFetch(request.url, init)
				: await fetch('https://chessanki.app' + req.url, {
						...init,
						redirect: 'error'
					});
			const outgoing = new Headers({ 'Cache-Control': 'private, no-store' });
			for (const name of ['content-type', 'retry-after']) {
				const value = response.headers.get(name);
				if (value) outgoing.set(name, value);
			}
			for (const value of response.headers.getSetCookie()) {
				if (/^__Host-chess-(flow|session)=/.test(value))
					outgoing.append('Set-Cookie', value);
			}
			await setResponse(
				res,
				new Response(await response.text(), {
					status: response.status,
					headers: outgoing
				})
			);
		} catch (error) {
			next(error);
		}
	});
}
