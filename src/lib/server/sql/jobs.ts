import type { ChartData } from '../../core/chart.ts';
import type { EngineLimits } from '../../core/memory-engine.ts';
import type { ChartConfig, Rec } from '../../core/model.ts';
import type { QueryPage, SqlValue } from '../../core/sql.ts';

export type SqlTask =
	| { kind: 'query'; sql: string; offset: number }
	| { kind: 'formula-problem'; table: string; stored: string }
	| { kind: 'formula-values'; table: string; stored: string }
	| { kind: 'formula-cells'; table: string; fields: string[]; rows: string[] }
	| { kind: 'computed'; table: string }
	| { kind: 'chart'; table: string; config: ChartConfig; only: string[] | null }
	| {
			kind: 'spans';
			table: string;
			config: ChartConfig;
			ranges: [string, string][];
			only: string[] | null;
	  };

export type SqlResult = {
	query: QueryPage;
	'formula-problem': string | null;
	'formula-values': [string, SqlValue][];
	/** `failed` names the asked fields whose formula no row could be worked out for. */
	'formula-cells': { cells: [string, SqlValue[]][]; failed: string[] };
	computed: [string, Record<string, SqlValue>][];
	chart: ChartData | null;
	spans: (number | null)[];
};

export type SqlJob = {
	id: number;
	records: Rec[];
	base: string;
	limits: EngineLimits;
	zone: string | null;
	task: SqlTask;
};

export type SqlReply =
	| { id: number; ok: true; result: SqlResult[SqlTask['kind']] }
	| { id: number; ok: false; error: string };
