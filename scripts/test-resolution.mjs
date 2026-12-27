import { registerHooks } from "node:module";

// A linked Pi Roam SDK may not have its page-testing dev dependencies in its own node_modules.
const local = new Set(["jsdom", "@testing-library/dom", "@testing-library/user-event"]);
registerHooks({
	resolve(specifier, context, next) {
		return next(specifier, local.has(specifier) ? { ...context, parentURL: import.meta.url } : context);
	},
});
