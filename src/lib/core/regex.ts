// The native engine can't be stopped: a stored pattern such as `(a+)+$` would hold the page for good.
import { Interrupted, PATTERN, spend } from './patience.ts';

type Test = (char: string) => boolean;

type Node =
	| { kind: 'one'; test: Test }
	| { kind: 'all'; items: Node[] }
	| { kind: 'any'; items: Node[] }
	| {
			kind: 'repeat';
			item: Node;
			min: number;
			max: number;
			lazy: boolean;
			groups: [number, number];
	  }
	| { kind: 'group'; index: number; item: Node }
	| { kind: 'look'; item: Node; behind: boolean; not: boolean }
	| { kind: 'back'; groups: () => number[] }
	| { kind: 'edge'; at: 'start' | 'end' | 'word' | 'inside' };

type Step =
	| { op: 'one'; test: Test; by: 1 | -1 }
	| { op: 'split'; first: number; other: number }
	| { op: 'jump'; to: number }
	| { op: 'save'; slot: number }
	| { op: 'clear'; from: number; to: number }
	| { op: 'moved'; slot: number }
	| { op: 'look'; not: boolean; end: number }
	| { op: 'back'; groups: number[]; by: 1 | -1 }
	| { op: 'edge'; at: 'start' | 'end' | 'word' | 'inside' }
	| { op: 'done' };

// What a pattern may unroll to, `{n}` written out n times.
const MAX_STEPS = 20_000;
const MAX_TRAIL = 8_000_000;

const WORD = /^\w$/u;
const isWord = (char: string | undefined): boolean => char !== undefined && WORD.test(char);

function testOf(source: string): Test {
	const native = new RegExp(`^(?:${source})$`, 'u');
	return (char) => native.test(char);
}

/** Reads a pattern the native engine already took: only its shape is left to find. */
class Reader {
	public groups = 0;
	private at = 0;
	private readonly names = new Map<string, number[]>();

	public constructor(private readonly source: string) {}

	public read(): Node {
		const node = this.either();
		if (this.at < this.source.length) throw new SyntaxError();
		return node;
	}

	private take(text: string): boolean {
		if (!this.source.startsWith(text, this.at)) return false;
		this.at += text.length;
		return true;
	}

	private until(end: string): string {
		const close = this.source.indexOf(end, this.at);
		const text = this.source.slice(this.at, close);
		this.at = close + end.length;
		return text;
	}

	private either(): Node {
		const items = [this.sequence()];
		while (this.take('|')) items.push(this.sequence());
		return items.length === 1 ? items[0] : { kind: 'any', items };
	}

	private sequence(): Node {
		const items: Node[] = [];
		while (this.at < this.source.length && !'|)'.includes(this.source[this.at])) {
			const before = this.groups;
			const item = this.atom();
			items.push(this.repeated(item, [before + 1, this.groups]));
		}
		return items.length === 1 ? items[0] : { kind: 'all', items };
	}

	private repeated(item: Node, groups: [number, number]): Node {
		let min: number;
		let max = Infinity;
		if (this.take('*')) min = 0;
		else if (this.take('+')) min = 1;
		else if (this.take('?')) [min, max] = [0, 1];
		else if (this.take('{')) {
			const [least, most] = this.until('}').split(',');
			min = Number(least);
			if (most === undefined) max = min;
			else if (most !== '') max = Number(most);
		} else return item;
		return { kind: 'repeat', item, min, max, lazy: this.take('?'), groups };
	}

	private inner(): Node {
		const node = this.either();
		if (!this.take(')')) throw new SyntaxError();
		return node;
	}

	private atom(): Node {
		if (this.take('^')) return { kind: 'edge', at: 'start' };
		if (this.take('$')) return { kind: 'edge', at: 'end' };
		if (this.take('\\b')) return { kind: 'edge', at: 'word' };
		if (this.take('\\B')) return { kind: 'edge', at: 'inside' };
		if (this.take('(')) return this.group();
		if (this.source[this.at] === '[') return { kind: 'one', test: testOf(this.set()) };
		if (this.source[this.at] === '\\') return this.escape();
		const char = String.fromCodePoint(this.source.codePointAt(this.at) as number);
		this.at += char.length;
		return { kind: 'one', test: char === '.' ? testOf('.') : (one) => one === char };
	}

	private group(): Node {
		if (this.take('?:')) return this.inner();
		if (this.take('?=')) return { kind: 'look', item: this.inner(), behind: false, not: false };
		if (this.take('?!')) return { kind: 'look', item: this.inner(), behind: false, not: true };
		if (this.take('?<=')) return { kind: 'look', item: this.inner(), behind: true, not: false };
		if (this.take('?<!')) return { kind: 'look', item: this.inner(), behind: true, not: true };
		const index = (this.groups += 1);
		if (this.take('?<')) {
			const name = this.until('>');
			this.names.set(name, [...(this.names.get(name) ?? []), index]);
		} else if (this.source[this.at] === '?') {
			throw new SyntaxError();
		}
		return { kind: 'group', index, item: this.inner() };
	}

