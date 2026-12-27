import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import { kindServer } from "@earendil-works/pi-roam/v1/testing";
import { api } from "../src/client.ts";
import { Instance } from "../src/contract.ts";
import { messages } from "../src/messages.ts";
import { pangolinPlugin } from "../src/plugin.ts";
import { server } from "../src/server.ts";
import { localSummary } from "../src/summary.ts";

const config = { url: "https://example.org/v1", org: "demo", write: false, publicWrite: true };
const draft = {
	name: "Service",
	hostname: "app.lab.example.org",
	siteId: 12,
	scheme: "http",
	destination: "192.0.2.1",
	port: 8080,
};
const resource = { name: draft.name, domainId: "d", mode: "http", subdomain: "app" };
const target = { siteId: 12, ip: draft.destination, method: "http", port: 8080, mode: "http", enabled: false };
const path = "/v1/public-resource/42";
function fixture(fault = "") {
	const calls: string[] = [];
	const bodies: unknown[] = [];
	let attached = false;
	let protectedResource = false;
	const state = {
		...resource,
		orgId: "demo",
		resourceId: 42,
		fullDomain: draft.hostname,
		ssl: true,
		enabled: false,
		resourcePolicyId: null,
		defaultResourcePolicyId: 7,
	};
	let verified = true;
	const send: typeof fetch = async (input, init) => {
		const url = new URL(String(input));
		const route = url.pathname;
		const reply = (data: unknown) => Response.json({ success: true, data });
		const page = (key: string, items: unknown[]) =>
			reply({ [key]: items, pagination: { page: 1, offset: 0, total: items.length } });
		if (route === "/v1/org/demo/sites") return page("sites", [{ siteId: 12, name: "Home" }]);
		if (route === "/v1/org/demo/domains")
			return page("domains", [
				{ domainId: "root", baseDomain: "example.org", verified: true },
				{ domainId: "d", baseDomain: "lab.example.org", verified },
			]);
		if (route === "/v1/org/demo/private-resources")
			return page("siteResources", fault === "private" ? [{ fullDomain: draft.hostname }] : []);
		if (route === "/v1/org/demo/public-resources" && attached)
			return page("resources", [
				{ ...state, sso: true, passwordId: null, pincodeId: calls.includes(`POST ${path}/pincode`) ? 8 : null },
			]);
		if (route === "/v1/org/demo/users") return page("users", [{ id: "one", username: "Ann" }]);
		if (route === `${path}/users` && init?.method === "GET")
			return reply({ users: protectedResource || fault === "assigned" ? [{ userId: "one", username: "Ann" }] : [] });
		if (route === `${path}/pincode` || route === `${path}/users`) {
			assert.equal(attached, true);
			assert.equal(init?.method, "POST");
			protectedResource = true;
			calls.push(`POST ${route}`);
			return reply({});
		}
		if (route === "/v1/org/demo/public-resources")
			return page(
				"resources",
				fault === "public"
					? [{ fullDomain: draft.hostname.toUpperCase() }]
					: fault === "name"
						? [{ name: draft.name }]
						: [],
			);
		calls.push(`${init?.method} ${route}`);
		if (init?.body) bodies.push(JSON.parse(String(init.body)));
		const row = state;
		const dest = { ...target, resourceId: 42, targetId: 17, authToken: "not-for-output" };
		if (route === "/v1/org/demo/public-resource")
			return reply({ ...row, enabled: true, orgId: fault === "org" ? "other" : "demo" });
		if (route === path && init?.method === "POST")
			return fault === "denied" ? new Response(null, { status: 403 }) : reply(row);
		if (route === path)
			return reply({
				...row,
				enabled: fault === "active" || (attached && fault === "reactivated"),
				ssl: fault !== "tls",
			});
		if (route === `${path}/targets`)
			return page("targets", attached || fault === "occupied" ? [{ ...dest, enabled: fault === "unsafe" }] : []);
		if (route === `${path}/target`) {
			attached = true;
			return reply(dest);
		}
		return new Response(null, { status: 404 });
	};
	return {
		calls,
		bodies,
		send,
		client: api(config, "dummy", send),
		invalidate() {
			verified = false;
		},
	};
}
it("previews without writing, verifies disabled state before attaching and reads back both objects", async () => {
	const { client, calls, bodies } = fixture();
	const plan = await client.createPublic(draft);
	assert.equal(calls.length, 0);
	assert.match(plan.summary, /https:\/\/app.lab.example.org → http:\/\/192.0.2.1:8080/);
	assert.match(localSummary(messages.in(undefined), plan.summary), /Both stay disabled/);
	const result = await plan.execute();
	assert.equal(result.enabled, false);
	assert.equal(result.target.enabled, false);
	assert.ok(!JSON.stringify(result).includes("not-for-output"));
	assert.deepEqual(calls, [
		"PUT /v1/org/demo/public-resource",
		`POST ${path}`,
		`GET ${path}/targets`,
		`GET ${path}`,
		`PUT ${path}/target`,
		`GET ${path}/targets`,
		`GET ${path}`,
	]);
	assert.deepEqual(bodies, [resource, { enabled: false }, target]);
});
it("requires a separate permission, valid site, domain, name and unused address", async () => {
	await assert.rejects(
		api({ ...config, write: true, publicWrite: false }, "dummy", async () => assert.fail()).createPublic(draft),
		/non autorisée/,
	);
	for (const fault of ["private", "public", "name"])
		await assert.rejects(fixture(fault).client.createPublic(draft), /déjà/);
	const f = fixture();
	for (const delta of [
		{ hostname: "*.example.org" },
		{ hostname: "other.org" },
		{ siteId: 99 },
		{ scheme: "tcp" },
		{ port: 0 },
		{ destination: "https://app.example.org" },
	])
		await assert.rejects(f.client.createPublic({ ...draft, ...delta }));
	f.invalidate();
	await assert.rejects(f.client.createPublic(draft), /vérifié/);
	assert.equal(f.calls.length, 0);
});
for (const fault of ["org", "denied", "active", "occupied", "tls", "unsafe", "reactivated"])
	it(`fails closed on ${fault} with no retry or automatic deletion`, async () => {
		const { client, calls } = fixture(fault);
		const plan = await client.createPublic(draft);
		await assert.rejects(plan.execute(), fault === "denied" ? /403/ : /incomplète/);
		assert.equal(
			calls.filter((s) => s === `PUT ${path}/target`).length,
			["unsafe", "reactivated"].includes(fault) ? 1 : 0,
		);
		assert.equal(calls.filter((s) => s.startsWith("DELETE")).length, 0);
	});
