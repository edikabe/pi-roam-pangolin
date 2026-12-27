import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer } from "@earendil-works/pi-roam/v1/testing";
import { api } from "../src/client.ts";
import { Instance } from "../src/contract.ts";
import { pangolinPlugin } from "../src/plugin.ts";
import { server } from "../src/server.ts";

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
	writes = 0;
	port = 80;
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
		await assert.rejects(
			ref.configure!({ url: "https://example.org/v1/", org: "test", write: false, autoApply: true }, ctx),
			{
				code: "forbidden",
			},
		);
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
it("allows agent execution only after owner opt-in and still checks previews and permissions", async () => {
	const ann = await k.person("Ann");
	await k.things.setOwner({ person: ann.person, owner: true }, context);
	const session = uuidv7() as SessionId;
	const where = await k.workspace(session);
	const panel = await k.thingIn(where);
	await k.role(where, panel, { kind: "person", person: ann.person }, "admin");
	await k.holding(ann, where, panel, async (owner, ctx) => {
		const config = (autoApply: boolean) =>
			owner.configure!({ url: "https://example.org/v1", org: "demo", write: false, edit: true, autoApply }, ctx);
		await config(false);
		await k.holding({ kind: "worker", session }, where, panel, async (ref, agent) => {
			const t = { kind: "private", id: 7, expectedName: "Grafana" };
			const preview = async () => JSON.parse(await ref.update!({ ...t, port: 81 }, agent));
			const apply = (id: string) => ref.decide!({ id, approve: true }, agent);
			assert.equal((await preview()).autoApplyId, undefined);
			await assert.rejects(apply(ref.pending!.value.id), { code: "forbidden" });
			await config(true);
			await assert.rejects(ref.remove!({ ...t, confirm: "SUPPRIMER private 7 Grafana" }, agent), /non autorisée/);
			const stale = await preview();
			port = 90;
			await assert.rejects(apply(stale.autoApplyId), /modifiées/);
			port = 80;
			const plan = await preview();
			assert.match(plan.summary, /80 → 81/);
			assert.equal(writes, 0);
			await apply(plan.autoApplyId);
			await assert.rejects(apply(plan.autoApplyId));
			const revoked = await preview();
			await config(false);
			await assert.rejects(apply(revoked.autoApplyId), { code: "forbidden" });
			assert.equal(writes, 1);
		});
	});
});
it("persists autoApply after a server reload", async () => {
	const ann = await k.person("Owner");
	await k.things.setOwner({ person: ann.person, owner: true }, context);
	const panel = await k.thingIn(k.pi);
	for (const enabled of [true, false]) {
		await k.holding(ann, k.pi, panel, async (ref, ctx) => {
			await ref.configure!(
				{ url: "https://example.org/v1", org: "demo", edit: true, write: false, autoApply: enabled },
				ctx,
			);
			assert.equal(ref.config!.value.autoApply, enabled, "configured");
		});
		await k.reload();
		await k.holding(ann, k.pi, panel, async (ref, ctx) => {
			assert.equal(ref.config!.value.autoApply, enabled, "after reload");
			const r = JSON.parse(await ref.update!({ kind: "private", id: 7, expectedName: "Grafana", port: 81 }, ctx));
			assert.equal(Boolean(r.autoApplyId), enabled);
		});
	}
});
