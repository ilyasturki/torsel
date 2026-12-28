<script lang="ts">
	import { page } from '$app/state';

	import { site as t } from '#lib/i18n/site.ts';

	import Themed from './Themed.svelte';

	// The pocket's mouth, in the 400 × 300 of the paper in front of the phone.
	const FRONT =
		'M0 0H128C146 0 150 8 158 17C170 30 184 34 200 34S230 30 242 17C250 8 254 0 272 0H400L397 292Q397 300 389 300H11Q3 300 3 292Z';
	const CHIPS = ['orange', 'violet', 'teal'];
	const SPENT = [24, 94, 12.5];
	const ROW = 42;

	const locale = $derived(page.params.lang ?? 'en');
	const money = (value: number): string =>
		value.toLocaleString(locale === 'fr' ? 'fr-FR' : 'en-US', {
			style: 'currency',
			currency: 'EUR'
		});

	let out = $state(false);
	let amount = $state(0);
	let chosen = $state(-1);
	let pressed = $state(false);
	let added = $state<{ n: number; category: number; spent: number }[]>([]);
	let drawing = $state(false);
	let list: HTMLUListElement;
	let count = 0;
	let timers: ReturnType<typeof setTimeout>[] = [];

	const set = (value: number): void => {
		amount = Math.max(0, Math.round(value * 100) / 100);
	};

	function add(): void {
		if (!amount) return;
		added = [{ n: ++count, category: chosen, spent: amount }, ...added].slice(0, 4);
		if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
			list.animate([{ transform: `translateY(-${ROW}px)` }, { transform: 'none' }], {
				duration: 320,
				easing: 'cubic-bezier(.45, 0, .15, 1)'
			});
		}
		amount = 0;
		chosen = -1;
	}

	function hands(): void {
		for (const timer of timers) clearTimeout(timer);
		timers = [];
		pressed = false;
	}

	function show(): void {
		out = true;
		added = [];
		if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
			set(48.2);
			chosen = 0;
			add();
			return;
		}
		const later = (ms: number, run: () => void) => timers.push(setTimeout(run, ms));
		[4, 48, 48.2].forEach((value, i) => later(850 + i * 170, () => set(value)));
		later(1550, () => (chosen = 0));
		later(2150, () => (pressed = true));
		later(2300, () => {
			pressed = false;
			add();
		});
	}

	function back(): void {
		hands();
		out = false;
		amount = 0;
		chosen = -1;
	}

	function watch(scene: HTMLElement): { destroy: () => void } {
		// On a touch screen or a phone, the small phone is a picture: its controls would be under 44 px.
		const small = matchMedia('(pointer: coarse), (max-width: 700px)');
		const size = () => (drawing = small.matches);
		size();
		small.addEventListener('change', size);
		const seen = new IntersectionObserver(
			([entry]) => {
				if (entry.intersectionRatio > 0.4 && !out) show();
				else if (entry.intersectionRatio < 0.2 && out) back();
			},
			{ threshold: [0, 0.2, 0.4, 1] }
		);
		seen.observe(scene);
		// Any touch takes the phone over from the demonstration.
		scene.addEventListener('pointerdown', hands);
		return {
			destroy: () => {
				hands();
				seen.disconnect();
				small.removeEventListener('change', size);
			}
		};
	}
</script>

