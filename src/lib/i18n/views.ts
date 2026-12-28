import type { Aggregate } from '../core/chart.ts';
import { plural } from './locale.ts';
import { area } from './runtime.ts';

const ELIDED = /^[aeiouyhàâéèêëîïôûù]/iu;

/** "de kg", "d’heures": French elides before a vowel or a mute h. */
function deFr(name: string): string {
	return ELIDED.test(name) ? `d’${name}` : `de ${name}`;
}

// A column's name is the only clue to its gender: these endings are nearly all feminine.
const feminine = (noun: string): boolean =>
	/(?:ie|ion|té|ure|ette|nce|elle|gne|che|ée)$/iu.test(noun);

/** "la série 2", "le passage 2", "l’étape 2" */
function theFr(noun: string): string {
	const lower = noun.toLocaleLowerCase('fr');
	if (ELIDED.test(lower)) return `l’${lower}`;
	return `${feminine(lower) ? 'la' : 'le'} ${lower}`;
}

const en = {
	added: (name: string) => `"${name}" added`,
	moved: (name: string) => `"${name}" moved`,
	changed: (name: string) => `"${name}" changed`,
	deleted: (name: string) => `"${name}" deleted`,
	duplicate: 'Duplicate',
	newDisplay: 'New display',
	displays: 'Displays',
	moveLeft: 'Move left',
	moveRight: 'Move right',
	allRows: 'All rows',
	sortBy: 'Sort by',
	search: 'Search',
	clearSearch: 'Clear',
	everywhere: 'Everywhere',
	oneColumn: 'One column',
	whereToSearch: 'Where to search',
	nothingFound: 'Nothing found.',
	aDisplay: 'Display',
	hiddenColumn: 'Hidden column',
	columnShown: (name: string) => `${name} shown`,
	inRows: (name: string, rows: number) => `${name}, ${rows === 1 ? '1 row' : `${rows} rows`}`,
	noSort: 'No sorting',
	ways: {
		date: { asc: 'Oldest', desc: 'Newest' },
		number: { asc: 'Smallest', desc: 'Largest' },
		text: { asc: 'A to Z', desc: 'Z to A' }
	},
	removeSort: (field: string) => `Stop sorting by ${field}`,
	name: 'Name',
	thenBy: 'Then by',
	optionsOf: (name: string) => `Options for ${name}`,
	chartKind: 'Chart kind',
	bars: 'Bars',
	line: 'Line',
	xAxis: 'Horizontal axis',
	groupDatesBy: 'Group dates by',
	day: 'Day',
	week: 'Week',
	month: 'Month',
	calculation: 'Calculation',
	chartSettings: 'Chart settings',
	filteredOut: 'No row passes the filter.',
	aggregates: {
		count: 'Row count',
		sum: 'Sum',
		avg: 'Average',
		max: 'Highest',
		min: 'Lowest'
	} satisfies Record<Aggregate, string>,
	of: 'Of',
	colourBy: 'Colour by',
	oneSeries: 'One series',
	/** A chart's value: what it calculates, of which field. */
	chartValue: {
		count: (_field: string) => 'Row count',
		sum: (field: string) => `Sum of ${field.toLowerCase()}`,
		avg: (field: string) => `Average ${field.toLowerCase()}`,
		max: (field: string) => `Highest ${field.toLowerCase()}`,
		min: (field: string) => `Lowest ${field.toLowerCase()}`
	} satisfies Record<Aggregate, (field: string) => string>,
	chartName: (value: string, x: string) => `${value} per ${x}`,
	perWeek: 'per week',
	perMonth: 'per month',
	weekOf: (day: string) => `Week of ${day}`,
	perField: (x: string) => `per ${x.toLowerCase()}`,
	byField: (x: string) => `by ${x.toLowerCase()}`,
	rolling: (days: number) => `${days}-day rolling average`,
	/** A chart's settings as its sentence: each tag is a menu, `measured` when it sums a field, `dated` when its axis is a date. */
	chartLine: (measured: boolean, dated: boolean, _field: string) =>
		`<agg>.</agg>${measured ? ' of <y>.</y>' : ''} by <x>.</x>${dated ? ' per <bucketToken>.</bucketToken>' : ''}`,
	chartColour: (field: string | null) => (field === null ? 'One colour' : `Colour by ${field}`),
	noValue: 'No value',
	total: 'Total',
	yes: 'yes',
	no: 'no',
	chartNoAxis: 'Add a date or choice field to draw a chart.',
	chartUnset: 'Pick what to calculate.',
	pickField: 'Pick a field',
	notANumber: 'Not a number',
	goal: 'Goal',
	addGoal: 'Add goal',
	goalOf: (value: string) => `Goal ${value}`,
	left: (value: string) => `${value} left`,
	over: (value: string) => `${value} over`,
	rollingAverage: 'Rolling average',
	noRolling: 'No average',
	rollingOf: (days: number) => `${days}-day average`,
	period: 'Period',
	months: (count: number) => (count === 12 ? '1Y' : `${count}M`),
	allTime: 'All',
	showRows: 'Show rows',
	/** A change against an earlier period; `delta` carries its sign. */
	versus: (
		delta: string,
		day: string | null,
		bucket: 'day' | 'week' | 'month',
		current: boolean,
		partial: boolean,
		yesterday: boolean
	) => {
		if (day !== null) return `${delta} vs ${yesterday ? 'yesterday' : day}`;
		const before = current ? `last ${bucket}` : `the ${bucket} before`;
		return `${delta} vs ${partial ? `the same days ${before}` : before}`;
	},
	noData: 'No data yet. Add a row and it shows up here.',
	noRows: 'No rows yet.',
	showMore: 'Show more',
	addPhotoFields: 'Add photo fields',
	none: 'None',
	untitled: 'Untitled',
	today: 'Today',
	noEntryFields: 'This form has no fields to fill in.',
	lastTime: 'Last time',
	logged: 'Logged',
	pickAnother: (fields: string) => `Pick another ${fields}`,
	newRow: 'New row',
	oneMore: 'One more',
	allFields: 'All fields',
	otherOf: (field: string) => `Another ${field.toLocaleLowerCase('en')}`,
	todays: (field: string) => `Today’s ${field.toLocaleLowerCase('en')}`,
	linesDone: (done: number, planned: number, _noun: string) => `${done} of ${planned} done`,
	planOf: (count: string, values: string) => `${count} of ${values}`,
	between: (from: string, to: string) => `${from} to ${to}`,
	addLine: (noun: string, number: number) => `Add ${noun.toLocaleLowerCase('en')} ${number}`,
	fixLine: (noun: string, number: number) => `Correct ${noun.toLocaleLowerCase('en')} ${number}`,
	removeLine: 'Remove',
	finished: (name: string) => `${name} done`,
	add: 'Add',
	alreadyLogged: 'Already logged',
	missing: (fields: string) => `Missing: ${fields}`,
	unreadable: (fields: string) => `Check ${fields}`,
	todayShort: 'Today',
	ratedBefore: (rating: string) => `already rated ${rating}`,
	ofDay: (day: string) => `${day}:`,
	choiceAdded: (name: string) => `Choice "${name}" added`,
	searchIn: (field: string) => `Search ${field}`,
	newChoice: 'New choice',
	new: 'New'
};

