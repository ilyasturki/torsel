<script lang="ts">
	import { afterNavigate, replaceState } from '$app/navigation';
	import { page } from '$app/state';

	import { app } from '#lib/client/app.svelte.ts';
	import { DEFAULT_SERVER, apiBase } from '#lib/client/api.ts';
	import { checkAvailability } from '#lib/client/assistant.svelte.ts';
	import type { ConnectedApp, PublicToken } from '#lib/client/auth.ts';
	import { authConfig, listConnectedApps, listTokens, setLinkMode } from '#lib/client/auth.ts';
	import { refusedOffline } from '#lib/client/events.ts';
	import { SETTINGS } from '#lib/client/nav.ts';
	import { reach } from '#lib/client/reach.ts';
	import { me } from '#lib/client/session.svelte.ts';
	import { downloadBackup } from '#lib/client/shell.svelte.ts';
	import { EMAIL, eraseDevice, sync } from '#lib/client/sync.svelte.ts';
	import type { LinkMode } from '#lib/core/links.ts';
	import { signInPath } from '#lib/core/return-path.ts';
	import { common } from '#lib/i18n/common.ts';
	import { settings as words } from '#lib/i18n/settings.ts';
	import { shell as shellWords } from '#lib/i18n/shell.ts';
	import Button from '#lib/ui/Button.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import Radios from '#lib/ui/Radios.svelte';
	import { linkButton } from '#lib/ui/styles.ts';
	import AppsSheet, { APP_NAMES, isAppTab, tabOf, type AppTab } from '#lib/views/AppsSheet.svelte';
	import Connections from '#lib/views/Connections.svelte';
	import LeaveDialog from '#lib/views/LeaveDialog.svelte';
	import RecentlyDeleted from '#lib/views/RecentlyDeleted.svelte';
	import ServerForm from '#lib/views/ServerForm.svelte';
	import SettingRow from '#lib/views/SettingRow.svelte';
	import SignOutButton from '#lib/views/SignOutButton.svelte';

	const REACHABLE = 'reachable';

	let base = $state(apiBase());
	let changingServer = $state(false);
	let erasing = $state(false);
	let tab = $state<AppTab | null>(null);
	let tokens = $state<PublicToken[]>([]);
	let apps = $state<ConnectedApp[]>([]);
	let oauth = $state(false);
	let reachable = $state<boolean>();
	let savingLinks = $state(false);
	let linksProblem = $state('');
	let offline = $state(false);
	let remembered = $state<string>();
	void app.meta<string>(EMAIL).then((email) => (remembered = email));
	void app.meta<boolean>(REACHABLE).then((known) => (reachable ??= known));

	// The stable address of an app's tab: opened, then dropped so Back doesn't reopen the sheet.
	afterNavigate(() => {
		const asked = page.url.searchParams.get('app');
		if (!isAppTab(asked)) return;
		tab = asked;
		replaceState(SETTINGS, {});
	});

	// Unasked or unanswered, the server leaves the device its own word on who is signed in.
	const unanswered = $derived(
		me.account === undefined && (sync.status === 'offline' || sync.status === 'error')
	);
	const email = $derived(me.account?.email ?? (unanswered ? remembered : undefined));
	const needsServer = $derived(!me.account || offline);
	const unreached = $derived(sync.status === 'error' ? words.serverUnreachable : common.offline);

	// The installed app's own version: the bundle's doesn't move with a release.
	let version = $state(import.meta.env.APP_VERSION);
	if (import.meta.env.APP_BUILD) {
		void import('@capacitor/app')
			.then(({ App }) => App.getInfo())
			.then((info) => (version = info.version))
			.catch(() => undefined);
	}

	$effect(() => {
		if (!me.account) return;
		return reach(
			() => Promise.all([listTokens(), listConnectedApps(), authConfig()]),
			([all, granted, config]) => {
				offline = false;
				tokens = all.filter((token) => token.kind === 'api');
				apps = granted;
				oauth = config.oauth;
				reachable = config.reachable ?? false;
				void app.setMeta(REACHABLE, reachable);
			},
			(lost) => {
				offline = lost;
			},
			'sign_in'
		);
	});

	async function saveLinks(mode: LinkMode): Promise<void> {
		const account = me.account;
		if (!account || account.links === mode) return;
		const before = account.links;
		linksProblem = '';
		savingLinks = true;
		account.links = mode;
		try {
			await setLinkMode(mode);
		} catch (error) {
			account.links = before;
			refusedOffline('sign_in', error);
			linksProblem = words.linksFailed;
		} finally {
			savingLinks = false;
		}
	}

	const LINKS: { value: LinkMode; label: string }[] = [
		{ value: 'auto', label: words.askInDoubt },
		{ value: 'ask', label: words.alwaysAsk }
	];

	const connected = $derived(
		[...new Set(apps.map(tabOf))].flatMap((id) => (id === 'other' ? [] : [APP_NAMES[id]]))
	);

	// A former address hands out the new one: it is the one that will go on answering.
	const server = $derived(sync.movedTo ?? base ?? DEFAULT_SERVER);
