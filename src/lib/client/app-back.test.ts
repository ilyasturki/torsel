import { afterEach, expect, it, vi } from 'vitest';

import type { EdgeGestureListenerEvent } from '@capacitor/app';

import { followAppBack, screenLanded } from './app-back.ts';

const listeners = new Map<string, (event: EdgeGestureListenerEvent) => void>();
const navigating = vi.hoisted(() => ({ to: null as object | null }));

vi.mock('@capacitor/app', () => ({
	App: {
		addListener: (name: string, listener: (event: EdgeGestureListenerEvent) => void) => {
			listeners.set(name, listener);
			return Promise.resolve({ remove: vi.fn() });
		},
		minimizeApp: vi.fn()
	}
}));
vi.mock('$app/state', () => ({ navigating }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock('./back.ts', () => ({ topLayer: () => undefined, atSpentGuard: () => false }));
vi.mock('./moves.ts', () => ({ skipMove: { next: false } }));

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	navigating.to = null;
});

async function swipeBack(): Promise<Record<string, unknown>> {
	const style: Record<string, unknown> = {
		removeProperty(name: string) {
			delete style[name];
		}
	};
	vi.stubGlobal('HTMLElement', class {});
	vi.stubGlobal('document', { querySelector: () => ({ style, dataset: {} }) });
	vi.stubGlobal('navigation', { canGoBack: true, entries: () => [], currentEntry: { index: 0 } });
	vi.stubGlobal('history', { back: vi.fn() });
	vi.stubGlobal('matchMedia', () => ({ matches: false }));
	followAppBack();
	await vi.waitFor(() => expect(listeners.has('edgeGesture')).toBe(true));
	vi.useFakeTimers();

	const gesture = listeners.get('edgeGesture')!;
	gesture({ phase: 'start', swipeEdge: 'left' } as EdgeGestureListenerEvent);
	gesture({ phase: 'commit' } as EdgeGestureListenerEvent);
	await vi.advanceTimersByTimeAsync(200);
	expect(history.back).toHaveBeenCalledOnce();
	expect(style.transform).toBe('translateX(100%)');
	return style;
}

it('brings the screen back at once when Back leads to no navigation', async () => {
	const style = await swipeBack();
	await vi.advanceTimersByTimeAsync(100);
	expect(style.transform).toBeUndefined();
});

it('leaves the screen out of sight while a slow navigation is under way', async () => {
	navigating.to = {};
	const style = await swipeBack();
	await vi.advanceTimersByTimeAsync(3000);
	expect(style.transform).toBe('translateX(100%)');
	screenLanded();
	expect(style.transform).toBeUndefined();
});

it('leaves a screen on its way out alone when a second gesture starts', async () => {
	navigating.to = {};
	const style = await swipeBack();
	const gesture = listeners.get('edgeGesture')!;
	gesture({ phase: 'start', swipeEdge: 'left' } as EdgeGestureListenerEvent);
	gesture({ phase: 'progress', progress: 0.5 } as EdgeGestureListenerEvent);
	expect(style.transform).toBe('translateX(100%)');
	screenLanded();
	expect(style.transform).toBeUndefined();
});
