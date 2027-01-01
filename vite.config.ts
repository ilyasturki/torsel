import node from '@sveltejs/adapter-node';
import staticAdapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { execFileSync } from 'node:child_process';
import { defineConfig } from 'vite';

import pkg from './package.json' with { type: 'json' };
import { imageWorker } from './scripts/image-worker-plugin.ts';
import { sqlWorker } from './scripts/sql-worker-plugin.ts';

const isAppBuild = process.env.BUILD_TARGET === 'app';

const adapter = isAppBuild
	? staticAdapter({ pages: 'build/app', assets: 'build/app', fallback: 'index.html' })
	: node({ out: 'build/server' });

// A build from a checkout; the nix package and the release pass theirs, having no `.git`.
function revision(): string | undefined {
	try {
		return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore']
		}).trim();
	} catch {
		return undefined;
	}
}

export default defineConfig({
	// Both targets' dev servers run side by side in the e2e suite, and a shared dependency cache has them clobber each other.
	cacheDir: isAppBuild ? 'node_modules/.vite-app' : undefined,
	define: {
		'import.meta.env.APP_BUILD': JSON.stringify(isAppBuild),
		'import.meta.env.DEFAULT_SERVER': JSON.stringify(process.env.DEFAULT_SERVER ?? ''),
		'import.meta.env.APP_VERSION': JSON.stringify(pkg.version),
		'import.meta.env.BUILD_VERSION': JSON.stringify(
			process.env.BUILD_VERSION || revision() || pkg.version
		)
	},
	build: {
		// The CSP refuses a font inlined as a `data:` URL.
		assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined)
	},
	optimizeDeps: {
		exclude: ['@sqlite.org/sqlite-wasm']
	},
	plugins: [
		sqlWorker(),
		imageWorker(),
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/u).includes('node_modules') ? undefined : true
			},
			adapter,
			// `crossSiteForm` in handle.ts redoes this check, sparing the OAuth endpoints that servers post forms to.
			csrf: { trustedOrigins: ['*'] },
			// Registered from /app's layout: the landing must not pay for the precache.
			serviceWorker: { register: false },
			// Not on the app build: its meta tag would pin connect-src to the webview, away from the chosen server.
			...(isAppBuild
				? {}
				: {
						// The worker answers every address under /app with one cached page, so its asset URLs can't depend on the address.
						paths: { relative: false },
						csp: {
							mode: 'auto',
							directives: {
								'default-src': ['self'],
								'script-src': ['self', 'wasm-unsafe-eval', 'https://analytics.ilyasturki.com'],
								'style-src': ['self', 'unsafe-inline'],
								'img-src': ['self', 'data:', 'blob:'],
								'connect-src': ['self', 'https://analytics.ilyasturki.com'],
								'object-src': ['none'],
								'base-uri': ['self'],
								'form-action': ['self'],
								'frame-ancestors': ['none']
							}
						}
					})
		})
	]
});
