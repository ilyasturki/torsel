import { currentScreen } from './events.ts';
import { scrubbed, type Payload } from './scrub.ts';
import { SITE_ORIGIN, UMAMI_WEBSITE_ID } from '#lib/site/site.ts';

const ANALYTICS_ORIGIN = 'https://analytics.ilyasturki.com';

const scrub = (_type: string, payload: Payload): Payload =>
	scrubbed(payload, currentScreen(), location.origin);

// `data-domains`: a build served from any other host, a self-hosted one included, sends nothing.
export function loadAnalytics(): void {
	if (import.meta.env.APP_BUILD || import.meta.env.DEV) {
		return;
	}

	Object.assign(window, { torselScrub: scrub });

	const script = document.createElement('script');
	script.src = `${ANALYTICS_ORIGIN}/script.js`;
	script.defer = true;
	script.dataset.websiteId = UMAMI_WEBSITE_ID;
	script.dataset.beforeSend = 'torselScrub';
	script.dataset.domains = new URL(SITE_ORIGIN).hostname;
	document.head.append(script);
}
