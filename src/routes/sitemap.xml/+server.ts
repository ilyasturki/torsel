import { sitemapXml } from '#lib/site/seo.ts';

// Never prerendered: a static file would skip the redirect off an older address.
export const prerender = false;

export function GET(): Response {
	return new Response(sitemapXml(), { headers: { 'content-type': 'application/xml' } });
}
