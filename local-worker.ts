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
					outboundService: (req) => {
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
	const schema = readFileSync('migrations/0001_decks.sql', 'utf8');
	if (
		!(await db
			.prepare("SELECT 1 FROM sqlite_master WHERE name='decks'")
			.first())
	) {
		await db.batch(
			schema
				.split(';')
				.filter((s) => s.trim())
				.map((s) => db.prepare(s))
		);
	}
	return mf;
}

export async function mountWorker(server: ViteDevServer | PreviewServer) {
	const mf = await localWorker(process.env.CHESS_E2E === '1');
	server.httpServer?.once('close', () => void mf.dispose());
	server.middlewares.use(async (req, res, next) => {
		if (req.url?.split('?')[0] !== '/api/deck') return next();
		try {
			const request = await getRequest({
				request: req,
				base: 'http://localhost'
			});
			const response = await mf.dispatchFetch(request.url, {
				method: request.method,
				headers: Object.fromEntries(request.headers),
				body: request.body ? await request.text() : undefined
			});
			await setResponse(
				res,
				new Response(await response.text(), {
					status: response.status,
					headers: Object.fromEntries(response.headers)
				})
			);
		} catch (error) {
			next(error);
		}
	});
}
