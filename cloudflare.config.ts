import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
	worker: {
		name: 'chess-tactics-fsrs',
		compatibilityDate: '2026-12-17',
		entrypoint: './src/worker.ts',
		env: { DB: bindings.d1({ name: 'chess-tactics-fsrs' }) }
	}
});