it("requires owner opt-in and approval and checks the public draft again before writing", async (t) => {
	const f = fixture();
	const k = await kindServer(
		{ name: pangolinPlugin.name, root: process.cwd(), server: server(async (c) => api(c, "dummy", f.send)) },
		Instance,
		context,
	);
	t.after(() => k.close());
	const owner = await k.person("Owner");
	await k.things.setOwner({ person: owner.person, owner: true }, context);
	const panel = await k.thingIn(k.pi);
	await k.holding(owner, k.pi, panel, async (ref, ctx) => {
		await assert.rejects(ref.createPublic!(draft, ctx), /non autorisée/);
		await ref.configure!(config, ctx);
		const proposal = JSON.parse(await ref.createPublic!(draft, ctx));
		assert.equal(proposal.status, "pending");
		assert.equal(proposal.autoApplyId, undefined);
		assert.equal(f.calls.length, 0);
		const id = ref.pending!.value.id;
		assert.equal(ref.pending!.value.createPublic?.hostname, draft.hostname);
		f.invalidate();
		await assert.rejects(ref.decide!({ id, approve: true }, ctx), /vérifié/);
		assert.equal(f.calls.length, 0);
	});
});
it("applies one public preview via the agent only with owner auto-approval", async (t) => {
	const f = fixture();
	const k = await kindServer(
		{ name: pangolinPlugin.name, root: process.cwd(), server: server(async (c) => api(c, "dummy", f.send)) },
		Instance,
		context,
	);
	t.after(() => k.close());
	const owner = await k.person("Owner");
	await k.things.setOwner({ person: owner.person, owner: true }, context);
	const session = uuidv7() as SessionId;
	const where = await k.workspace(session);
	const panel = await k.thingIn(where);
	await k.role(where, panel, { kind: "person", person: owner.person }, "admin");
	await k.holding(owner, where, panel, async (ref, ctx) => {
		await ref.configure!({ ...config, autoApply: true }, ctx);
	});
	await k.holding({ kind: "worker", session }, where, panel, async (ref, ctx) => {
		const proposal = JSON.parse(await ref.createPublic!(draft, ctx));
		assert.equal(f.calls.length, 0);
		assert.ok(proposal.autoApplyId);
		const apply = () => ref.decide!({ id: proposal.autoApplyId, approve: true }, ctx);
		const result = JSON.parse(await apply());
		assert.equal(result.enabled, false);
		assert.equal(result.target.enabled, false);
		await assert.rejects(apply());
		assert.equal(f.bodies.length, 3);
	});
});

