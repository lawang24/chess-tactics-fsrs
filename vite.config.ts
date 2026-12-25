import { mountWorker } from './local-worker';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [
		!process.env.VITEST && {
			name: 'local-deck-api',
			configureServer: mountWorker,
			configurePreviewServer: mountWorker
		},
		sveltekit()
	],
	test: {
		include: ['src/**/*.{test,spec}.{js,ts}']
	}
});
