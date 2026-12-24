import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export type UmamiHit = { userAgent: string; body: string };

/** Stands in for Umami: takes `POST /api/send`, and `GET /__hits?account=<id>` lists the bodies whose data names that account. */
export function startUmami(): Promise<{ url: string; close(): void }> {
	const hits: UmamiHit[] = [];
	const server = createServer((request, response) => {
		const url = new URL(request.url ?? '/', 'http://umami');
		if (url.pathname === '/api/send' && request.method === 'POST') {
			let body = '';
			request.on('data', (chunk) => (body += String(chunk)));
			request.on('end', () => {
				hits.push({ userAgent: request.headers['user-agent'] ?? '', body });
				response.writeHead(200, { 'content-type': 'application/json' });
				response.end('{}');
			});
			return;
		}
		if (url.pathname === '/__hits') {
			const account = url.searchParams.get('account') ?? '';
			const mine = hits.filter(({ body }) => {
				const data = (JSON.parse(body) as { payload?: { data?: { accountId?: string } } }).payload
					?.data;
				return data?.accountId === account;
			});
			response.writeHead(200, { 'content-type': 'application/json' });
			response.end(JSON.stringify(mine));
			return;
		}
		response.writeHead(404);
		response.end();
	});
	server.keepAliveTimeout = 0;
	return new Promise((resolve) => {
		server.listen(0, '127.0.0.1', () => {
			resolve({
				url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
				close: () => server.close()
			});
		});
	});
}
