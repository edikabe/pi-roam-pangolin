import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer } from "@earendil-works/pi-roam/v1/testing";
import { api } from "../client.ts";
import { Instance } from "../contract.ts";
import { pangolinPlugin } from "../plugin.ts";
import { server } from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let writes = 0;
let port = 80;
const facet = server(async (c) =>
	api(c, "dummy", async (_url, init) => {
		const row = { name: "Grafana", siteResourceId: 7, mode: "http", destination: "192.0.2.1", destinationPort: port };
		if (init?.method === "GET")
			return Response.json({ data: { siteResources: [row], pagination: { page: 1, total: 1 } } });
		writes++;
		return Response.json({ data: { ...row, ...JSON.parse(String(init?.body)) } });
	}),
);
let k: KindServer<typeof Instance>;
beforeEach(async () => {
	k = await kindServer({ name: pangolinPlugin.name, root: ROOT, server: facet }, Instance, context);
});
afterEach(() => k.close());

it("starts read-only and prevents non-owner configuration", async () => {
	const ann = await k.person("Ann");
	const panel = await k.thingIn(k.pi);
	await k.role(k.pi, panel, { kind: "person", person: ann.person }, "admin");
	await k.holding(ann, k.pi, panel, async (ref, ctx) => {
		assert.equal(ref.config!.value.write, false);
		const t = { kind: "private", id: 7, expectedName: "Grafana" };
		await assert.rejects(ref.update!({ ...t, name: "Test" }, ctx), /non autorisée/);
		await assert.rejects(ref.remove!({ ...t, confirm: "SUPPRIMER private 7 Grafana" }, ctx), /non autorisée/);
		await assert.rejects(ref.configure!({ url: "https://example.org/v1/", org: "test", write: false }, ctx), {
			code: "forbidden",
		});
		await assert.rejects(ref.create!({ name: "Test", port: 80, destination: "example.org", siteId: 1 }, ctx));
	});
});
it("requires approval of one exact, fresh preview before sending a write", async () => {
	const ann = await k.person("Ann");
	await k.things.setOwner({ person: ann.person, owner: true }, context);
	const panel = await k.thingIn(k.pi);
	await k.holding(ann, k.pi, panel, async (ref, ctx) => {
		await ref.configure!({ url: "https://example.org/v1", org: "demo", write: false, edit: true }, ctx);
		const preview = async () => {
			const r = JSON.parse(await ref.update!({ kind: "private", id: 7, expectedName: "Grafana", port: 81 }, ctx));
			assert.equal(r.status, "pending");
			assert.match(r.summary, /80 → 81/);
			return ref.pending!.value.id;
		};
		const decide = (id: string, approve = true) => ref.decide!({ id, approve }, ctx);
		const first = await preview();
		await assert.rejects(decide("unknown"));
		await decide(first, false);
		await assert.rejects(decide(first));
		const second = await preview();
		port = 90;
		await assert.rejects(decide(second), /modifiées/);
		port = 80;
		const last = await preview();
		assert.equal(writes, 0);
		await decide(last);
		await assert.rejects(decide(last));
		assert.equal(writes, 1);
	});
});
