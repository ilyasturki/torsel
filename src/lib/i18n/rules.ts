import type { Op, RelativeDay, Total, Past } from '../core/conditions.ts';
import type { DataColor } from '../ui/colors.ts';
import { area } from './runtime.ts';

const en = {
	filter: 'Filter',
	colors: 'Colours',
	filterAndSort: 'Filter and sort',
	keepRows: 'Keep rows where',
	otherCondition: 'Another condition',
	lastDays: 'in the last',
	spans: {
		'past-7-days': '7 days',
		'past-30-days': '30 days',
		'past-3-months': '3 months'
	},
	otherValues: (count: number) => `${count} more`,
	addRule: 'Add rule',
	removeCondition: 'Remove condition',
	removeRule: 'Remove rule',
	moveUp: 'Move up',
	customFormula: 'Custom formula',
	matchChoices: 'Match choice colours',
	scale: 'Colour scale',
	field: 'Field',
	operator: 'Condition',
	value: 'Value',
	from: 'From',
	to: 'To',
	ops: {
		empty: 'is empty',
		filled: 'is not empty',
		is: 'is',
		'is-not': 'is not',
		contains: 'contains',
		'not-contains': 'does not contain',
		starts: 'starts with',
		ends: 'ends with',
		gt: 'is more than',
		gte: 'is at least',
		lt: 'is less than',
		lte: 'is at most',
		between: 'is between',
		'not-between': 'is not between',
		before: 'is before',
		after: 'is after',
		'any-of': 'is any of',
		'none-of': 'is none of',
		checked: 'is checked',
		unchecked: 'is not checked',
		formula: 'custom formula'
	} satisfies Record<Op, string>,
	days: {
		today: 'today',
		yesterday: 'yesterday',
		tomorrow: 'tomorrow',
		'past-week': 'the past week',
		'past-month': 'the past month',
		'past-year': 'the past year'
	} satisfies Record<RelativeDay, string>,
	exactDate: 'exact date',
	pastOption: 'the past…',
	pastCount: 'How many',
	pastUnit: 'Unit',
	pastUnits: { days: 'days', weeks: 'weeks', months: 'months' } satisfies Record<
		Past['unit'],
		string
	>,
	past: {
		days: (n: number) => (n === 1 ? 'the past day' : `the past ${n} days`),
		weeks: (n: number) => (n === 1 ? 'the past week' : `the past ${n} weeks`),
		months: (n: number) => (n === 1 ? 'the past month' : `the past ${n} months`)
	} satisfies Record<Past['unit'], (n: number) => string>,
	totals: {
		count: 'Count',
		sum: 'Sum',
		avg: 'Average',
		min: 'Min',
		max: 'Max',
		checked: 'Checked'
	} satisfies Record<Total, string>,
	noTotal: 'None',
	calculate: 'Calculate',
	colorNames: {
		gray: 'Grey',
		orange: 'Orange',
		amber: 'Amber',
		green: 'Green',
		teal: 'Teal',
		blue: 'Blue',
		violet: 'Violet',
		pink: 'Pink',
		red: 'Red'
	} satisfies Record<DataColor, string>,
	condition: (field: string, op: string, value: string) =>
		value === '' ? `${field} ${op}` : `${field} ${op} ${value}`,
	either: (a: string, b: string) => `${a} and ${b}`,
	quoted: (text: string) => `"${text}"`,
	painted: (rule: string, color: string) => `${rule}: ${color}`,
	choicesOf: (field: string) => `${field}'s choice colours`,
	scaleOf: (field: string) => `${field} scale`,
	total: (total: string, field: string) => `${total} of ${field}`,
	filtersCleared: 'Filters cleared',
	filtersChanged: 'Filter changed',
	colorsChanged: 'Colours changed',
	totalChanged: 'Total changed'
};

const fr: typeof en = {
	filter: 'Filtrer',
	colors: 'Couleurs',
	filterAndSort: 'Filtrer et trier',
	keepRows: 'Garder les lignes où',
	otherCondition: 'Autre condition',
	lastDays: 'dans les derniers',
	spans: {
		'past-7-days': '7 jours',
		'past-30-days': '30 jours',
		'past-3-months': '3 mois'
	},
	otherValues: (count) => (count === 1 ? '1 autre' : `${count} autres`),
	addRule: 'Ajouter une règle',
	removeCondition: 'Retirer la condition',
	removeRule: 'Retirer la règle',
	moveUp: 'Monter',
	customFormula: 'Formule personnalisée',
	matchChoices: 'Couleurs des choix',
	scale: 'Dégradé',
	field: 'Champ',
	operator: 'Condition',
	value: 'Valeur',
	from: 'De',
	to: 'À',
	ops: {
		empty: 'est vide',
		filled: 'n’est pas vide',
		is: 'est',
		'is-not': 'n’est pas',
		contains: 'contient',
		'not-contains': 'ne contient pas',
		starts: 'commence par',
		ends: 'se termine par',
		gt: 'est supérieur à',
		gte: 'vaut au moins',
		lt: 'est inférieur à',
		lte: 'vaut au plus',
		between: 'est entre',
		'not-between': 'n’est pas entre',
		before: 'est avant',
		after: 'est après',
		'any-of': 'est l’un de',
		'none-of': 'n’est aucun de',
		checked: 'est coché',
		unchecked: 'n’est pas coché',
		formula: 'formule personnalisée'
	},
	days: {
		today: 'aujourd’hui',
		yesterday: 'hier',
		tomorrow: 'demain',
		'past-week': 'la semaine passée',
		'past-month': 'le mois passé',
		'past-year': 'l’année passée'
	},
	exactDate: 'date précise',
	pastOption: 'les derniers…',
	pastCount: 'Nombre',
	pastUnit: 'Unité',
	pastUnits: { days: 'jours', weeks: 'semaines', months: 'mois' },
	past: {
		days: (n) => (n === 1 ? 'le dernier jour' : `les ${n} derniers jours`),
		weeks: (n) => (n === 1 ? 'la dernière semaine' : `les ${n} dernières semaines`),
		months: (n) => (n === 1 ? 'le dernier mois' : `les ${n} derniers mois`)
	},
	totals: {
		count: 'Nombre',
		sum: 'Somme',
		avg: 'Moyenne',
		min: 'Min',
		max: 'Max',
		checked: 'Cochés'
	},
	noTotal: 'Aucun',
	calculate: 'Calculer',
	colorNames: {
		gray: 'Gris',
		orange: 'Orange',
		amber: 'Ambre',
		green: 'Vert',
		teal: 'Turquoise',
		blue: 'Bleu',
		violet: 'Violet',
		pink: 'Rose',
		red: 'Rouge'
	},
	condition: (field, op, value) => (value === '' ? `${field} ${op}` : `${field} ${op} ${value}`),
	either: (a, b) => `${a} et ${b}`,
	quoted: (text) => `« ${text} »`,
	painted: (rule, color) => `${rule} : ${color}`,
	choicesOf: (field) => `couleurs des choix de ${field}`,
	scaleOf: (field) => `dégradé sur ${field}`,
	total: (total, field) => `${total} de ${field}`,
	filtersCleared: 'Filtres retirés',
	filtersChanged: 'Filtre modifié',
	colorsChanged: 'Couleurs modifiées',
	totalChanged: 'Total modifié'
};

export default { en, fr };

/** The words of filters, colour rules and totals. */
export const rules = area({ en, fr });
