const WEBSITE_ID = '5835393c-f7c8-4233-9adc-7a69a5205b2a';
const ANALYTICS_ORIGIN = 'https://analytics.ilyasturki.com';

// `data-domains`: a build served from any other host, a self-hosted one included, sends nothing.
export function loadAnalytics(): void {
	if (import.meta.env.APP_BUILD || import.meta.env.DEV) {
		return;
	}

	const script = document.createElement('script');
	script.src = `${ANALYTICS_ORIGIN}/script.js`;
	script.defer = true;
	script.dataset.websiteId = WEBSITE_ID;
	script.dataset.domains = 'torsel.ilyasturki.com';
	document.head.append(script);
}
