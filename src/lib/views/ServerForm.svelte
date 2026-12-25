<script lang="ts">
	import { ApiError, DEFAULT_SERVER, apiBase, checkServer, setApiBase } from '#lib/client/api.ts';
	import { app } from '#lib/client/app.svelte.ts';
	import { me } from '#lib/client/session.svelte.ts';
	import { shell as words } from '#lib/i18n/shell.ts';
	import Input from '#lib/ui/Input.svelte';
	import Button from '#lib/ui/Button.svelte';

	let { onconnected }: { onconnected: (address: string) => void } = $props();

	let server = $state(apiBase() ?? DEFAULT_SERVER);
	let problem = $state('');

	async function connect(): Promise<void> {
		problem = '';
		const address = server.trim().replace(/\/+$/u, '');
		try {
			await checkServer(address);
			// The reload a switch may take would lose what only this tab's memory holds.
			if (app.saveFailed) {
				problem = words.notSaved;
			} else if (setApiBase(address)) {
				// What this page holds is the other server's account: nothing more of it is sent.
				me.account = null;
				location.reload();
			} else {
				onconnected(address);
			}
		} catch (error) {
			problem = error instanceof ApiError ? error.message : words.badAddress;
		}
	}
</script>

<form
	class="flex gap-2"
	onsubmit={(event) => {
		event.preventDefault();
		void connect();
	}}
>
	<Input
		bind:value={server}
		inputmode="url"
		placeholder="https://torsel.example.com"
		aria-label={words.serverAddress}
	/>
	<Button type="submit">{words.connect}</Button>
</form>
{#if problem}<p role="alert">{problem}</p>{/if}