<section class={['landing-pocket', out && 'landing-out']} aria-labelledby="landing-pocket">
	<h2 id="landing-pocket">
		{#each t.pocket.title as part, i (i)}<span>{part}</span>{' '}{/each}
	</h2>
	<div
		class="landing-scene"
		use:watch
		role={drawing ? 'img' : null}
		aria-label={drawing ? t.pocket.alt : null}
	>
		<div class="landing-held">
			<div class="pocket-back">
				<Themed light="paper-day" dark="paper-night" width={1160} height={620} alt="" />
			</div>
			<div class="pocket-phone" inert={drawing}>
				<div class="pocket-screen">
					<div class="pocket-status">
						<b>9:41</b>
						<svg viewBox="0 0 72 14" aria-hidden="true">
							<path
								d="M0 9h3v4H0zM5 6.500h3V13H5zM10 3.500h3V13h-3zM15 1h3v12h-3zM32 13l-3-3.500a4.500 4.500 0 0 1 6 0zM24.500 5.300a11 11 0 0 1 15 0l-1.700 1.900a8.500 8.500 0 0 0-11.600 0z"
							/><rect x="46" y="1" width="23" height="12" rx="3.500" /><path
								d="M70.200 5v4a2 2 0 0 0 0-4z"
							/>
						</svg>
					</div>
					<p class="pocket-bar">{t.budget.name}</p>
					<div class="pocket-form">
						<p>{t.pocket.amount}</p>
						<div class="pocket-stepper">
							<button type="button" aria-label="−1" onclick={() => set(amount - 1)}>
								<svg viewBox="0 0 16 16"><path d="M3.500 8h9" /></svg>
							</button>
							<output>{money(amount)}</output>
							<button type="button" aria-label="+1" onclick={() => set(amount + 1)}>
								<svg viewBox="0 0 16 16"><path d="M3.500 8h9M8 3.500v9" /></svg>
							</button>
						</div>
						<p>{t.pocket.category}</p>
						<div class="pocket-chips">
							{#each t.pocket.categories as category, i (category)}
								<button type="button" aria-pressed={chosen === i} onclick={() => (chosen = i)}>
									<i style:background="var(--d-{CHIPS[i]})"></i>{category}
								</button>
							{/each}
						</div>
					</div>
					<div class="pocket-rows">
						<ul bind:this={list}>
							{#each added as row (row.n)}
								<li>
									<span>{t.pocket.today}</span>
									<span>{t.pocket.categories[row.category]}</span>
									<span>{money(row.spent)}</span>
								</li>
							{/each}
							{#each t.pocket.rows as [day, category], i (day)}
								<li><span>{day}</span><span>{category}</span><span>{money(SPENT[i])}</span></li>
							{/each}
						</ul>
					</div>
					<div class="pocket-dock">
						<button type="button" class={['pocket-add', pressed && 'pocket-pressed']} onclick={add}>
							{t.pocket.add}
						</button>
					</div>
				</div>
			</div>
			<div class="pocket-front">
				<div class="pocket-paper" style:clip-path="path('{FRONT}')">
					<Themed light="paper-day" dark="paper-night" width={1160} height={620} alt="" />
				</div>
				<svg viewBox="0 0 400 300" aria-hidden="true">
					<defs>
						<linearGradient id="pocket-fold">
							<stop offset="0" stop-color="#000" stop-opacity=".16" />
							<stop offset=".025" stop-color="#000" stop-opacity=".03" />
							<stop offset=".04" stop-color="#fff" stop-opacity=".25" />
							<stop offset=".06" stop-color="#fff" stop-opacity="0" />
							<stop offset=".94" stop-color="#000" stop-opacity="0" />
							<stop offset=".96" stop-color="#000" stop-opacity=".1" />
							<stop offset="1" stop-color="#000" stop-opacity=".2" />
						</linearGradient>
					</defs>
					<path d={FRONT} fill="url(#pocket-fold)" />
					<path
						class="pocket-lip"
						d="M0 .8H128C146 .8 150 8.8 158 17.8C170 30.8 184 34.8 200 34.8S230 30.8 242 17.8C250 8.8 254 .8 272 .8H400"
					/>
				</svg>
				<p>{t.pocket.sleeve}</p>
			</div>
			{#each ['left', 'right'] as side (side)}
				<span class="pocket-pin pocket-pin-{side}">
					<Themed light="pin-day" dark="pin-night" width={60} height={60} alt="" />
				</span>
			{/each}
		</div>
	</div>
</section>