const fr: typeof en = {
	added: (name) => `« ${name} » ajouté`,
	moved: (name) => `« ${name} » déplacé`,
	changed: (name) => `« ${name} » modifié`,
	deleted: (name) => `« ${name} » supprimé`,
	duplicate: 'Dupliquer',
	newDisplay: 'Nouvel affichage',
	displays: 'Affichages',
	moveLeft: 'Déplacer à gauche',
	moveRight: 'Déplacer à droite',
	allRows: 'Toutes les lignes',
	sortBy: 'Trier par',
	search: 'Rechercher',
	clearSearch: 'Effacer',
	everywhere: 'Partout',
	oneColumn: 'Une colonne',
	whereToSearch: 'Où chercher',
	nothingFound: 'Rien trouvé.',
	aDisplay: 'Affichage',
	hiddenColumn: 'Colonne masquée',
	columnShown: (name) => `${name} affichée`,
	inRows: (name, rows) => `${name}, ${rows === 1 ? '1 ligne' : `${rows} lignes`}`,
	noSort: 'Aucun tri',
	ways: {
		date: { asc: 'Anciens', desc: 'Récents' },
		number: { asc: 'Petits', desc: 'Grands' },
		text: { asc: 'A à Z', desc: 'Z à A' }
	},
	removeSort: (field) => `Ne plus trier par ${field}`,
	name: 'Nom',
	thenBy: 'Puis par',
	optionsOf: (name: string) => `Options du champ ${name}`,
	chartKind: 'Type de graphique',
	bars: 'Barres',
	line: 'Courbe',
	xAxis: 'Axe horizontal',
	groupDatesBy: 'Grouper les dates par',
	day: 'Jour',
	week: 'Semaine',
	month: 'Mois',
	calculation: 'Calcul',
	chartSettings: 'Réglages du graphique',
	filteredOut: 'Aucune ligne ne passe le filtre.',
	aggregates: {
		count: 'Nombre de lignes',
		sum: 'Somme',
		avg: 'Moyenne',
		max: 'Maximum',
		min: 'Minimum'
	},
	of: 'Champ',
	colourBy: 'Colorer par',
	oneSeries: 'Une seule série',
	chartValue: {
		count: (_field) => 'Nombre de lignes',
		sum: (field) => `Somme ${deFr(field.toLowerCase())}`,
		avg: (field) => `Moyenne ${deFr(field.toLowerCase())}`,
		max: (field) => `Maximum ${deFr(field.toLowerCase())}`,
		min: (field) => `Minimum ${deFr(field.toLowerCase())}`
	},
	chartName: (value, x) => `${value} par ${x}`,
	perWeek: 'par semaine',
	perMonth: 'par mois',
	weekOf: (day) => `Semaine du ${day}`,
	perField: (x) => `par ${x.toLowerCase()}`,
	byField: (x) => `par ${x.toLowerCase()}`,
	rolling: (days) =>
		plural('fr', days, {
			one: 'moyenne glissante sur # jour',
			other: 'moyenne glissante sur # jours'
		}),
	chartLine: (measured, dated, field) =>
		`<agg>.</agg>${measured ? ` ${/^[aeiouyhàâéèêëîïôûù]/iu.test(field) ? 'd’' : 'de '}<y>.</y>` : ''}${dated ? ' par <bucketToken>.</bucketToken> selon <x>.</x>' : ' par <x>.</x>'}`,
	chartColour: (field) => (field === null ? 'Une couleur' : `Couleur selon ${field}`),
	noValue: 'Sans valeur',
	total: 'Total',
	yes: 'oui',
	no: 'non',
	chartNoAxis: 'Ajoute un champ date ou choix pour tracer un graphique.',
	chartUnset: 'Choisis quoi calculer.',
	pickField: 'Choisis un champ',
	notANumber: 'Ce n’est pas un nombre',
	goal: 'Objectif',
	addGoal: 'Ajouter un objectif',
	goalOf: (value) => `Objectif ${value}`,
	left: (value) => `Reste ${value}`,
	over: (value) => `${value} en trop`,
	rollingAverage: 'Moyenne glissante',
	noRolling: 'Sans moyenne',
	rollingOf: (days) => `Moyenne ${days} j`,
	period: 'Période',
	months: (count) => (count === 12 ? '1 an' : `${count} mois`),
	allTime: 'Tout',
	showRows: 'Voir les lignes',
	versus: (delta, day, bucket, current, partial, yesterday) => {
		if (day !== null) return `${delta} par rapport ${yesterday ? 'à hier' : `au ${day}`}`;
		const week = bucket === 'week';
		const before = `${week ? 'semaine' : 'mois'} ${current ? (week ? 'dernière' : 'dernier') : 'd’avant'}`;
		if (partial) return `${delta} par rapport aux mêmes jours ${week ? 'de la' : 'du'} ${before}`;
		return `${delta} par rapport ${week ? 'à la' : 'au'} ${before}`;
	},
	noData: 'Pas encore de données. Ajoute une ligne pour la voir ici.',
	noRows: 'Aucune ligne pour l’instant.',
	showMore: 'Afficher plus',
	addPhotoFields: 'Ajouter les champs photo',
	none: 'Aucun',
	untitled: 'Sans titre',
	today: 'Aujourd’hui',
	noEntryFields: 'Ce formulaire n’a aucun champ à remplir.',
	lastTime: 'La dernière fois',
	logged: 'Saisi',
	pickAnother: (fields) => `Autre choix : ${fields}`,
	newRow: 'Nouvelle ligne',
	oneMore: 'Encore une',
	allFields: 'Tous les champs',
	otherOf: (field) => `Autre ${field.toLocaleLowerCase('fr')}`,
	todays: (field) => `${field} d’aujourd’hui`,
	linesDone: (done, planned, noun) =>
		`${done} ${feminine(noun) ? 'faite' : 'fait'}${done > 1 ? 's' : ''} sur ${planned}`,
	planOf: (count, values) => `${count} ${deFr(values)}`,
	between: (from, to) => `${from} à ${to}`,
	addLine: (noun, number) => `Ajouter ${theFr(noun)} ${number}`,
	fixLine: (noun, number) => `Corriger ${theFr(noun)} ${number}`,
	removeLine: 'Retirer',
	finished: (name) => `${name} ${feminine(name) ? 'terminée' : 'terminé'}`,
	add: 'Ajouter',
	alreadyLogged: 'Déjà noté',
	missing: (fields) => `Il manque\u00a0: ${fields}`,
	unreadable: (fields) => `Vérifie ${fields}`,
	todayShort: 'Auj.',
	ratedBefore: (rating) => `déjà noté ${rating}`,
	ofDay: (day: string) => `${day}\u00a0:`,
	choiceAdded: (name) => `Choix « ${name} » ajouté`,
	searchIn: (field) => `Rechercher dans ${field}`,
	newChoice: 'Nouveau choix',
	new: 'Nouveau'
};

export default { en, fr };

export const views = area({ en, fr });
