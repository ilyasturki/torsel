<script lang="ts">
	import { refusedOffline } from '#lib/client/events.ts';
	import { ApiError, DEFAULT_SERVER, apiBase } from '#lib/client/api.ts';
	import { checkAvailability } from '#lib/client/assistant.svelte.ts';
	import type { ConnectedApp, PublicToken } from '#lib/client/auth.ts';
	import {
		authConfig,
		createToken,
		disconnectApp,
		listConnectedApps,
		listTokens,
		revokeToken,
		setLinkMode,
		setPassword
	} from '#lib/client/auth.ts';
	import { formatDate, syncedLine } from '#lib/client/format.ts';
	import { SETTINGS } from '#lib/client/nav.ts';
	import { reach } from '#lib/client/reach.ts';
	import { app } from '#lib/client/app.svelte.ts';
	import { me } from '#lib/client/session.svelte.ts';
	import { downloadBackup, shell } from '#lib/client/shell.svelte.ts';
	import { EMAIL, eraseDevice, sync } from '#lib/client/sync.svelte.ts';
	import { showToast } from '#lib/client/toast.svelte.ts';
	import type { LinkMode } from '#lib/core/links.ts';
	import { signInPath } from '#lib/core/return-path.ts';
	import { common } from '#lib/i18n/common.ts';
	import { connections as connectionWords } from '#lib/i18n/connections.ts';
	import { home as homeWords } from '#lib/i18n/home.ts';
	import { settings as words } from '#lib/i18n/settings.ts';
	import { shell as shellWords } from '#lib/i18n/shell.ts';
	import Input from '#lib/ui/Input.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import Field from '#lib/ui/Field.svelte';
	import PasswordInput from '#lib/ui/PasswordInput.svelte';
	import Row from '#lib/ui/Row.svelte';
	import type { Option } from '#lib/ui/Select.svelte';
	import Select from '#lib/ui/Select.svelte';
	import SpaceList from '#lib/views/SpaceList.svelte';
	import Connections from '#lib/views/Connections.svelte';
	import LeaveDialog from '#lib/views/LeaveDialog.svelte';
	import SignOutButton from '#lib/views/SignOutButton.svelte';
	import RecentlyDeleted from '#lib/views/RecentlyDeleted.svelte';
	import ServerForm from '#lib/views/ServerForm.svelte';

	let base = $state(apiBase());
	let newPassword = $state('');
	let passwordProblem = $state('');
	let erasing = $state(false);
	let tokens = $state<PublicToken[]>([]);
	let label = $state('Claude Code');
	let access = $state<PublicToken['access']>('write');
	let lifetime = $state('never');
	let minted = $state<string | null>(null);
	let tokenProblem = $state('');
	let apps = $state<ConnectedApp[]>([]);
	let appProblem = $state('');
	let signInConnects = $state(false);
	let savingLinks = $state(false);
	let linksProblem = $state('');
	let linksRefused = $state(0);
	let offline = $state(false);
	let remembered = $state<string>();
	void app.meta<string>(EMAIL).then((email) => (remembered = email));

	// Unasked or unanswered, the server leaves the device its own word on who is signed in.
	const unanswered = $derived(
		me.account === undefined && (sync.status === 'offline' || sync.status === 'error')
	);
	const email = $derived(me.account?.email ?? (unanswered ? remembered : undefined));
	const needsServer = $derived(!me.account || offline);
	const unreached = $derived(sync.status === 'error' ? words.serverUnreachable : common.offline);

	let accountOpen = $state(false);
	let agentsOpen = $state(false);

	const section = 'flex flex-col gap-2 px-4';
	const heading = 'font-semibold';

	async function refreshTokens(): Promise<void> {
		try {
			tokens = (await listTokens()).filter((token) => token.kind === 'api');
		} catch {
			tokens = [];
		}
	}

	async function refreshApps(): Promise<void> {
		try {
			apps = await listConnectedApps();
		} catch {
			apps = [];
		}
	}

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
				signInConnects = config.oauth;
			},
			(lost) => {
				offline = lost;
			},
			'sign_in'
		);
	});

	async function disconnect(id: string): Promise<void> {
		appProblem = '';
		try {
			await disconnectApp(id);
			await refreshApps();
		} catch (error) {
			refusedOffline('sign_in', error);
			appProblem = words.appRevokeFailed;
		}
	}

	async function savePassword(): Promise<void> {
		passwordProblem = '';
		try {
			await setPassword(newPassword);
			newPassword = '';
			if (me.account) me.account.hasPassword = true;
			await Promise.all([refreshTokens(), refreshApps()]);
			showToast(words.passwordSaved);
		} catch (error) {
			refusedOffline('sign_in', error);
			passwordProblem = error instanceof ApiError ? error.message : words.passwordFailed;
		}
	}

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
			linksRefused += 1;
			refusedOffline('sign_in', error);
			linksProblem = words.linksFailed;
		} finally {
			savingLinks = false;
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

	const LINKS: Option<LinkMode>[] = [
		{ value: 'auto', label: words.askInDoubt },
		{ value: 'ask', label: words.alwaysAsk }
	];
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

	function details(token: PublicToken): string {
		return words.tokenDetails(
			token.prefix,
			token.access,
			token.lastUsedAt === null ? null : day(token.lastUsedAt),
			token.expiresAt === null
				? null
				: { date: day(token.expiresAt), past: token.expiresAt <= Date.now() }
		);
	}

	function appDetails(app: ConnectedApp): string {
		return words.appDetails(
			app.clientHost,
			app.access,
			app.lastUsedAt === null ? null : day(app.lastUsedAt)
		);
	}

	// A former address hands out the new one: it is the one that will go on answering.
	const server = $derived(sync.movedTo ?? base ?? DEFAULT_SERVER);
	const mcpUrl = $derived(`${server}/api/mcp`);
	const apiUrl = $derived(`${server}/api/v1`);
	const addCommand = $derived(`claude mcp add --transport http torsel ${mcpUrl}`);
	const command = $derived(
		minted
			? `claude mcp add --transport http torsel ${mcpUrl} --header "Authorization: Bearer ${minted}"`
			: ''
	);
</script>

<div class="flex flex-col gap-6 py-2 sm:py-4">
	{#if import.meta.env.APP_BUILD}
		<details class="px-4" open={!base}>
			<summary class={heading}>{words.server(base ?? '')}</summary>
			<div class="mt-3 flex flex-col gap-3">
				<ServerForm
					onconnected={(address) => {
						base = address;
						void checkAvailability();
					}}
				/>
			</div>
		</details>
	{/if}

	{#if email !== undefined}
		<div class="flex flex-col">
			{#if base}
				<Row value={email} aria-haspopup="dialog" onclick={() => (accountOpen = true)}>
					{words.account}
				</Row>
			{/if}
			<Row aria-haspopup="dialog" onclick={() => (agentsOpen = true)}>{words.agents}</Row>
			<p class="px-4 pt-2 text-sm text-ink-3">{syncedLine(sync.at)}</p>
			{#if needsServer}
				<p class="px-4 text-ink-3">{unreached}</p>
			{/if}
		</div>
	{:else if base && me.account === null}
		<div class="flex flex-col items-start gap-2 px-4">
			<p class="text-ink-3">{shellWords.onlyHere}</p>
			<a class="font-medium underline" href={signInPath(SETTINGS)}>{words.signIn}</a>
		</div>
	{:else if base && me.asked}
		<div class={section}>
			<p class="text-ink-3">{unreached}</p>
			<p class="text-sm text-ink-3">{syncedLine(sync.at)}</p>
		</div>
	{/if}

	<section class="flex flex-col">
		<h2 class="{heading} px-4">{homeWords.spaces}</h2>
		<SpaceList />
	</section>

	{#if me.account}
		<section class={section}>
			<h2 class={heading}>{connectionWords.title}</h2>
			<Connections />
			{#if me.account.links !== undefined}
				<div class="mt-2 flex flex-col gap-2">
					<Field label={words.links}>
						<!-- The list keeps showing a pick its owner took back. -->
						{#key linksRefused}
							<Select
								class="sm:w-64"
								options={LINKS}
								bind:value={() => me.account?.links, (mode) => mode && void saveLinks(mode)}
								disabled={savingLinks}
							/>
						{/key}
					</Field>
					{#if linksProblem}<p role="alert">{linksProblem}</p>{/if}
				</div>
			{/if}
		</section>
	{/if}

	<div class="flex flex-col">
		<Row onclick={() => (shell.importing = { into: null })}>{words.import}</Row>
		<Row onclick={downloadBackup}>{words.export}</Row>
		{#if me.account === null}
			<Row onclick={() => (erasing = true)}>{words.eraseDevice}</Row>
		{/if}
	</div>

	<RecentlyDeleted class={section} nameClass={heading} />

	<LeaveDialog
		bind:open={erasing}
		title={shellWords.eraseTitle}
		confirm={words.eraseForGood}
		erases
		onconfirm={() => void eraseDevice()}
	/>

	<p class="px-4 text-sm text-ink-3">Torsel {version}</p>
</div>

<Dialog
	bind:open={() => accountOpen && email !== undefined, (open) => (accountOpen = open)}
	title={words.account}
	readFirst
>
	<div class="flex flex-col gap-3">
		<div class="flex items-center justify-between gap-3">
			<span class="min-w-0 truncate">{email}</span>
			<SignOutButton />
		</div>
		{#if needsServer || !me.account}
			<p class="text-ink-3">{unreached}</p>
		{:else}
			<form
				class="flex flex-col gap-2"
				onsubmit={(event) => {
					event.preventDefault();
					void savePassword();
				}}
			>
				<Input
					bare
					class="sr-only"
					type="text"
					name="email"
					autocomplete="username"
					value={me.account.email}
					readonly
					tabindex={-1}
					aria-hidden="true"
				/>
				<Field
					label={me.account.hasPassword ? words.newPassword : words.password}
					hint={me.account.hasPassword ? words.changeHint : words.setHint}
				>
					<PasswordInput
						bind:value={newPassword}
						autocomplete="new-password"
						minlength={8}
						required
					/>
				</Field>
				<Button type="submit" class="self-start">
					{me.account.hasPassword ? words.changePassword : words.setPassword}
				</Button>
				{#if passwordProblem}<p role="alert">{passwordProblem}</p>{/if}
			</form>
		{/if}
	</div>
</Dialog>

<Dialog
	bind:open={() => agentsOpen && email !== undefined, (open) => (agentsOpen = open)}
	title={words.agents}
	readFirst
	wide
>
	<div class="flex flex-col gap-3">
		<code class="font-mono text-sm break-all text-ink-3">{mcpUrl}</code>
		<div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
			<code class="font-mono text-sm break-all text-ink-3">{apiUrl}</code>
			<a
				class="text-sm font-medium underline"
				href="{base ?? DEFAULT_SERVER}/docs/api"
				target="_blank"
				rel="noopener"
			>
				{words.apiDocs}
			</a>
		</div>
		{#if needsServer}
			<p class="text-ink-3">{unreached}</p>
		{:else}
			{#if signInConnects}
				<div class="flex flex-col items-start gap-2">
					<code class="font-mono text-sm break-all">{addCommand}</code>
					<Button onclick={() => void navigator.clipboard.writeText(addCommand)}>
						{words.copyCommand}
					</Button>
				</div>
			{/if}
			<form
				class="flex flex-wrap gap-2"
				onsubmit={(event) => {
					event.preventDefault();
					void mint();
				}}
			>
				<Input
					class="min-w-0 basis-full sm:flex-1 sm:basis-auto"
					bind:value={label}
					aria-label={words.tokenName}
				/>
				<Select
					class="flex-1 sm:w-44 sm:flex-none"
					options={ACCESS}
					bind:value={access}
					aria-label={words.access}
				/>
				<Select
					class="flex-1 sm:w-40 sm:flex-none"
					options={LIFETIMES}
					bind:value={lifetime}
					aria-label={words.expiry}
				/>
				<Button type="submit" class="max-sm:basis-full">{words.createToken}</Button>
			</form>
			{#if tokenProblem}<p role="alert">{tokenProblem}</p>{/if}
			{#if minted}
				<div class="flex flex-col items-start gap-2 rounded-box bg-tint p-3">
					<p class="font-medium">{words.copyNow}</p>
					<code class="font-mono text-sm break-all">{command}</code>
					<Button onclick={() => void navigator.clipboard.writeText(command)}>
						{words.copyCommand}
					</Button>
				</div>
			{/if}
			{#if tokens.length > 0}
				<div class="flex flex-col">
					{#each tokens as token (token.id)}
						<div class="flex min-h-row items-center justify-between gap-3">
							<span class="flex min-w-0 flex-col">
								<span class="truncate">{token.label}</span>
								<span class="text-sm text-ink-3">{details(token)}</span>
							</span>
							<Button variant="ghost" onclick={() => revoke(token.id)}>{words.revoke}</Button>
						</div>
					{/each}
				</div>
			{/if}
		{/if}
		{#if me.account && apps.length > 0}
			<h3 class={heading}>{words.connectedApps}</h3>
			<div class="flex flex-col">
				{#each apps as connected (connected.id)}
					<div class="flex min-h-row items-center justify-between gap-3">
						<span class="flex min-w-0 flex-col">
							<span class="truncate">{connected.clientName}</span>
							<span class="text-sm text-ink-3">{appDetails(connected)}</span>
						</span>
						<Button variant="ghost" onclick={() => disconnect(connected.id)}>
							{words.revoke}
						</Button>
					</div>
				{/each}
			</div>
			{#if appProblem}<p role="alert">{appProblem}</p>{/if}
		{/if}
	</div>
</Dialog>
