<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { countOutbox, outbox } from '#lib/client/images.svelte.ts';
	import { signOut, syncNow } from '#lib/client/sync.svelte.ts';
	import { showToast } from '#lib/client/toast.svelte.ts';
	import { settings as words } from '#lib/i18n/settings.ts';
	import { shell as shellWords } from '#lib/i18n/shell.ts';
	import Button from '#lib/ui/Button.svelte';
	import LeaveDialog from './LeaveDialog.svelte';

	let { label = words.signOut }: { label?: string } = $props();

	let asking = $state(false);

	async function ask(): Promise<void> {
		// A sync that fails leaves the changes counted below: it must not block signing out.
		await syncNow().catch((error: unknown) => console.warn('no sync before sign-out:', error));
		await countOutbox();
		if (app.pending + outbox.waiting > 0) asking = true;
		else await leave();
	}

	async function leave(): Promise<void> {
		asking = false;
		showToast((await signOut()) ? words.signedOut : words.stillSignedIn);
	}
</script>

<Button onclick={() => void ask()}>{label}</Button>
<LeaveDialog
	bind:open={asking}
	title={shellWords.signOutTitle}
	confirm={words.signOut}
	erases={false}
	onconfirm={() => void leave()}
/>
