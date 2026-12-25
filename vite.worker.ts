import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';

// SvelteKit already emitted the entire client, including index.html.
export default defineConfig({
	publicDir: 'build',
	plugins: [cloudflare()]
});
