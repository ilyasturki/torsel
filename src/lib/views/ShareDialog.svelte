<script lang="ts">
	import { refusedOffline } from '#lib/client/events.ts';
	import { tick, untrack } from 'svelte';

	import { ApiError, request, sentence } from '#lib/client/api.ts';
	import { app } from '#lib/client/app.svelte.ts';
	import { reach } from '#lib/client/reach.ts';
	import { syncNow } from '#lib/client/sync.svelte.ts';
	import { showToast } from '#lib/client/toast.svelte.ts';
	import type { TableDef } from '#lib/core/model.ts';
	import type { Role, ShareState } from '#lib/core/shared.ts';
	import { ROLES, crossing } from '#lib/core/shared.ts';
	import { common } from '#lib/i18n/common.ts';
	import { share as words } from '#lib/i18n/share.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Input from '#lib/ui/Input.svelte';
	import { roomy } from '#lib/ui/media.svelte.ts';
	import Select from '#lib/ui/Select.svelte';

	let { open = $bindable(false), table }: { open?: boolean; table: TableDef } = $props();

	type Person = { email: string; role: Role; state: ShareState; spent?: boolean };
	type Answer = { people: Person[]; mailed?: boolean };

	let people = $state<Person[]>([]);
	let email = $state('');
	let role = $state<Role>('editor');
	let busy = $state(false);
	let problem = $state<string | null>(null);
	let address = $state<HTMLInputElement>();
	let list = $state<HTMLElement>();
	// The table the open dialog shows: an answer may come once it is closed, or on another table.
	let shown: string | null = null;

	const crossed = $derived.by(() => {
		void app.version;
		return crossing(app.ws, table.id);
	});
	const roles = ROLES.map((value) => ({ value, label: words.roles[value] }));
	const path = $derived(`/api/shares/${table.id}`);

	const reason = (error: unknown): string =>
		error instanceof ApiError && error.status >= 400 && error.status < 500
			? sentence(error.message)
			: words.failed;

	$effect(() => {
		if (!open) return;
		people = [];
		email = '';
		problem = null;
		const of = path;
		shown = of;
		const stop = reach(
			() => request<Answer>(of),
			(answer) => {
				people = answer.people;
				if (untrack(() => problem) === common.offline) problem = null;
			},
			(offline, error) => {
				// A table made a moment ago isn't on the server yet: nobody has it.
				if (offline) problem = common.offline;
				else if (!(error instanceof ApiError && error.status === 404)) problem = reason(error);
			},
			'share'
		);
		return () => {
			stop();
			shown = null;
		};
	});

	function tell(of: string, text: string): void {
		if (shown === of) problem = text;
		else showToast(text);
	}

	async function send(
		of: string,
		method: 'PUT' | 'POST' | 'PATCH' | 'DELETE',
		body: Record<string, unknown>
	): Promise<Answer | null> {
		busy = true;
		problem = null;
		try {
			const answer = await request<Answer>(of, { method, body });
			if (shown === of) people = answer.people;
			void syncNow().catch(() => {});
			return answer;
		} catch (error) {
			refusedOffline('share', error);
			tell(of, reason(error));
			return null;
		} finally {
			busy = false;
		}
	}

	async function invite(): Promise<void> {
		const of = path;
		const to = email.trim();
		const given = role;
		if (busy) return;
		if (to === '') {
			address?.focus();
			return;
		}
		busy = true;
		await syncNow().catch(() => {});
		const answer = await send(of, 'PUT', { email: to, role: given });
		if (answer === null) return;
		if (shown === of) {
			email = '';
			address?.focus();
		}
		if (answer.mailed === false) {
			const spent = answer.people.some(
				(person) => person.spent && person.email === to.toLowerCase()
			);
			tell(of, spent ? words.mailsSpent(to) : words.notMailed(to));
		} else showToast(words.invited(to));
	}

	async function mailAgain({ email: to, spent }: Person): Promise<void> {
		if (spent) problem = words.mailsSpent(to);
		if (busy || spent) return;
		const of = path;
		const answer = await send(of, 'POST', { email: to });
		if (answer?.mailed === true) showToast(words.invited(to));
		else if (answer?.mailed === false) {
			const used = answer.people.some((person) => person.spent && person.email === to);
			tell(of, used ? words.mailsSpent(to) : words.notMailedAgain(to));
		}
	}

	async function give(person: Person, next: Role): Promise<void> {
		if (busy || next === person.role) return;
		const of = path;
		if ((await send(of, 'PATCH', { email: person.email, role: next })) === null) return;
		showToast(
			words.roleChanged(person.email, words.roles[next]),
			() => void back(of, 'PATCH', person)
		);
	}

	async function remove(person: Person): Promise<void> {
		if (busy) return;
		const of = path;
		const at = people.indexOf(person);
		if ((await send(of, 'DELETE', { email: person.email })) === null) return;
		showToast(words.removed(person.email), () => void back(of, 'PUT', person));
		if (shown !== of) return;
		await tick();
		const left = list?.querySelectorAll<HTMLElement>('[data-remove]') ?? [];
		(left[Math.min(at, left.length - 1)] ?? address)?.focus();
	}

	/** Undoes a change, even once the dialog has closed or shows another table. */
	async function back(of: string, method: 'PUT' | 'PATCH', person: Person): Promise<void> {
		const { email: to, role: given } = person;
		if ((await send(of, method, { email: to, role: given, notify: false })) !== null) {
			showToast(words.roleChanged(to, words.roles[given]));
		}
	}