</script>

<div class="flex flex-col">
	{#if email !== undefined}
		<SettingRow name={words.account}>
			{#snippet value()}{email}{/snippet}
			{#if base}<SignOutButton />{/if}
		</SettingRow>
	{:else if base && me.account === null}
		<SettingRow name={words.account}>
			{#snippet value()}{words.noAccount}{/snippet}
			<a class={linkButton} href={signInPath(SETTINGS)}>{words.signIn}</a>
		</SettingRow>
	{:else if base && me.asked}
		<SettingRow name={words.account}>
			<span class="text-ink-3">{unreached}</span>
		</SettingRow>
	{/if}

	{#if email !== undefined}
		<SettingRow name={reachable === false ? words.tokens : words.apps}>
			{#snippet value()}
				{#if reachable !== false}
					{#if connected.length > 0}
						<span class="inline-flex items-center gap-2">
							<Icon name="check" class="size-4 shrink-0 text-added-ink" />{connected.join(', ')}
						</span>
					{:else}
						{Object.values(APP_NAMES).join(', ')}
					{/if}
				{/if}
			{/snippet}
			{#if needsServer}
				<span class="text-ink-3">{unreached}</span>
			{:else}
				<Button onclick={() => (tab = 'claude')}>
					{reachable === false ? words.manage : shellWords.connect}
				</Button>
			{/if}
		</SettingRow>

		<SettingRow name={words.services} tall>
			{#if needsServer}
				<p class="text-ink-3 sm:py-1.5">{unreached}</p>
			{:else}
				<div class="flex max-w-xl flex-col gap-2"><Connections /></div>
			{/if}
		</SettingRow>

		{#if needsServer || me.account?.links !== undefined}
			<SettingRow name={words.links} tall>
				{#if needsServer}
					<p class="text-ink-3 sm:py-1.5">{unreached}</p>
				{:else}
					<Radios
						class="flex-col sm:flex-row sm:justify-end sm:gap-7"
						label={words.links}
						options={LINKS}
						value={me.account?.links}
						disabled={savingLinks}
						onpick={(mode) => void saveLinks(mode)}
					/>
					{#if linksProblem}<p role="alert">{linksProblem}</p>{/if}
				{/if}
			</SettingRow>
		{/if}
	{/if}

	<RecentlyDeleted />

	<SettingRow name={words.data}>
		<Button onclick={downloadBackup}>{words.download}</Button>
	</SettingRow>

	{#if me.account === null}
		<SettingRow name={words.thisDevice}>
			<Button variant="danger" onclick={() => (erasing = true)}>{words.eraseForGood}</Button>
		</SettingRow>
	{/if}

	{#if import.meta.env.APP_BUILD}
		{#if base && !changingServer}
			<SettingRow name={words.server}>
				{#snippet value()}{base}{/snippet}
				<Button onclick={() => (changingServer = true)}>{words.change}</Button>
			</SettingRow>
		{:else}
			<SettingRow name={words.server} tall>
				<div class="flex max-w-xl flex-col gap-3">
					<ServerForm
						onconnected={(address) => {
							base = address;
							changingServer = false;
							void checkAvailability();
						}}
					/>
				</div>
			</SettingRow>
		{/if}
		<p class="px-gutter py-3 text-sm text-ink-3">Torsel {version}</p>
	{/if}
</div>

<LeaveDialog
	bind:open={erasing}
	title={shellWords.eraseTitle}
	confirm={words.eraseForGood}
	erases
	onconfirm={() => void eraseDevice()}
/>

{#if email !== undefined}
	<AppsSheet
		bind:tab
		bind:tokens
		bind:apps
		{server}
		docs="{base ?? DEFAULT_SERVER}/docs/api"
		{oauth}
		reachable={reachable !== false}
		unreached={needsServer ? unreached : null}
	/>
{/if}
