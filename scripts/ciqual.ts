// Builds src/lib/server/lookup/ciqual.json from Anses's Ciqual 2025 table (CC BY 4.0).
// Run: node scripts/ciqual.ts [dir holding the XML files], else they are downloaded.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const RECORD = 'https://zenodo.org/api/records/17550133/files';
const FILES = { alim: 'alim_2025_11_03.xml', compo: 'compo_2025_11_03.xml' };

// Energy under EU regulation 1169/2011 and protein by Jones's factor, each with Ciqual's fallback.
const KCAL = ['328', '333'];
const PROTEIN = ['25000', '25003'];

async function read(file: string): Promise<string> {
	const dir = process.argv[2];
	if (dir !== undefined) return readFile(join(dir, file), 'utf8');
	const answer = await fetch(`${RECORD}/${file}/content`);
	if (!answer.ok) throw new Error(`${file}: ${answer.status}`);
	return answer.text();
}

const tag = (block: string, name: string): string =>
	(new RegExp(`<${name}>([^<]*)</${name}>`, 'u').exec(block)?.[1] ?? '')
		.replaceAll('&apos;', "'")
		.replaceAll('&quot;', '"')
		.replaceAll('&lt;', '<')
		.replaceAll('&gt;', '>')
		.replaceAll('&amp;', '&')
		.trim();

/** `12,5`, `< 0,5` or `traces` as a number; null for a value Ciqual does not give. */
function amount(text: string): number | null {
	if (text === 'traces') return 0;
	const value = Number(text.replace('<', '').replace(',', '.').trim());
	return text === '' || text === '-' || !Number.isFinite(value) ? null : value;
}

const values = new Map<string, number>();
for (const block of (await read(FILES.compo)).split('</COMPO>')) {
	const code = tag(block, 'const_code');
	if (!KCAL.includes(code) && !PROTEIN.includes(code)) continue;
	const value = amount(tag(block, 'teneur'));
	if (value !== null) values.set(`${tag(block, 'alim_code')} ${code}`, value);
}

const first = (food: string, codes: string[]): number | null =>
	codes.map((code) => values.get(`${food} ${code}`)).find((value) => value !== undefined) ?? null;

const foods: [number, string, string, number | null, number | null][] = [];
for (const block of (await read(FILES.alim)).split('</ALIM>')) {
	const code = tag(block, 'alim_code');
	if (code === '') continue;
	const kcal = first(code, KCAL);
	const protein = first(code, PROTEIN);
	if (kcal === null && protein === null) continue;
	foods.push([Number(code), tag(block, 'alim_nom_fr'), tag(block, 'alim_nom_eng'), kcal, protein]);
}

const out = new URL('../src/lib/server/lookup/ciqual.json', import.meta.url);
await writeFile(out, `[\n${foods.map((food) => JSON.stringify(food)).join(',\n')}\n]\n`);
console.log(`${foods.length} foods`);
