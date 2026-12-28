<script lang="ts" module>
	import type { ConnectedApp } from '#lib/client/auth.ts';
	import type { BrandName } from '#lib/ui/Brand.svelte';

	export const APP_NAMES: Record<BrandName, string> = {
		claude: 'Claude',
		chatgpt: 'ChatGPT',
		gemini: 'Gemini'
	};

	export type AppTab = BrandName | 'other';

	export const isAppTab = (value: string | null): value is AppTab =>
		value === 'other' || (value !== null && Object.hasOwn(APP_NAMES, value));

	// An app names itself; Claude Code is set up by hand, beside the other command lines.
	export function tabOf({ clientName, clientHost }: ConnectedApp): AppTab {
		const named = `${clientName} ${clientHost ?? ''}`;
		if (/claude code/iu.test(named)) return 'other';
		if (/claude|anthropic/iu.test(named)) return 'claude';
		if (/chatgpt|openai/iu.test(named)) return 'chatgpt';
		return /gemini|google/iu.test(named) ? 'gemini' : 'other';
	}
</script>

<script lang="ts">
	import { DEFAULT_SERVER, apiBase } from '#lib/client/api.ts';
	import type { PublicToken } from '#lib/client/auth.ts';
	import {
		authConfig,
		createToken,
		disconnectApp,
		listConnectedApps,
		listTokens,
		revokeToken
	} from '#lib/client/auth.ts';
	import { refusedOffline } from '#lib/client/events.ts';
	import { formatDate } from '#lib/client/format.ts';
	import { reach } from '#lib/client/reach.ts';
	import { sync } from '#lib/client/sync.svelte.ts';
	import { showToast } from '#lib/client/toast.svelte.ts';
	import { common } from '#lib/i18n/common.ts';
	import Rich from '#lib/i18n/Rich.svelte';
	import { settings as words } from '#lib/i18n/settings.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import Input from '#lib/ui/Input.svelte';
	import { wide } from '#lib/ui/media.svelte.ts';
	import Segmented from '#lib/ui/Segmented.svelte';
	import Select, { type Option } from '#lib/ui/Select.svelte';

	let {
		tab = $bindable(),
		apps = $bindable([]),
		reachable = true
	}: {
		/** The one shown; null while the sheet is closed. */
		tab: AppTab | null;
		apps?: ConnectedApp[];
		/** False leaves only what works without a public address. */
		reachable?: boolean;
	} = $props();

	let tokens = $state<PublicToken[]>([]);
	let oauth = $state(false);
	let offline = $state(false);
	const opened = $derived(tab !== null);
	let label = $state('');
	let access = $state<PublicToken['access']>('write');
	let lifetime = $state('never');
	let minting = $state(false);
	let minted = $state<string | null>(null);
	let tokenProblem = $state('');
	let appProblem = $state('');

	const shown = $derived(reachable ? tab : tab === null ? null : 'other');
	const connected = $derived(apps.filter((app) => !reachable || tabOf(app) === shown));

	const base = $derived(opened ? (apiBase() ?? DEFAULT_SERVER) : '');
	// A former address hands out the new one: it is the one that will go on answering.
	const server = $derived(sync.movedTo ?? base);
	const mcpUrl = $derived(`${server}/api/mcp`);
	const apiUrl = $derived(`${server}/api/v1`);
	const addCommand = $derived(`claude mcp add --transport http torsel ${mcpUrl}`);
	const claudeLink = $derived(
		`https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Torsel&connectorUrl=${encodeURIComponent(mcpUrl)}`
	);

	const ACCESS: Option<PublicToken['access']>[] = [
		{ value: 'write', label: words.readWrite },
		{ value: 'read', label: words.readOnly }
	];
	const LIFETIMES: Option[] = [
		{ value: 'never', label: words.noExpiry },
		{ value: '30', label: words.days(30) },
		{ value: '90', label: words.days(90) },
		{ value: '365', label: words.oneYear }
	];

	const day = (ms: number): string =>
		formatDate(new Date(ms).toISOString().slice(0, 10), { withYear: true });

	const details = (token: PublicToken): string =>
		words.tokenDetails(
			token.prefix,
			token.access,
			token.lastUsedAt === null ? null : day(token.lastUsedAt),
			token.expiresAt === null
				? null
				: { date: day(token.expiresAt), past: token.expiresAt <= Date.now() }
		);

	const appDetails = (app: ConnectedApp): string =>
		words.appDetails(
			app.clientHost,
			app.access,
			app.lastUsedAt === null ? null : day(app.lastUsedAt)
		);

	$effect(() => {
		if (!opened) return;
		return reach(
			() => Promise.all([listTokens(), listConnectedApps(), authConfig()]),
			([all, granted, config]) => {
				offline = false;
				tokens = all.filter((token) => token.kind === 'api');
				apps = granted;
				oauth = config.oauth;
			},
			(lost) => {
				offline = lost;
			},
			'sign_in'
		);
	});

	async function copy(text: string): Promise<void> {
		await navigator.clipboard.writeText(text);
		showToast(words.copied);
	}

	async function refreshTokens(): Promise<void> {
		try {
			tokens = (await listTokens()).filter((token) => token.kind === 'api');
		} catch {
			tokens = [];
		}
	}

	async function disconnect(id: string): Promise<void> {
		appProblem = '';
		try {
			await disconnectApp(id);
			apps = await listConnectedApps().catch(() => []);
		} catch (error) {
			refusedOffline('sign_in', error);
			appProblem = words.appRevokeFailed;
		}
	}

	async function mint(): Promise<void> {
		tokenProblem = '';
		try {
			const { token } = await createToken(
				label.trim() || 'MCP',
				access,
				lifetime === 'never' ? null : Number(lifetime)
			);
			minted = token;
			minting = false;
			label = '';
			await refreshTokens();
		} catch (error) {
			refusedOffline('sign_in', error);
			tokenProblem = words.tokenFailed;
		}
	}

	async function revoke(id: string): Promise<void> {
		tokenProblem = '';
		try {
			await revokeToken(id);
			await refreshTokens();
		} catch (error) {
			refusedOffline('sign_in', error);
			tokenProblem = words.revokeFailed;
		}
	}
