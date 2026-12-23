import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import React from "react";
import { createRoot } from "react-dom/client";

test("Connexion persists autoApply across panel remounts", async (t) => {
	const { window } = new JSDOM('<div id="root"></div>');
	Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
	const dir = mkdtempSync(`${tmpdir()}/pangolin-view-`);
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	execFileSync("node_modules/.bin/tsc", [
		"--ignoreConfig",
		"--noCheck",
		"--jsx",
		"react",
		"--module",
		"esnext",
		"--outDir",
		dir,
		"web.tsx",
	]);
	const source = readFileSync(`${dir}/web.js`, "utf8");
	const Screen = Function(
		"React",
		"useRef",
		"useState",
		"useAction",
		"Stack",
		"Button",
		"ErrorLine",
		"FormData",
		`${source.slice(source.indexOf("function Screen("))};return Screen`,
	)(
		React,
		React.useRef,
		React.useState,
		() => ({ run: (f) => f({}) }),
		"div",
		() => null,
		() => null,
		window.FormData,
	);
	let config = { url: "https://example.org/v1", org: "demo", edit: true, write: false, autoApply: false };
	const setup = {
		configure: async (c) => {
			config = c;
		},
	};
	const root = createRoot(document.querySelector("#root"));
	t.after(() => {
		React.act(() => root.unmount());
		window.close();
	});
	const render = async (key) =>
		React.act(async () =>
			root.render(
				React.createElement(Screen, { key, held: { data: { config, pending: { id: "" } }, can: { setup } } }),
			),
		);
	const click = async (el) => React.act(async () => el.click());
	const button = (label) => [...document.querySelectorAll("button")].find((x) => x.textContent === label);
	const checkbox = () => document.querySelector("[name=autoApply]");
	await render(0);
	for (const enabled of [true, false]) {
		await click(document.querySelector("summary"));
		await click(checkbox());
		assert.equal(checkbox().checked, enabled);
		const preview = button("Voir le résumé et valider la configuration");
		assert.equal(preview.style.width, "fit-content");
		assert.equal(preview.style.maxWidth, "100%");
		await click(preview);
		assert.equal(button("Voir le résumé et valider la configuration"), undefined);
		assert.equal(button("Confirmer la configuration").style.minHeight, preview.style.minHeight);
		await click(button("Confirmer la configuration"));
		assert.equal(config.autoApply, enabled, "configured value");
		await render(enabled ? "on" : "off");
		assert.equal(checkbox().checked, enabled, "reopening");
	}
});
