import { robotsTxt } from '#lib/site/seo.ts';

// Never prerendered: a static file would skip the redirect off an older address.
export const prerender = false;

export function GET(): Response {
	return new Response(robotsTxt(), { headers: { 'content-type': 'text/plain; charset=utf-8' } });
}