</script>

{#snippet bold(text: string)}
	<b class="font-semibold">{text}</b>
{/snippet}

{#snippet steps(lines: string[])}
	<ol class="flex list-decimal flex-col gap-2 pl-5 marker:text-ink-3">
		{#each lines as line (line)}
			<li class="pl-1"><Rich text={line} b={bold} /></li>
		{/each}
	</ol>
{/snippet}

{#snippet copyable(text: string)}
	<div class="flex items-center gap-2 rounded-box bg-tint py-1 pr-1 pl-3">
		<code class="min-w-0 flex-1 py-1 font-mono text-sm break-all">{text}</code>
		<Button onclick={() => void copy(text)}>{words.copy}</Button>
	</div>
{/snippet}

{#snippet limit(text: string)}
	<p class="flex gap-2 rounded-box bg-(--d-amber-bg) p-3 text-(--d-amber-fg)">
		<Icon name="warn" class="mt-1 size-4 shrink-0" />{text}
	</p>
{/snippet}

{#snippet open(href: string, name: string)}
	{#if wide.current}
		<Button variant="primary" class="mt-auto self-end" {href}>
			{words.openIn(name)}<Icon name="open" class="size-4" />
		</Button>
	{/if}
{/snippet}

{#snippet appRows()}
	{#each connected as app (app.id)}
		<div class="flex min-h-row items-center justify-between gap-3">
			<span class="flex min-w-0 flex-col">
				<span class="flex items-center gap-2">
					<Icon name="check" class="size-4 shrink-0 text-added-ink" />
					<span class="truncate">
						{shown === 'other' || shown === null
							? app.clientName
							: words.connected(APP_NAMES[shown])}
					</span>
				</span>
				<span class="text-sm text-ink-3">{appDetails(app)}</span>
			</span>
			<Button onclick={() => void disconnect(app.id)}>{words.disconnect}</Button>
		</div>
	{/each}
	{#if appProblem}<p role="alert">{appProblem}</p>{/if}
{/snippet}

<Dialog
	bind:open={() => opened, (next) => !next && (tab = null)}
	title={reachable ? words.apps : words.tokens}
	readFirst
	wide
>
	<div class="flex flex-col gap-4">
		{#if reachable}
			<Segmented
				class="max-w-none max-sm:auto-cols-auto"
				label={words.apps}
				items={(['claude', 'chatgpt', 'gemini', 'other'] as const).map((id) => ({
					id,
					label: id === 'other' ? words.otherApps : APP_NAMES[id],
					brand: id === 'other' ? undefined : id,
					active: shown === id,
					onclick: () => (tab = id)
				}))}
			/>
		{/if}
		<!-- One height for every tab, so picking one moves nothing. -->
		<div class="flex min-h-100 flex-col gap-3 sm:min-h-72">
			{#if shown === 'claude'}
				{@render appRows()}
				{#if connected.length === 0}
					{#if !wide.current}<p>{words.onPhone}</p>{/if}
					{@render steps(words.claudeSteps)}
					<p class="text-sm text-ink-3">{words.claudeFree}</p>
					{#if wide.current}
						{@render open(claudeLink, APP_NAMES.claude)}
					{:else}
						<Button variant="primary" class="mt-auto" onclick={() => void copy(claudeLink)}>
							{words.copyLink}
						</Button>
					{/if}
				{/if}
			{:else if shown === 'chatgpt' || shown === 'gemini'}
				{@render appRows()}
				{#if connected.length === 0}
					{@render limit(shown === 'chatgpt' ? words.chatgptLimit : words.geminiLimit)}
					{@render steps(shown === 'chatgpt' ? words.chatgptSteps : words.geminiSteps)}
					{@render copyable(mcpUrl)}
					{@render open(
						shown === 'chatgpt' ? 'https://chatgpt.com/plugins' : 'https://gemini.google.com',
						APP_NAMES[shown]
					)}
				{/if}
			{:else if shown === 'other'}
				{@render appRows()}
				{#if oauth}
					<h3 class="font-semibold">Claude Code</h3>
					{@render copyable(addCommand)}
					<h3 class="font-semibold">{words.anyApp}</h3>
					{@render copyable(mcpUrl)}
				{/if}
				<h3 class="font-semibold">{words.scriptTokens}</h3>
				{#if offline}
					<p class="text-ink-3">
						{sync.status === 'error' ? words.serverUnreachable : common.offline}
					</p>
				{:else}
					{#if minted}
						<div class="flex flex-col gap-2">
							<p class="font-medium">{words.copyNow}</p>
							{@render copyable(
								`claude mcp add --transport http torsel ${mcpUrl} --header "Authorization: Bearer ${minted}"`
							)}
						</div>
					{/if}
					{#each tokens as token (token.id)}
						<div class="flex min-h-row items-center justify-between gap-3">
							<span class="flex min-w-0 flex-col">
								<span class="truncate">{token.label}</span>
								<span class="text-sm text-ink-3">{details(token)}</span>
							</span>
							<Button variant="ghost" onclick={() => void revoke(token.id)}>{words.revoke}</Button>
						</div>
					{/each}
					{#if tokenProblem}<p role="alert">{tokenProblem}</p>{/if}
					{#if minting}
						<form
							class="flex flex-wrap gap-2"
							onsubmit={(event) => {
								event.preventDefault();
								void mint();
							}}
						>
							<Input
								class="min-w-0 basis-full"
								bind:value={label}
								aria-label={words.tokenName}
								placeholder={words.tokenName}
							/>
							<Select
								class="flex-1"
								options={ACCESS}
								bind:value={access}
								aria-label={words.access}
							/>
							<Select
								class="flex-1"
								options={LIFETIMES}
								bind:value={lifetime}
								aria-label={words.expiry}
							/>
							<Button type="submit" variant="primary" class="max-sm:basis-full">
								{words.createToken}
							</Button>
						</form>
					{:else}
						<div class="flex flex-wrap items-center gap-2">
							<Button onclick={() => (minting = true)}>{words.createToken}</Button>
							<Button variant="ghost" href="{base}/docs/api">
								{words.apiDocs}<Icon name="open" class="size-4" />
							</Button>
						</div>
					{/if}
				{/if}
				<p class="text-sm text-ink-3">{words.apiAddress}</p>
				{@render copyable(apiUrl)}
			{/if}
		</div>
	</div>
</Dialog>