	private set(): string {
		const from = this.at;
		this.at += 1;
		while (this.source[this.at] !== ']') this.at += this.source[this.at] === '\\' ? 2 : 1;
		this.at += 1;
		return this.source.slice(from, this.at);
	}

	private escape(): Node {
		if (this.take('\\k<')) {
			const name = this.until('>');
			return { kind: 'back', groups: () => this.names.get(name) ?? [] };
		}
		const back = /^\\([1-9]\d*)/u.exec(this.source.slice(this.at, this.at + 12));
		if (back !== null) {
			this.at += back[0].length;
			return { kind: 'back', groups: () => [Number(back[1])] };
		}
		const code =
			/^\\(?:[pP]\{[^}]*\}|u\{[^}]*\}|u[dD][89abAB][0-9a-fA-F]{2}\\u[dD][c-fC-F][0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|c[a-zA-Z]|.)/su.exec(
				this.source.slice(this.at, this.at + 80)
			);
		if (code === null) throw new SyntaxError();
		this.at += code[0].length;
		return { kind: 'one', test: testOf(code[0]) };
	}
}

class Writer {
	public readonly steps: Step[] = [];
	private work = 0;

	public constructor(public slots: number) {}

	private put<T extends Step>(step: T): T {
		this.count();
		this.steps.push(step);
		return step;
	}

	private count(): void {
		this.work += 1;
		if (this.work > MAX_STEPS) throw new RangeError();
	}

	public write(node: Node, by: 1 | -1): void {
		switch (node.kind) {
			case 'one':
				this.put({ op: 'one', test: node.test, by });
				break;
			case 'all':
				for (const item of by === 1 ? node.items : node.items.toReversed()) this.write(item, by);
				break;
			case 'any':
				this.either(node.items, by);
				break;
			case 'group':
				this.put({ op: 'save', slot: node.index * 2 + (by === 1 ? 0 : 1) });
				this.write(node.item, by);
				this.put({ op: 'save', slot: node.index * 2 + (by === 1 ? 1 : 0) });
				break;
			case 'look': {
				const look = this.put({ op: 'look', not: node.not, end: 0 });
				this.write(node.item, node.behind ? -1 : 1);
				this.put({ op: 'done' });
				look.end = this.steps.length;
				break;
			}
			case 'back':
				this.put({ op: 'back', groups: node.groups(), by });
				break;
			case 'edge':
				this.put({ op: 'edge', at: node.at });
				break;
			case 'repeat':
				this.repeat(node, by);
		}
	}

	private either(items: Node[], by: 1 | -1): void {
		const ends: { to: number }[] = [];
		for (const [index, item] of items.entries()) {
			if (index === items.length - 1) {
				this.write(item, by);
				break;
			}
			const split = this.put({ op: 'split', first: this.steps.length + 1, other: 0 });
			this.write(item, by);
			ends.push(this.put({ op: 'jump', to: 0 }));
			split.other = this.steps.length;
		}
		for (const end of ends) end.to = this.steps.length;
	}

	private repeat(node: Extract<Node, { kind: 'repeat' }>, by: 1 | -1): void {
		const [from, to] = node.groups;
		const once = (): void => {
			this.count();
			if (from <= to) this.put({ op: 'clear', from: from * 2, to: to * 2 + 1 });
			this.write(node.item, by);
		};
		for (let i = 0; i < node.min; i += 1) once();
		if (node.max === node.min) return;

		const slot = this.slots;
		this.slots += 1;
		const leave: Extract<Step, { op: 'split' }>[] = [];
		const again = (): void => {
			leave.push(this.put({ op: 'split', first: 0, other: 0 }));
			const body = this.steps.length;
			leave[leave.length - 1].first = body;
			this.put({ op: 'save', slot });
			once();
			// A turn that took nothing would take nothing forever.
			this.put({ op: 'moved', slot });
		};
		if (node.max === Infinity) {
			const start = this.steps.length;
			again();
			this.put({ op: 'jump', to: start });
		} else {
			for (let i = node.min; i < node.max; i += 1) again();
		}
		for (const split of leave) {
			split.other = this.steps.length;
			if (node.lazy) [split.first, split.other] = [split.other, split.first];
		}
	}
}

/** Where each group starts and ends, two by two, the whole match first; -1 for one that took no part. */
type Marks = number[];

type Found = { start: number; end: number; groups: (string | undefined)[] };

/** A RegExp with the flags `gu` and no `lastIndex`, as far as the functions use one. */
export class Pattern {
	private readonly steps: Step[];
	private readonly slots: number;
	private readonly groups: number;

