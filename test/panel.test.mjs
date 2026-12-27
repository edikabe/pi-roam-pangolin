import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { createLanguage } from "@earendil-works/pi-roam/v1";
import { JSDOM } from "jsdom";
import React from "react";
import { createRoot } from "react-dom/client";
import { messages } from "../src/messages.ts";
import { fieldLabel, localSummary } from "../src/summary.ts";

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
		"src/inventory.tsx",
	]);
	const source = readFileSync(`${dir}/inventory.js`, "utf8");
	let locale = "fr";
	const useMessages = () => ({
		locale,
		t: messages.in(
			createLanguage(locale, { catalogs: new Map(), own: new Map(), locales: ["en", "fr"] }, assert.fail),
		),
	});
	const Screen = Function(
		"useMessageText",
		"messageOf",
		"messages",
		"useMessages",
		"localSummary",
		"fieldLabel",
		"React",
		"useEffect",
		"useRef",
		"useState",
		"useAction",
		"Stack",
		"Button",
		"ErrorLine",
		"FormData",
		`${source.slice(source.indexOf("function Screen(")).replace("export function Inventory", "function Inventory")};return Screen`,
	)(
		() => messages.render,
		() => undefined,
		messages,
		useMessages,
		localSummary,
		fieldLabel,
		React,
		React.useEffect,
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
		const publicWrite = document.querySelector("[name=publicWrite]");
		assert.equal(publicWrite.checked, !enabled);
		await click(publicWrite);
		const access = document.querySelector("[name=access]");
		assert.equal(access.checked, !enabled);
		await click(access);
		assert.equal(checkbox().checked, enabled);
		const preview = button("Voir le résumé et valider la configuration");
		assert.equal(preview.style.width, "fit-content");
		assert.equal(preview.style.maxWidth, "100%");
		await click(preview);
		assert.equal(button("Voir le résumé et valider la configuration"), undefined);
		assert.equal(button("Confirmer la configuration").style.minHeight, preview.style.minHeight);
		locale = "en";
		await render(enabled ? 0 : "on");
		assert.equal(document.querySelector("summary").textContent, "Connection");
		assert.ok(document.body.textContent.includes(enabled ? "not allowed → allowed" : "allowed → not allowed"));
		await click(button("Confirm configuration"));
		locale = "fr";
		assert.equal(config.autoApply, enabled, "configured value");
		assert.equal(config.publicWrite, enabled);
		assert.equal(config.access, enabled);
		assert.equal(config.write, false);
		await render(enabled ? "on" : "off");
		assert.equal(checkbox().checked, enabled, "reopening");
	}
});
