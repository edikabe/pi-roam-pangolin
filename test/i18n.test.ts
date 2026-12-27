import assert from "node:assert/strict";
import { it } from "node:test";
import { createLanguage, isChordError } from "@earendil-works/pi-roam/v1";
import { api } from "../src/client.ts";
import { messages } from "../src/messages.ts";
import { localSummary } from "../src/summary.ts";

const en = messages.in(undefined);
const fr = messages.in(
	createLanguage("fr", { catalogs: new Map(), own: new Map(), locales: ["en", "fr"] }, (report) =>
		assert.fail(JSON.stringify(report)),
	),
);
const config = { url: "https://example.org/v1", org: "demo", write: true, edit: true, remove: true };
it("defaults to English, with matching French keys and native refusal messages", async () => {
	const catalogs = messages.translations.map((x) => Object.keys(x.messages).sort());
	assert.deepEqual(catalogs[0], catalogs[1]);
	assert.equal(en("connection"), "Connection");
	assert.equal(fr("connection"), "Connexion");
	const client = api(config, "dummy", async () => new Response(null, { status: 429 }));
	await assert.rejects(client.list("sites"), (error) => {
		assert.ok(isChordError(error));
		assert.deepEqual(error.details, { message: messages.message("rateLimited") });
		assert.match(en.render(messages.message("rateLimited")), /wait before retrying/);
		assert.match(fr.render(messages.message("rateLimited")), /attendre/);
		return true;
	});
});
it("renders the same verified preview for each reader without changing quoted Pangolin values", async () => {
	const name = 'Nom : oui · Activation : non " → oui';
	const target = { kind: "private", id: 7, expectedName: name };
	const row = {
		name,
		siteResourceId: 7,
		enabled: true,
		mode: "http",
		siteNames: [name],
		destination: "192.0.2.1",
		destinationPort: 80,
	};
	const client = api(config, "dummy", async () =>
		Response.json({ data: { siteResources: [row], pagination: { page: 1, total: 1 } } }),
	);
	const plan = await client.update({ ...target, name: "Activation : oui", port: 81, enabled: false });
	assert.equal(localSummary(fr, plan.summary), plan.summary);
	const summary = localSummary(en, plan.summary);
	assert.ok(summary.startsWith(`Edit private resource #7 · ${JSON.stringify(name)}`));
	assert.ok(summary.includes(`Sites: ${JSON.stringify([name])}`));
	assert.ok(summary.includes(`Name: ${JSON.stringify(name)} → "Activation : oui"`));
	assert.match(summary, /Enabled: yes → no/);
	assert.match(summary, /Internal port: 80 → 81/);
	assert.match(summary, /Organization: demo/);
	const deletion = await client.remove({ ...target, confirm: `SUPPRIMER private 7 ${name}` });
	assert.equal(localSummary(fr, deletion.summary), deletion.summary);
	assert.match(localSummary(en, deletion.summary), /This cannot be undone/);
});
it("translates private creation restrictions, preserving site names and ports", async () => {
	const client = api(config, "dummy", async (input) => {
		const sites = String(input).includes("/sites?");
		return Response.json({
			data: {
				sites: [{ siteId: 2, name: "Organisation : oui" }],
				siteResources: [],
				pagination: { page: 1, total: sites ? 1 : 0 },
			},
		});
	});
	const { summary } = await client.create({ name: "Site : oui", siteId: 2, destination: "192.0.2.1", port: 3000 });
	assert.equal(localSummary(fr, summary), summary);
	assert.equal(
		localSummary(en, summary),
		`Create a private TCP resource: "Site : oui"
Site: "Organisation : oui" (#2)
Destination: 192.0.2.1 · TCP 3000
TCP: 3000 · UDP and ICMP disabled
No explicit access grants. Access may be inherited.
Organization: demo · https://example.org/v1`,
	);
});
