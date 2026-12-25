import type { site } from '#lib/i18n/site.ts';

export type Words = typeof site;

export function decimal(value: number, locale: string, digits: number): string {
	return value.toLocaleString(locale, {
		minimumFractionDigits: digits,
		maximumFractionDigits: digits
	});
}
