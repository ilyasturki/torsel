import type { Connector, ConnectorSpec, Sample } from '#lib/core/connector.ts';

import { request } from './api.ts';

/** The account's connected services, as the server last told them; null before it did. */
class Connectors {
	public list = $state.raw<Connector[] | null>(null);
	private asking: Promise<void> | null = null;

	public load(): Promise<void> {
		this.asking ??= request<{ connectors: Connector[] }>('/api/connectors')
			.then(
				(answer) => void (this.list = answer.connectors),
				() => {}
			)
			.finally(() => (this.asking = null));
		return this.asking;
	}

	public find(id: string): Connector | undefined {
		return this.list?.find((one) => one.id === id);
	}

	private put(connector: Connector): void {
		const others = this.list ?? [];
		this.list = others.some((one) => one.id === connector.id)
			? others.map((one) => (one.id === connector.id ? connector : one))
			: [...others, connector];
	}

	public async save(
		id: string | null,
		body: { spec: ConnectorSpec; secret: string | null; example: string | null }
	): Promise<void> {
		const answer = await request<{ connector: Connector }>(
			id === null ? '/api/connectors' : `/api/connectors/${id}`,
			{ method: id === null ? 'POST' : 'PATCH', body }
		);
		this.put(answer.connector);
	}

	public async approve(id: string, version: number, secret: string | null): Promise<void> {
		const answer = await request<{ connector: Connector }>(`/api/connectors/${id}`, {
			method: 'PATCH',
			body: { approve: version, secret }
		});
		this.put(answer.connector);
	}

	public async remove(id: string): Promise<void> {
		await request(`/api/connectors/${id}`, { method: 'DELETE' });
		this.list = (this.list ?? []).filter((one) => one.id !== id);
	}
}

export function trySpec(
	spec: ConnectorSpec,
	q: string,
	given: { id?: string; secret?: string | null }
): Promise<{ results: Sample[]; paths: string[] }> {
	return request('/api/connectors/try', { method: 'POST', body: { spec, q, ...given } });
}

export const connectors = new Connectors();