it("registers the public creation verb under its callable Pi Roam name", async () => {
	const { agentTool, toolOfAgent } = await import("@earendil-works/pi-roam/v1");
	const { publicVerb } = await import("../src/worker.ts");
	const name = agentTool(Instance.name, publicVerb);
	assert.equal(name, "edikabe__pangolin__instance__create_public");
	assert.equal(toolOfAgent(name)?.verb, publicVerb);
});
for (const method of ["pin", "users"] as const)
	it(`creates disabled before adding ${method} in one owner-confirmed plan`, async (t) => {
		const f = fixture();
		const k = await kindServer(
			{ name: pangolinPlugin.name, root: process.cwd(), server: server(async (c) => api(c, "dummy", f.send)) },
			Instance,
			context,
		);
		t.after(() => k.close());
		const owner = await k.person("Owner");
		await k.things.setOwner({ person: owner.person, owner: true }, context);
		const panel = await k.thingIn(k.pi);
		await k.holding(owner, k.pi, panel, async (r, x) => {
			const request = { draft, method, ...(method === "users" ? { ids: ["one"] } : {}) };
			await r.configure!({ ...config, access: true, publicWrite: false }, x);
			await assert.rejects(r.createProtected!(request, x));
			await r.configure!({ ...config, access: true, autoApply: true }, x);
			const preview = JSON.parse(await r.createProtected!(request, x));
			assert.equal(preview.autoApplyId, undefined);
			assert.equal(f.calls.length, 0);
			const summary = localSummary(messages.in(undefined), preview.summary);
			assert.match(summary, /disabled before protection/);
			assert.match(summary, method === "pin" ? /six-digit PIN/ : /Ann/);
			assert.doesNotMatch(summary, /No PIN/);
			const result = JSON.parse(await r.authorize!({ id: r.pending!.value.id }, x));
			assert.equal(result.status, "protected");
			assert.equal(typeof result.generated, method === "pin" ? "string" : "undefined");
			assert.equal(f.calls.at(-2), `POST ${path}/${method === "pin" ? "pincode" : "users"}`);
		});
	});
it("does not replace unexpected initial assignments after creation", async () => {
	const f = fixture("assigned");
	const client = api({ ...config, access: true }, "dummy", f.send);
	const p = await client.security({ draft, method: "users", ids: ["one"] });
	await assert.rejects(p.execute());
	assert.equal(
		f.calls.some((c) => c.endsWith("/users")),
		false,
	);
});
