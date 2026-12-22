import type { FieldDef } from '#lib/core/model.ts';
import { ratingScale } from '#lib/core/values.ts';
import { grid as words } from '#lib/i18n/grid.ts';

export function invalidText(field: FieldDef, text: string): string {
	const { invalid } = words;
	switch (field.type) {
		case 'rating': {
			const { min, max } = ratingScale(field);
			return invalid.rating(text, min, max);
		}
		case 'link':
			return invalid.link(text, field.name);
		case 'number':
		case 'currency':
		case 'percent':
		case 'duration':
		case 'date':
		case 'datetime':
		case 'url':
		case 'email':
		case 'phone':
			return invalid[field.type](text);
		default:
			return invalid.other(text);
	}
}
