export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function jsonObject(
	source: Request | Response
): Promise<Record<string, unknown> | undefined> {
	try {
		const parsed: unknown = await source.json();
		return isRecord(parsed) ? parsed : undefined;
	} catch (error) {
		// The server's body limit, thrown by the read itself.
		if (error instanceof Error && 'status' in error && error.status === 413) throw error;
		return undefined;
	}
}
