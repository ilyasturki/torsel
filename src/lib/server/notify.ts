// The ntfy-relay contract (infra-apps): one stdout line, `NOTIFY ` then compact JSON.
export function notify(title: string, message: string, tags: string[] = []): void {
	console.log(`NOTIFY ${JSON.stringify({ title, message, tags })}`);
}
