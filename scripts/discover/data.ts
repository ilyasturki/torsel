/** « Découvrir »: a house and its year, as the calls that make it. Invented people, dates counted from today. */

export type Lang = 'en' | 'fr';

type Row = Record<string, unknown>;
type Field = { name: string; type: string } & Record<string, unknown>;
type View = { name: string; type: string; config: Record<string, unknown> };

export type Table = {
	name: string;
	fields: Field[];
	/** Added once every table exists: they read other tables. */
	computed?: Field[];
	rows: Row[];
	/** Drops the table's form, so a phone opens its rows. */
	noForm?: boolean;
	/** The field holding each row's picture, by the row's first value. */
	pictures?: { field: string; files: Record<string, string> };
	views: View[];
	/** The view that opens first, by name. */
	first?: string;
};

export const SPACE = { en: 'Discover', fr: 'Découvrir' };

export function discover(lang: Lang, today = new Date()) {
	const t = (en: string, fr: string) => (lang === 'fr' ? fr : en);

	let seed = 7;
	const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
	const between = (low: number, high: number) => low + random() * (high - low);
	const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
	const cents = (value: number) => Math.round(value * 100) / 100;

	const date = (daysAgo: number) =>
		new Date(
			today.getFullYear(),
			today.getMonth(),
			today.getDate() - daysAgo,
			12
		).toLocaleDateString('sv');

	const n = {
		rooms: t('Rooms', 'Pièces'),
		budget: t('Home budget', 'Budget maison'),
		trades: t('Tradespeople', 'Artisans'),
		projects: t('Projects', 'Travaux'),
		chores: t('Chores', 'Tâches'),
		log: t('Housework', 'Ménage'),
		plants: t('Plants', 'Plantes'),
		power: t('Electricity', 'Électricité'),
		holidays: t('Public holidays', 'Jours fériés')
	};

	const name = t('Name', 'Nom');
	const room = t('Room', 'Pièce');
	const amount = t('Amount', 'Montant');
	const category = t('Category', 'Catégorie');
	const label = t('Label', 'Libellé');
	const paidBy = t('Paid by', 'Payé par');
	const photo = 'Photo';
	const surface = 'Surface';
	const spent = t('Spent', 'Dépensé');
	const project = t('Project', 'Projet');
	const state = t('State', 'État');
	const priority = t('Priority', 'Priorité');
	const estimate = t('Estimate', 'Devis');
	const paid = t('Paid', 'Réglé');
	const left = t('Left to pay', 'Reste à payer');
	const due = t('Due', 'Échéance');
	const tradesman = t('Tradesperson', 'Artisan');
	const chore = t('Chore', 'Tâche');
	const every = t('Every (days)', 'Tous les (jours)');
	const minutes = t('Time', 'Durée');
	const last = t('Last done', 'Dernière fois');
	const next = t('Next', 'Prochaine');
	const late = t('Days late', 'Jours de retard');
	const who = t('Who', 'Qui');
	const latin = t('Latin name', 'Nom latin');
	const water = t('Water every (days)', 'Arroser tous les (jours)');
	const watered = t('Watered', 'Arrosée le');
	const nextWater = t('Next watering', 'Prochain arrosage');
	const tip = t('Tip', 'Conseil');
	const trade = t('Trades', 'Métiers');
	const address = t('Address', 'Adresse');
	const phone = t('Phone', 'Téléphone');
	const email = 'E-mail';
	const website = t('Website', 'Site');
	const rating = t('Rating', 'Note');
	const used = t('Used', 'Consommation');
	const outside = t('Outside', 'Dehors');
	const cost = t('Cost', 'Coût');
	const day = 'Date';

	const living = t('Living room', 'Salon');
	const kitchen = t('Kitchen', 'Cuisine');
	const bedroom = t('Bedroom', 'Chambre');
	const bathroom = t('Bathroom', 'Salle de bain');
	const office = t('Office', 'Bureau');
	const garden = t('Garden', 'Jardin');

	const rooms: Table = {
		name: n.rooms,
		noForm: true,
		fields: [
			{ name, type: 'text' },
			{ name: photo, type: 'image' },
			{ name: surface, type: 'number', unit: 'm²' }
		],
		computed: [
			{
				name: spent,
				type: 'formula',
				formula: `SUM("${n.budget}"."${amount}")`,
				result: 'currency',
				currency: 'EUR',
				decimals: 0
			},
			{ name: n.projects, type: 'formula', formula: `COUNT("${n.projects}")` }
		],
		rows: [
			[living, 28],
			[kitchen, 14],
			[bedroom, 16],
			[bathroom, 6],
			[office, 9],
			[garden, 45]
		].map(([room_, size]) => ({ [name]: room_, [surface]: size })),
		pictures: {
			field: photo,
			files: {
				[living]: 'living',
				[kitchen]: 'kitchen',
				[bedroom]: 'bedroom',
				[bathroom]: 'bathroom',
				[office]: 'office',
				[garden]: 'garden'
			}
		},
		views: [
			{
				name: t('Cards', 'Fiches'),
				type: 'list',
				config: { group: null, title: name, cover: photo, show: [surface, spent, n.projects] }
			}
		],
		first: t('Cards', 'Fiches')
	};

	const groceries = t('Groceries', 'Courses');
	const energy = t('Energy', 'Énergie');
	const waterBill = t('Water', 'Eau');
	const internet = 'Internet';
	const insurance = t('Insurance', 'Assurance');
	const upkeep = t('Upkeep', 'Entretien');
	const furniture = t('Furniture', 'Mobilier');
	const gardening = t('Gardening', 'Jardinage');
	const people = ['Camille', 'Alex'];

	const expenses: Row[] = [];
	const spend = (days: number, what: string, kind: string, where: string | null, value: number) =>
		expenses.push({
			[day]: date(days),
			[label]: what,
			[category]: kind,
			...(where === null ? {} : { [room]: where }),
			[amount]: cents(value),
			[paidBy]: pick(people)
		});
	for (let days = 395; days >= 0; days -= 1) {
		const on = new Date(today.getFullYear(), today.getMonth(), today.getDate() - days);
		const cold = [0, 1, 10, 11].includes(on.getMonth())
			? 1.5
			: on.getMonth() > 4 && on.getMonth() < 9
				? 0.6
				: 1;
		if (on.getDate() === 3)
			spend(
				days,
				t('Electricity bill', 'Facture d’électricité'),
				energy,
				null,
				between(70, 85) * cold
			);
		if (on.getDate() === 5)
			spend(days, t('Fibre subscription', 'Abonnement fibre'), internet, office, 34.99);
		if (on.getDate() === 8)
			spend(days, t('Home insurance', 'Assurance habitation'), insurance, null, 31.4);
		if (on.getDate() === 12 && on.getMonth() % 3 === 0)
			spend(days, t('Water bill', 'Facture d’eau'), waterBill, bathroom, between(95, 130));
		if (on.getDay() === 6)
			spend(
				days,
				pick([t('Weekly shop', 'Courses de la semaine'), t('Market', 'Marché')]),
				groceries,
				kitchen,
				between(55, 115)
			);
		if (on.getDay() === 3 && random() < 0.8)
			spend(
				days,
				pick([
					t('Bakery and fruit', 'Boulangerie et fruits'),
					t('Top-up shop', 'Courses d’appoint')
				]),
				groceries,
				kitchen,
				between(9, 34)
			);
		if (random() < 0.16) {
			const [what, kind, where, low, high] = pick([
				[t('Light bulbs', 'Ampoules'), upkeep, living, 6, 24],
				[t('Wall paint', 'Peinture'), upkeep, bedroom, 28, 90],
				[t('Cleaning products', 'Produits ménagers'), upkeep, bathroom, 8, 30],
				[t('Shelves', 'Étagères'), furniture, office, 25, 110],
				[t('Cushions', 'Coussins'), furniture, living, 18, 60],
				[t('Pans', 'Casseroles'), furniture, kitchen, 25, 95],
				[t('Potting soil', 'Terreau'), gardening, garden, 9, 28],
				[t('Seeds and bulbs', 'Graines et bulbes'), gardening, garden, 6, 22],
				[t('Tap washers', 'Joints de robinet'), upkeep, kitchen, 4, 16]
			] as const);
			spend(days, what, kind, where, between(low, high));
		}
	}

	const budget: Table = {
		name: n.budget,
		fields: [
			{ name: label, type: 'text' },
			{ name: day, type: 'date' },
			{
				name: category,
				type: 'choice',
				choices: [groceries, energy, waterBill, internet, insurance, upkeep, furniture, gardening]
			},
			{ name: room, type: 'link', target: n.rooms },
			{ name: amount, type: 'currency', currency: 'EUR' },
			{ name: paidBy, type: 'choice', choices: people }
		],
		rows: expenses,
		views: [
			{
				name: 'Grid',
				type: 'grid',
				config: {
					group: category,
					totals: { [amount]: 'sum' },
					sort: [{ field: day, dir: 'desc' }]
				}
			},
			{ name: 'Entry', type: 'entry', config: { match: [category], daily: [paidBy], keep: false } },
			{
				name: t('Per month', 'Par mois'),
				type: 'chart',
				config: { kind: 'bar', x: day, bucket: 'month', agg: 'sum', y: amount, goal: 900 }
			}
		]
	};

	const trades = [
		t('Plumbing', 'Plomberie'),
		t('Electrics', 'Électricité'),
		t('Painting', 'Peinture'),
		t('Carpentry', 'Menuiserie'),
		t('Roofing', 'Toiture'),
		t('Heating', 'Chauffage')
	];
	const artisans: [string, number[], string, number, number | null][] = [
		['Atelier Morel', [3], '24 Rue des Martyrs, 75009 Paris', 5, 40],
		[
			t('Lina Haddad Plumbing', 'Plomberie Lina Haddad'),
			[0, 5],
			'12 Rue de la Roquette, 75011 Paris',
			5,
			12
		],
		['Volt & Fils', [1], '58 Rue Oberkampf, 75011 Paris', 4, 96],
		[t('Three Colours Painting', 'Les Trois Couleurs'), [2], '7 Rue Cadet, 75009 Paris', 4, 150],
		[t('Perrin Roofing', 'Toitures Perrin'), [4], '91 Rue de Charonne, 75011 Paris', 3, 230],
		[t('Warm House', 'Chaleur Maison'), [5], '33 Rue Lamarck, 75018 Paris', 4, 61],
		['Bois Brut', [3, 2], '5 Rue des Vinaigriers, 75010 Paris', 5, null],
		[t('Nguyen Repairs', 'Dépannage Nguyen'), [0, 1], '46 Rue de Belleville, 75020 Paris', 3, 310]
	];
	const tradespeople: Table = {
		name: n.trades,
		fields: [
			{ name, type: 'text' },
			{ name: trade, type: 'choices', choices: trades },
			{ name: rating, type: 'rating' },
			{ name: address, type: 'text' },
			{ name: phone, type: 'phone' },
			{ name: email, type: 'email' },
			{ name: website, type: 'url' },
			{ name: t('Last visit', 'Dernier passage'), type: 'date' }
		],
		rows: artisans.map(([who_, does, where, stars, ago], at) => ({
			[name]: who_,
			[trade]: does.map((index) => trades[index]),
			[rating]: stars,
			[address]: where,
			[phone]: `01 99 00 ${String(12 + at * 7).padStart(2, '0')} ${String(40 + at * 3).padStart(2, '0')}`,
			[email]: `contact${at + 1}@example.com`,
			...(at % 2 === 0 ? { [website]: `https://example.com/artisan-${at + 1}` } : {}),
			...(ago === null ? {} : { [t('Last visit', 'Dernier passage')]: date(ago) })
		})),
		views: []
	};

	const [idea, planned, doing, done] = [
		t('Idea', 'Idée'),
		t('Planned', 'Prévu'),
		t('Ongoing', 'En cours'),
		t('Done', 'Fait')
	];
	const works: [string, string, string, number, number, number, number, number][] = [
		[t('Repaint the bedroom', 'Repeindre la chambre'), bedroom, doing, 2, 640, 300, -12, 3],
		[
			t('Replace the kitchen tap', 'Changer le robinet de la cuisine'),
			kitchen,
			done,
			3,
			180,
			180,
			33,
			1
		],
		[t('Bookshelves wall', 'Mur de bibliothèque'), living, planned, 2, 1450, 400, -55, 6],
		[
			t('Regrout the shower', 'Refaire les joints de la douche'),
			bathroom,
			planned,
			3,
			220,
			0,
			4,
			7
		],
		[t('Extra sockets', 'Ajouter des prises'), office, doing, 2, 390, 450, -3, 2],
		[t('Terrace deck', 'Terrasse en bois'), garden, idea, 1, 3200, 0, -160, 6],
		[t('Service the boiler', 'Entretien de la chaudière'), kitchen, done, 3, 130, 130, 61, 5],
		[t('Gutter cleaning', 'Nettoyer les gouttières'), garden, done, 2, 160, 175, 95, 4],
		[t('Blackout curtains', 'Rideaux occultants'), bedroom, idea, 1, 150, 0, -90, 0],
		[t('Fix the fence', 'Réparer la clôture'), garden, planned, 2, 480, 120, -20, 3]
	];
	const projects: Table = {
		name: n.projects,
		noForm: true,
		fields: [
			{ name: project, type: 'text' },
			{ name: room, type: 'link', target: n.rooms },
			{
				name: state,
				type: 'choice',
				choices: [
					{ name: idea, color: 'gray' },
					{ name: planned, color: 'blue' },
					{ name: doing, color: 'orange' },
					{ name: done, color: 'green' }
				]
			},
			{ name: priority, type: 'rating', max: 3 },
			{ name: estimate, type: 'currency', currency: 'EUR', decimals: 0 },
			{ name: paid, type: 'currency', currency: 'EUR', decimals: 0 },
			{ name: due, type: 'date' },
			{ name: tradesman, type: 'link', target: n.trades }
		],
		computed: [
			{
				name: left,
				type: 'formula',
				formula: `"${estimate}" - "${paid}"`,
				result: 'currency',
				currency: 'EUR',
				decimals: 0
			}
		],
		rows: works.map(([what, where, how, how_much, quote, settled, ago, by]) => ({
			[project]: what,
			[room]: where,
			[state]: how,
			[priority]: how_much,
			[estimate]: quote,
			[paid]: settled,
			[due]: date(ago),
			...(how === idea ? {} : { [tradesman]: artisans[by]![0] })
		})),
		views: [
			{
				name: 'Grid',
				type: 'grid',
				config: {
					colors: [{ when: { field: left, op: 'lt', value: 0 }, color: 'red' }, { choices: state }],
					totals: { [estimate]: 'sum', [paid]: 'sum', [left]: 'sum' }
				}
			},
			{
				name: t('To do', 'À faire'),
				type: 'list',
				config: {
					filters: [{ field: state, op: 'none-of', value: [done] }],
					group: state,
					title: project,
					show: [room, due, estimate]
				}
			}
		]
	};

	// Name, room, every, minutes, days since last (null: on time).
	const jobs: [string, string, number, number, number | null][] = [
		[t('Vacuum', 'Passer l’aspirateur'), living, 4, 20, null],
		[t('Dust the shelves', 'Dépoussiérer les étagères'), living, 14, 15, null],
		[t('Wash the windows', 'Laver les vitres'), living, 45, 35, 58],
		[t('Clean the hob', 'Nettoyer les plaques'), kitchen, 3, 10, null],
		[t('Mop the floor', 'Laver le sol'), kitchen, 7, 15, null],
		[t('Clean the fridge', 'Nettoyer le frigo'), kitchen, 30, 30, 41],
		[t('Descale the kettle', 'Détartrer la bouilloire'), kitchen, 30, 5, null],
		[t('Change the sheets', 'Changer les draps'), bedroom, 10, 15, null],
		[t('Clean the shower', 'Nettoyer la douche'), bathroom, 7, 20, 11],
		[t('Clean the toilet', 'Nettoyer les toilettes'), bathroom, 5, 10, null],
		[t('Wash the towels', 'Laver les serviettes'), bathroom, 7, 5, null],
		[t('Sort the papers', 'Trier les papiers'), office, 21, 25, null],
		[t('Mow the lawn', 'Tondre la pelouse'), garden, 14, 40, null],
		[t('Sweep the terrace', 'Balayer la terrasse'), garden, 10, 15, null]
	];
	const chores: Table = {
		name: n.chores,
		noForm: true,
		fields: [
			{ name: chore, type: 'text' },
			{ name: room, type: 'link', target: n.rooms },
			{ name: every, type: 'number' },
			{ name: minutes, type: 'duration' }
		],
		computed: [
			{ name: last, type: 'formula', formula: `MAX("${n.log}"."${day}")`, result: 'date' },
			{
				name: next,
				type: 'formula',
				formula: `DATE(MAX("${n.log}"."${day}"), '+' || "${every}" || ' days')`,
				result: 'date'
			},
			{
				name: late,
				type: 'formula',
				formula: `MAX(0, DAYS(TODAY(), DATE(MAX("${n.log}"."${day}"), '+' || "${every}" || ' days')))`
			}
		],
		rows: jobs.map(([what, where, gap, time]) => ({
			[chore]: what,
			[room]: where,
			[every]: gap,
			[minutes]: time * 60
		})),
		views: [
			{
				name: 'Grid',
				type: 'grid',
				config: {
					sort: [{ field: next, dir: 'asc' }],
					colors: [{ when: { field: late, op: 'gt', value: 0 }, color: 'red' }]
				}
			}
		]
	};

	const doneRows: { ago: number; row: Row }[] = [];
	for (const [what, where, gap, time, since] of jobs) {
		let ago = since ?? Math.floor(random() * Math.max(1, gap - 1));
		while (ago <= 180) {
			doneRows.push({
				ago,
				row: {
					[chore]: what,
					[day]: date(ago),
					[room]: where,
					[who]: pick(people),
					[minutes]: Math.round(time * between(0.8, 1.3)) * 60
				}
			});
			ago += Math.max(1, gap + Math.round(between(-1, 2)));
		}
	}
	const log: Table = {
		name: n.log,
		fields: [
			{ name: day, type: 'date' },
			{ name: room, type: 'link', target: n.rooms },
			{ name: chore, type: 'link', target: n.chores },
			{ name: who, type: 'choice', choices: people },
			{ name: minutes, type: 'duration' }
		],
		rows: doneRows.sort((a, b) => b.ago - a.ago).map(({ row }) => row),
		views: [
			{
				name: 'Entry',
				type: 'entry',
				config: {
					daily: [who],
					match: [chore],
					source: {
						field: chore,
						table: n.chores,
						where: { field: room, equals: room },
						starts: [{ field: minutes, from: minutes }]
					}
				}
			},
			{ name: 'Grid', type: 'grid', config: { sort: [{ field: day, dir: 'desc' }] } }
		]
	};

	// Name, Latin name, room, water every, days since watered, picture, tip.
	const green: [string, string, string, number, number, string, string][] = [
		[
			'Monstera',
			'Monstera deliciosa',
			living,
			7,
			3,
			'monstera',
			t(
				'Water when the top 3 cm are dry. Wipe the leaves now and then, and keep it out of direct sun.',
				'Arrose quand les 3 premiers cm sont secs. Essuie les feuilles de temps en temps, et pas de plein soleil.'
			)
		],
		[
			t('Basil', 'Basilic'),
			'Ocimum basilicum',
			kitchen,
			2,
			3,
			'basil',
			t(
				'Keep the soil moist, water at the base, and pinch off flower buds so it keeps making leaves.',
				'Garde la terre humide, arrose au pied et pince les fleurs pour qu’il refasse des feuilles.'
			)
		],
		[
			'Aloe vera',
			'Aloe vera',
			office,
			21,
			8,
			'aloe',
			t(
				'Very little water: let the soil dry out completely. Plenty of light.',
				'Très peu d’eau : laisse la terre sécher complètement. Beaucoup de lumière.'
			)
		],
		[
			t('Snake plant', 'Langue de belle-mère'),
			'Dracaena trifasciata',
			bedroom,
			14,
			16,
			'sansevieria',
			t(
				'Tolerates shade and forgetting. Too much water is the only real danger.',
				'Supporte l’ombre et l’oubli. Seul vrai danger : trop d’eau.'
			)
		],
		[
			'Cactus',
			'Mammillaria',
			office,
			30,
			12,
			'cactus',
			t(
				'Full light. One watering a month in summer, almost none in winter.',
				'Pleine lumière. Un arrosage par mois l’été, presque rien l’hiver.'
			)
		],
		[
			'Ficus',
			'Ficus benjamina',
			living,
			7,
			2,
			'ficus',
			t(
				'Hates being moved. Bright spot, no draughts, water once the surface is dry.',
				'Déteste qu’on le déplace. Lumière vive, pas de courant d’air, arrose quand la surface est sèche.'
			)
		]
	];
	const forNeighbours = t('For the neighbours', 'Pour les voisins');
	const plants: Table = {
		name: n.plants,
		noForm: true,
		fields: [
			{ name, type: 'text' },
			{ name: photo, type: 'image' },
			{ name: latin, type: 'text' },
			{ name: room, type: 'link', target: n.rooms },
			{ name: water, type: 'number' },
			{ name: watered, type: 'date' },
			{ name: tip, type: 'longtext' }
		],
		computed: [
			{
				name: nextWater,
				type: 'formula',
				formula: `DATE("${watered}", '+' || "${water}" || ' days')`,
				result: 'date'
			}
		],
		rows: green.map(([plant, science, where, gap, ago, , advice]) => ({
			[name]: plant,
			[latin]: science,
			[room]: where,
			[water]: gap,
			[watered]: date(ago),
			[tip]: advice
		})),
		pictures: {
			field: photo,
			files: Object.fromEntries(green.map((plant) => [plant[0], plant[5]]))
		},
		views: [
			{
				name: forNeighbours,
				type: 'list',
				config: { group: null, title: name, cover: photo, show: [room, nextWater] }
			},
			{
				name: 'Grid',
				type: 'grid',
				config: {
					colors: [
						{
							when: { field: null, op: 'formula', value: `"${nextWater}" <= TODAY()` },
							color: 'blue'
						}
					]
				}
			}
		],
		first: forNeighbours
	};

	const readings: Row[] = [];
	for (let ago = 420; ago >= 0; ago -= 1) {
		const on = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ago);
		const dayOfYear = (on.getTime() - new Date(on.getFullYear(), 0, 1).getTime()) / 86_400_000;
		const warmth = 12.5 - 8 * Math.cos(((dayOfYear - 15) / 365) * 2 * Math.PI) + between(-3, 3);
		// Better insulated since the summer: the curve sinks under its goal.
		const insulated = ago < 160 ? 0.82 : 1;
		readings.push({
			[day]: date(ago),
			[used]:
				Math.round((6 + Math.max(0, 17 - warmth) * 0.75 + between(-1, 1.5)) * insulated * 10) / 10,
			[outside]: Math.round(warmth * 10) / 10
		});
	}
	const power: Table = {
		name: n.power,
		fields: [
			{ name: day, type: 'date' },
			{ name: used, type: 'number', unit: 'kWh', decimals: 1 },
			{ name: outside, type: 'number', unit: '°C', decimals: 1 }
		],
		computed: [
			{
				name: cost,
				type: 'formula',
				formula: `"${used}" * 0.25`,
				result: 'currency',
				currency: 'EUR'
			}
		],
		rows: readings,
		views: [
			{ name: 'Entry', type: 'entry', config: { keep: false } },
			{
				name: 'Grid',
				type: 'grid',
				config: {
					sort: [{ field: day, dir: 'desc' }],
					colors: [{ scale: used, color: 'orange' }],
					totals: { [used]: 'sum', [cost]: 'sum' }
				}
			},
			{
				name: t('Trend', 'Tendance'),
				type: 'chart',
				config: { kind: 'line', x: day, bucket: 'day', agg: 'avg', y: used, rolling: 14, goal: 10 }
			}
		]
	};

	return {
		space: SPACE[lang],
		tables: [rooms, budget, tradespeople, projects, chores, log, plants, power],
		suggestions: {
			table: n.plants,
			field: name,
			fill: latin,
			service: {
				name: 'iNaturalist',
				url: `https://api.inaturalist.org/v1/taxa/autocomplete?q={{query}}&locale=${lang}&taxon_id=47126&rank=species`,
				items: 'results',
				title: 'preferred_common_name',
				subtitle: 'name',
				values: [{ name: latin, path: 'name', type: 'text' }],
				try: t('basil', 'basilic')
			}
		},
		assistant: {
			table: n.plants,
			field: tip,
			prompt: t(
				`Two short sentences of care advice for this houseplant: {${name}} ({${latin}}).`,
				`Deux phrases courtes de conseils d’entretien pour cette plante : {${name}} ({${latin}}).`
			)
		},
		places: { table: n.trades, field: name, address },
		source: {
			name: n.holidays,
			url: 'https://date.nager.at/api/v3/NextPublicHolidays/FR',
			key: 'date',
			every: 'day',
			missing: 'keep',
			fields: [
				{ from: lang === 'fr' ? 'localName' : 'name', name: t('Holiday', 'Jour'), type: 'text' },
				{ from: 'date', name: day, type: 'date' }
			]
		}
	};
}
