import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
	worker: {
		name: 'chessanki',
		domains: ['chessanki.app'],
		workersDev: true,
		compatibilityDate: '2026-12-17',
		entrypoint: './src/worker.ts',
		env: { DB: bindings.d1({ id: '6c6c2ff7-3c0b-4d24-a3c4-3a6d3b8d92f1' }) }
	}
});
