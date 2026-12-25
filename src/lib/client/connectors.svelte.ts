import type { Connector, ConnectorSpec, Sample } from '#lib/core/connector.ts';

import { request } from './api.ts';
import { refetcher } from './refetch.ts';

/** The account's connected services, as the server last told them; null before it did. */
class Connectors {
	public list = $state.raw<Connector[] | null>(null);

	public readonly load = refetcher(() =>
		request<{ connectors: Connector[] }>('/api/connectors').then(
			(answer) => void (this.list = answer.connectors),
			() => {}
		)
	);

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

	/** Takes back a removal; the server drops the key once it no longer can be. */
	public async restore(id: string): Promise<void> {
		await request(`/api/connectors/${id}`, { method: 'PATCH', body: { restore: true } });
		await this.load();
	}

	/** Whether the server's own list no longer has it. */
	public removed(id: string): boolean {
		return this.list !== null && this.find(id) === undefined;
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
