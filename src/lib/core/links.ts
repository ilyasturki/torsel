/** Who lets the assistant and connected tools call an address the person neither wrote nor accepted: the server, save a real doubt, or the person each time. */
export const LINK_MODES = ['auto', 'ask'] as const;

export type LinkMode = (typeof LINK_MODES)[number];
