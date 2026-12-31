// An iPhone says "like Mac OS X", and an iPad calls itself a Macintosh, though no Mac can be touched.
const agent = navigator.userAgent;

export const hasCommandKey = /Mac/.test(agent);
export const isMac = /Macintosh/.test(agent) && !navigator.maxTouchPoints;
export const isHandheld = hasCommandKey && !isMac;
