let native: { tick(): Promise<void> } | undefined;

if (import.meta.env.APP_BUILD) {
	void import('@capacitor/core').then(({ Capacitor, registerPlugin }) => {
		if (Capacitor.isNativePlatform()) native = registerPlugin('Touch');
	});
}

/** The phone app's light vibration; nothing on the web. */
export function tick(): void {
	void native?.tick();
}
