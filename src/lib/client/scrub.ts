export type Payload = { url?: string; referrer?: string; title?: string };

const TABLE_SCREENS = new Set<string>(['form', 'grid', 'list', 'chart']);

/** An app or published address holds a table's name or a token: only the screen's kind is sent. */
export function screenPath(pathname: string, screen: string): string | null {
	const [, first, second] = pathname.split('/');
	if (first === 'v') return '/v';
	if (first === 'oauth') return '/oauth';
	if (first !== 'app') return null;
	if (second === undefined || second === '') return '/app';
	if (second === 't') return `/app/${TABLE_SCREENS.has(screen) ? screen : 'table'}`;
	return ['settings', 'login', 'authorize', 'invitation'].includes(second)
		? `/app/${second}`
		: '/app/other';
}

export function scrubbed(payload: Payload, screen: string, origin: string): Payload {
	const address = new URL(payload.url ?? '/', origin);
	const path = screenPath(address.pathname, screen);
	const out = path === null ? { ...payload } : { ...payload, url: path, title: path };
	if (out.referrer) {
		const from = new URL(out.referrer, origin);
		const hidden = screenPath(from.pathname, 'table');
		if (hidden !== null && from.origin === origin) out.referrer = hidden;
	}
	return out;
}