	/** Throws a SyntaxError on what the native engine refuses, an Interrupted on what only this one does. */
	public constructor(source: string) {
		new RegExp(source, 'u');
		const reader = new Reader(source);
		try {
			const node = reader.read();
			const writer = new Writer(reader.groups * 2 + 2);
			writer.write(node, 1);
			this.groups = reader.groups;
			this.steps = [...writer.steps, { op: 'done' }];
			this.slots = writer.slots;
		} catch {
			throw new Interrupted(PATTERN);
		}
	}

	public test(text: string): boolean {
		return this.find(Array.from(text), 0) !== null;
	}

	public exec(text: string): (string | undefined)[] | null {
		return this.find(Array.from(text), 0)?.groups ?? null;
	}

	public [Symbol.replace](text: string, put: (...found: unknown[]) => string): string {
		const from = Array.from(text);
		let out = '';
		let at = 0;
		for (
			let found = this.find(from, 0);
			found !== null;
			found = this.find(from, found.end > found.start ? found.end : found.end + 1)
		) {
			out += from.slice(at, found.start).join('') + put(...found.groups, found.start);
			at = found.end;
		}
		return out + from.slice(at).join('');
	}

	/** The first match at or after `from`, counted in characters; the whole match is the first group. */
	private find(text: string[], from: number): Found | null {
		for (let start = from; start <= text.length; start += 1) {
			const marks: Marks = Array.from({ length: this.slots }, () => -1);
			const end = this.run(0, text, start, marks);
			if (end < 0) continue;
			[marks[0], marks[1]] = [start, end];
			const groups = Array.from({ length: this.groups + 1 }, (_, index) => {
				const [first, last] = [marks[index * 2], marks[index * 2 + 1]];
				return first < 0 || last < 0 ? undefined : text.slice(first, last).join('');
			});
			return { start, end, groups };
		}
		return null;
	}

	/** Where the match that starts at `pos` ends, -1 without one; `marks` is left as it was then. */
	private run(from: number, text: string[], pos: number, marks: Marks): number {
		// Two by two: a step to go back to with its place, or a mark to undo with its value.
		const trail: number[] = [];
		const set = (slot: number, value: number): void => {
			trail.push(-1 - slot, marks[slot]);
			marks[slot] = value;
		};
		let at = from;

		for (;;) {
			spend();
			const step = this.steps[at];
			let ok = true;
			at += 1;

			switch (step.op) {
				case 'done':
					return pos;
				case 'one': {
					const char = text[step.by === 1 ? pos : pos - 1];
					ok = char !== undefined && step.test(char);
					if (ok) pos += step.by;
					break;
				}
				case 'split':
					trail.push(step.other, pos);
					at = step.first;
					break;
				case 'jump':
					at = step.to;
					break;
				case 'save':
					set(step.slot, pos);
					break;
				case 'clear':
					for (let slot = step.from; slot <= step.to; slot += 1) {
						if (marks[slot] >= 0) set(slot, -1);
					}
					break;
				case 'moved':
					ok = marks[step.slot] !== pos;
					break;
				case 'edge':
					ok = this.edge(step.at, text, pos);
					break;
				case 'look': {
					const before = [...marks];
					ok = this.run(at, text, pos, marks) >= 0 !== step.not;
					for (const [slot, value] of before.entries()) {
						if (marks[slot] === value) continue;
						const found = marks[slot];
						marks[slot] = value;
						if (ok && !step.not) set(slot, found);
					}
					at = step.end;
					break;
				}
				case 'back': {
					const group = step.groups.find(
						(index) => marks[index * 2] >= 0 && marks[index * 2 + 1] >= 0
					);
					if (group === undefined) break;
					const first = marks[group * 2];
					const size = marks[group * 2 + 1] - first;
					const start = step.by === 1 ? pos : pos - size;
					ok = start >= 0 && start + size <= text.length;
					for (let i = 0; ok && i < size; i += 1) {
						spend();
						ok = text[start + i] === text[first + i];
					}
					if (ok) pos += size * step.by;
				}
			}

			if (ok) {
				if (trail.length > MAX_TRAIL) throw new Interrupted(PATTERN);
				continue;
			}
			for (;;) {
				if (trail.length === 0) return -1;
				const value = trail.pop() as number;
				const key = trail.pop() as number;
				if (key >= 0) {
					at = key;
					pos = value;
					break;
				}
				marks[-1 - key] = value;
			}
		}
	}

	private edge(at: 'start' | 'end' | 'word' | 'inside', text: string[], pos: number): boolean {
		if (at === 'start') return pos === 0;
		if (at === 'end') return pos === text.length;
		return (isWord(text[pos - 1]) !== isWord(text[pos])) === (at === 'word');
	}
}
