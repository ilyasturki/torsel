import type { DefaultNames } from '../core/actions.ts';
import type { ViewType } from '../core/model.ts';
import { area } from './runtime.ts';

const en: DefaultNames = {
	base: 'Tables',
	field: 'Name',
	table: (number) => `Table ${number}`,
	column: (number) => `Column ${number}`,
	views: { grid: 'Grid', entry: 'Entry', list: 'List', chart: 'Chart' },
	copy: (name) => `${name} copy`
};

const fr: DefaultNames = {
	base: 'Tables',
	field: 'Nom',
	table: (number) => `Table ${number}`,
	column: (number) => `Colonne ${number}`,
	views: { grid: 'Grille', entry: 'Saisie', list: 'Liste', chart: 'Graphique' },
	copy: (name) => `${name} (copie)`
};

export default { en, fr };

/** Default names written into data, in the language of whoever makes the record. */
export const names = area({ en, fr });

const SCREENS_EN: Record<ViewType, string> = {
	grid: 'Rows',
	entry: 'Form',
	list: 'Cards',
	chart: 'Chart'
};

const SCREENS_FR: Record<ViewType, string> = {
	grid: 'Lignes',
	entry: 'Formulaire',
	list: 'Fiches',
	chart: 'Graphique'
};

/** What a kind of view is called on screen, which is not the default name written into data. */
export const screens = area({ en: SCREENS_EN, fr: SCREENS_FR });

/** A view never named shows what it holds, in the current language; the stored name stays. */
export function viewName(view: { name: string; type: ViewType }): string {
	return localized(view.name, [view.type]) ?? view.name;
}

export const isUnnamed = (view: { name: string; type: ViewType }): boolean =>
	localized(view.name, [view.type]) !== null;

/** `viewName` where the view's type is not known: a default name of any of them. */
export function defaultViewName(name: string): string {
	return localized(name, Object.keys(en.views) as ViewType[]) ?? name;
}

function localized(name: string, types: ViewType[]): string | null {
	const [, stem = name, number] = /^(.*?)(?: (\d+))?$/u.exec(name) ?? [];
	const type = types.find((type) => [en, fr].some((set) => set.views[type] === stem));
	if (type === undefined) return null;
	const shown = screens[type];
	return number === undefined ? shown : `${shown} ${number}`;
}
