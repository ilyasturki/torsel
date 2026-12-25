import type { Call } from './discover/client.ts';
import { mcp, post } from './discover/client.ts';

export const account = { email: 'sam@example.com', password: 'sample-scene-not-secret' };

async function connect(origin: string, label: string): Promise<Call> {
	const login = await post(`${origin}/api/auth/login`, { ...account, client: 'device', label });
	const { token } = (await login.json()) as { token: string };
	return mcp(origin, token);
}

function daysAgo(days: number): string {
	const date = new Date();
	date.setDate(date.getDate() - days);
	return date.toLocaleDateString('sv');
}

/** Fills the account's tables through a running server. */
export async function seed(origin: string): Promise<void> {
	const call = await connect(origin, 'Sample data');

	await call('create_table', {
		name: 'Workouts',
		fields: [
			{ name: 'Date', type: 'date' },
			{ name: 'Exercise', type: 'choice', choices: ['Squat', 'Bench press', 'Deadlift'] },
			{ name: 'Weight', type: 'number', unit: 'kg' },
			{ name: 'Reps', type: 'number' }
		]
	});
	const lifts: [string, number][] = [
		['Deadlift', 120],
		['Bench press', 70],
		['Squat', 100]
	];
	await call('add_rows', {
		table: 'Workouts',
		rows: [18, 16, 14, 11, 9, 7, 4, 2].flatMap((days, session) => {
			const [exercise, start] = lifts[session % 3]!;
			return [8, 7, 6].map((reps) => ({
				Date: daysAgo(days),
				Exercise: exercise,
				Weight: start + 2.5 * Math.floor(session / 3),
				Reps: reps
			}));
		})
	});
	await call('update_view', {
		table: 'Workouts',
		view: 'Entry',
		config: { match: ['Exercise'] }
	});

	await call('create_table', {
		name: 'Body weight',
		fields: [
			{ name: 'Date', type: 'date' },
			{ name: 'Weight', type: 'number', unit: 'kg', decimals: 1 }
		]
	});
	await call('add_rows', {
		table: 'Body weight',
		rows: Array.from({ length: 70 }, (_, index) => ({
			Date: daysAgo(69 - index),
			Weight: Number(
				(78.6 - index * 0.066 + Math.sin(index * 1.7) * 0.35 - (index === 69 ? 0.6 : 0)).toFixed(1)
			)
		}))
	});
	await call('create_view', {
		table: 'Body weight',
		name: 'Trend',
		type: 'chart',
		config: {
			kind: 'line',
			x: 'Date',
			bucket: 'day',
			agg: 'avg',
			y: 'Weight',
			rolling: 7,
			goal: 73
		}
	});

	await call('create_table', {
		name: 'Expenses',
		fields: [
			{ name: 'Date', type: 'date' },
			{ name: 'What', type: 'text' },
			{
				name: 'Category',
				type: 'choice',
				choices: ['Groceries', 'Eating out', 'Transport', 'Home']
			},
			{ name: 'Amount', type: 'currency', currency: 'EUR' }
		]
	});
	const spent: [number, string, string, number][] = [
		[21, 'Weekly shop', 'Groceries', 64.3],
		[20, 'Train to Lyon', 'Transport', 48],
		[19, 'Ramen', 'Eating out', 16.5],
		[17, 'Light bulbs', 'Home', 11.9],
		[15, 'Weekly shop', 'Groceries', 57.85],
		[13, 'Metro pass', 'Transport', 86.4],
		[12, 'Pizza with Alex', 'Eating out', 29],
		[10, 'Coffee beans', 'Groceries', 13.5],
		[8, 'Weekly shop', 'Groceries', 72.1],
		[6, 'Shelf brackets', 'Home', 23.4],
		[5, 'Lunch at the market', 'Eating out', 14],
		[3, 'Bike repair', 'Transport', 35],
		[2, 'Bakery', 'Groceries', 7.2]
	];
	await call('add_rows', {
		table: 'Expenses',
		rows: spent.map(([days, What, Category, Amount]) => ({
			Date: daysAgo(days),
			What,
			Category,
			Amount
		}))
	});
	await call('update_view', {
		table: 'Expenses',
		view: 'Grid',
		config: { totals: { Amount: 'sum' }, sort: [{ field: 'Date', dir: 'desc' }] }
	});

	await call('create_table', {
		name: 'Books',
		fields: [
			{ name: 'Title', type: 'text' },
			{ name: 'Finished', type: 'date' },
			{ name: 'Rating', type: 'rating' }
		]
	});
	await call('add_rows', {
		table: 'Books',
		rows: [
			{ Title: 'The Left Hand of Darkness', Finished: daysAgo(40), Rating: 5 },
			{ Title: 'Piranesi', Finished: daysAgo(17), Rating: 4 },
			{ Title: 'A Month in the Country', Finished: daysAgo(4), Rating: 4 }
		]
	});

	await call('create_table', {
		name: 'Runs',
		fields: [
			{ name: 'Date', type: 'date' },
			{ name: 'Distance', type: 'number', unit: 'km', decimals: 1 }
		]
	});
	await call('add_rows', {
		table: 'Runs',
		rows: [33, 29, 26, 22, 19, 15, 12, 8, 5, 1].map((days, index) => ({
			Date: daysAgo(days),
			Distance: 4 + index * 0.4 + (index % 3) * 0.6
		}))
	});

	const claude = await connect(origin, 'Claude');
	await claude('add_rows', {
		table: 'Expenses',
		rows: [
			{ Date: daysAgo(1), What: 'Dinner at Lina’s', Category: 'Eating out', Amount: 42 },
			{ Date: daysAgo(0), What: 'Tram tickets', Category: 'Transport', Amount: 8.6 }
		]
	});
	await claude('create_view', {
		table: 'Expenses',
		name: 'By category',
		type: 'chart',
		config: { kind: 'bar', x: 'Category', agg: 'sum', y: 'Amount' }
	});
}
