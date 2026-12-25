export function decimal(value: number, locale: string): string {
	return value.toLocaleString(locale, { maximumFractionDigits: 1 });
}