</script>

{#snippet shared()}
	{#if people.length > 0}
		<ul class="flex flex-col gap-3 sm:gap-1" bind:this={list} aria-label={words.people}>
			{#each people as person (person.email)}
				{@const asked = person.state !== 'refused'}
				<li class="flex items-center gap-x-2 {asked ? 'max-sm:flex-wrap' : ''}">
					<span class="flex min-w-0 flex-1 items-baseline gap-2 {asked ? 'max-sm:basis-full' : ''}">
						<span class="min-w-0 truncate" title={person.email}>{person.email}</span>
						{#if person.state !== 'accepted'}
							<span class="shrink-0 text-sm text-ink-3">{words.states[person.state]}</span>
						{/if}
					</span>
					{#if person.state === 'pending'}
						<Button
							variant="ghost"
							class={person.spent ? 'text-ink-3' : ''}
							aria-disabled={person.spent}
							title={person.spent ? words.mailsSpent(person.email) : undefined}
							aria-label={words.resendTo(person.email)}
							onclick={() => void mailAgain(person)}
						>
							{words.resend}
						</Button>
					{/if}
					{#if asked}
						<Select
							class="max-sm:flex-1 sm:w-52"
							aria-label={words.roleOf(person.email)}
							options={roles}
							bind:value={
								() => person.role, (next) => next !== undefined && void give(person, next)
							}
						/>
					{/if}
					<IconButton
						icon="x"
						label={words.remove(person.email)}
						data-remove
						onclick={(event) => {
							// The second click of a double-click lands on whoever took the place.
							if (event.detail < 2) void remove(person);
						}}
					/>
				</li>
			{/each}
		</ul>
	{/if}
{/snippet}

<Dialog
	bind:open
	title={words.title(table.name)}
	typeOnOpen={false}
	wide="people"
	onsubmit={() => void invite()}
>
	<div class="flex flex-col gap-4">
		<!-- A phone's sheet grows upwards: under the list, the form stays where the thumb is. -->
		{#if !roomy.current}{@render shared()}{/if}
		{#if crossed !== null}
			<p class="text-ink-3">{words.crosses(crossed.name)}</p>
		{:else}
			<div class="flex flex-wrap items-center gap-2">
				<Input
					type="email"
					bind:ref={address}
					class="min-w-0 max-sm:basis-full sm:flex-1"
					aria-label={words.email}
					placeholder={words.email}
					autocomplete="off"
					autocapitalize="none"
					spellcheck="false"
					enterkeyhint="send"
					bind:value={email}
				/>
				<Select
					class="max-sm:flex-1 sm:w-52"
					aria-label={words.access}
					options={roles}
					bind:value={role}
				/>
				<Button variant="primary" onclick={() => void invite()}>
					{words.invite}
				</Button>
			</div>
		{/if}
		{#if problem !== null}
			<p class="rounded-box bg-tint p-2" role="alert">{problem}</p>
		{/if}
		{#if roomy.current}{@render shared()}{/if}
	</div>
</Dialog>
