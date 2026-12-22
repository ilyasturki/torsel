import init from '@sqlite.org/sqlite-wasm';

import type { EngineLimits, MemoryEngine } from './memory-engine.ts';
import { memoryEngine } from './memory-engine.ts';

export type { EngineLimits, MemoryEngine } from './memory-engine.ts';

let loading: ReturnType<typeof init> | undefined;

// The same WebAssembly build on every device and on the server: one engine, one set of numbers.
export async function loadEngine(): Promise<(strange?: EngineLimits) => MemoryEngine> {
	const sqlite3 = await (loading ??= init());
	return (strange) => memoryEngine(sqlite3, strange);
}

export async function openEngine(strange?: EngineLimits): Promise<MemoryEngine> {
	return (await loadEngine())(strange);
}
