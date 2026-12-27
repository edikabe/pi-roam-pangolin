import assert from "node:assert/strict";
import { it } from "node:test";
import { agentTool, BACKGROUND_CONTEXT as context, toolOfAgent } from "@earendil-works/pi-roam/v1";
import { kindServer } from "@earendil-works/pi-roam/v1/testing";
import { secretFor } from "../src/access.ts";
import { api } from "../src/client.ts";
import { Instance } from "../src/contract.ts";
import { messages } from "../src/messages.ts";
import { pangolinPlugin } from "../src/plugin.ts";
import { server } from "../src/server.ts";
import { localSummary } from "../src/summary.ts";

const config = { url: "https://example.org/v1", org: "demo", write: false, access: true, autoApply: true };
const pin = { id: 1, expectedName: "Demo", method: "pin" } as const;
const admin = { roleId: 1, isAdmin: true, name: "Admin" },
	reader = { roleId: 2, isAdmin: false, name: "Reader" };
function fixture(fault = "") {
	const row = {
		resourceId: 1,
		orgId: "demo",
		name: "Demo",
		fullDomain: "demo.example.org",
		ssl: true,
		mode: "http",
		enabled: false,
		resourcePolicyId: null as number | null,
		defaultResourcePolicyId: 3,
		sso: true,
		passwordId: null as number | null,
		pincodeId: null as number | null,
	};
	let users = [{ userId: "old", username: "Former" }];
	let roles = [admin];
	let writes = 0;
	const send: typeof fetch = async (input, init) => {
		const path = new URL(String(input)).pathname.slice(3);
		const reply = (data: unknown) => Response.json({ success: true, data });
		const page = (key: string, items: unknown[]) =>
			reply({ [key]: items, pagination: { page: 1, total: items.length } });
		if (init?.method === "POST") {
			writes++;
			if (fault === "error") throw Error(String(init.body));
			if (fault === "ignored") return reply({});
			const body = JSON.parse(String(init.body));
			if (path === "/public-resource/1/pincode" && /^\d{6}$/.test(body.pincode)) row.pincodeId = 8;
			else if (path === "/public-resource/1/password" && body.password.length >= 12) row.passwordId = 9;
			else if (path === "/public-resource/1/users") {
				assert.deepEqual(body.userIds, ["new"]);
				users = [{ userId: "new", username: "New" }];
			} else if (path === "/public-resource/1/roles") {
				assert.deepEqual(body.roleIds, [2]);
				roles = [admin, reader];
			} else assert.fail("unexpected write");
			return reply({});
		}
		switch (path) {
			case "/org/demo/public-resources":
				return page("resources", [row]);
			case "/public-resource/1":
				return reply(row);
			case "/org/demo/users":
				return page("users", [{ id: "new", username: "New", email: "omitted" }]);
			case "/org/demo/roles":
				return page("roles", fault === "admins" ? [admin, reader, { ...admin, roleId: 3 }] : [admin, reader]);
			case "/public-resource/1/users":
				return reply({ users });
			case "/public-resource/1/roles":
				return reply({ roles });
			default:
				throw Error(path);
		}
	};
	return { row, send, client: api(config, "dummy", send), writes: () => writes };
}
it("generates fixed-width secrets and rejects invalid input without echoing it", () => {
	assert.match(secretFor("pin") ?? "", /^\d{6}$/);
	assert.match(secretFor("password") ?? "", /^[A-Za-z0-9_-]{32}$/);
	const padded = "0".repeat(6);
	assert.equal(secretFor("pin", padded), padded);
	for (const method of ["pin", "password", "users", "roles"] as const)
		assert.throws(
			() => secretFor(method, "invalid"),
			(e) => !String(e).includes("invalid"),
		);
	assert.throws(() => secretFor("password", "a".repeat(101)));
});
it("refuses disabled permission, active resources, shared policies, absent SSO and ambiguous IDs", async () => {
	const f = fixture();
	const denied = api({ ...config, access: false }, "dummy", f.send);
	await assert.rejects(denied.directory("users"));
	await assert.rejects(denied.security(pin));
	await assert.rejects(denied.list("users"));
	f.row.enabled = true;
	await assert.rejects(f.client.security(pin));
	f.row.enabled = false;
	f.row.resourcePolicyId = 8;
	await assert.rejects(f.client.security(pin));
	f.row.resourcePolicyId = null;
	for (const ids of [undefined, ["1"], ["12"], ["2", "2"]])
		await assert.rejects(f.client.security({ ...pin, method: "roles", ids }));
	f.row.sso = false;
	await assert.rejects(f.client.security({ ...pin, method: "roles", ids: ["2"] }));
	assert.equal(f.writes(), 0);
});
for (const method of ["users", "roles"] as const)
	it(`replaces and reads back ${method} without removing admins or leaking extra fields`, async () => {
		const f = fixture();
		const h = { ...pin, method, ids: [method === "roles" ? "2" : "new"] };
		const p = await f.client.security(h);
		assert.equal(f.writes(), 0);
		assert.doesNotMatch(JSON.stringify(p), /omitted/);
		assert.match(p.summary, method === "roles" ? /Admin.*→.*Admin.*Reader/ : /Former.*→.*New/);
		await p.execute();
		assert.equal(f.writes(), 1);
		await assert.rejects(f.client.security(h));
		const ignored = fixture("ignored");
		await assert.rejects((await ignored.client.security(h)).execute());
	});
for (const fault of ["error", "ignored"])
	it(`fails closed and redacts secret after ${fault}`, async () => {
		const f = fixture(fault);
		const p = await f.client.security({ ...pin, method: "password" });
		const secret = "z".repeat(22);
		await assert.rejects(
			p.execute(secret),
			(e) => !String(e).includes(secret) && !JSON.stringify(e).includes(secret),
		);
		assert.equal(f.writes(), 1);
	});
it("requires owner confirmation even with autoApply, rechecks freshness and returns generated secrets once", async (t) => {
	const f = fixture();
	const k = await kindServer(
		{ name: pangolinPlugin.name, root: process.cwd(), server: server(async (c) => api(c, "dummy", f.send)) },
		Instance,
		context,
	);
	t.after(() => k.close());
	const owner = await k.person("Owner");
	await k.things.setOwner({ person: owner.person, owner: true }, context);
	const other = await k.person("Editor");
	const panel = await k.thingIn(k.pi);
	await k.role(k.pi, panel, { kind: "person", person: other.person }, "admin");
	await k.holding(owner, k.pi, panel, async (r, x) => {
		await r.configure!(config, x);
		const pending = JSON.parse(await r.protect!(pin, x));
		assert.equal(pending.autoApplyId, undefined);
		const id = r.pending!.value.id;
		assert.match(localSummary(messages.in(undefined), pending.summary), /Set a six-digit PIN/);
		await assert.rejects(r.decide!({ id, approve: true }, x));
		await k.holding(other, k.pi, panel, async (ref, c) => {
			await assert.rejects(ref.authorize!({ id }, c), { code: "forbidden" });
		});
		f.row.defaultResourcePolicyId++;
		await assert.rejects(r.authorize!({ id }, x));
		assert.equal(f.writes(), 0);
		await r.protect!(pin, x);
		const next = r.pending!.value.id;
		const run = () => r.authorize!({ id: next }, x);
		const data = JSON.parse(await run());
		assert.match(data.generated, /^\d{6}$/);
		assert.equal(r.pending!.value.id, "");
		await assert.rejects(run());
		assert.equal(f.writes(), 1);
		await r.protect!({ ...pin, method: "password" }, x);
		const chosen = "x".repeat(14);
		const result = JSON.parse(await r.authorize!({ id: r.pending!.value.id, secret: chosen }, x));
		assert.deepEqual(result, { status: "protected" });
		assert.equal(f.row.passwordId, 9);
	});
});
it("maps access verbs to callable names", () => {
	for (const verb of ["access-directory", "protect"]) {
		const tool = agentTool(Instance.name, verb);
		assert.equal(tool, `edikabe__pangolin__instance__${verb.replace("-", "_")}`);
		assert.equal(toolOfAgent(tool)?.verb, verb);
	}
});
it("confirms replacement only if the credential ID changes", async () => {
	const f = fixture();
	f.row.pincodeId = 7;
	const plan = await f.client.security(pin);
	assert.match(localSummary(messages.in(undefined), plan.summary), /Replaces the current secret/);
	await plan.execute("0".repeat(6));
	assert.equal(f.row.pincodeId, 8);
	const unchanged = await f.client.security(pin);
	await assert.rejects(unchanged.execute("1".repeat(6)));
});
it("refuses ambiguous admin retention before role replacement", async () => {
	const f = fixture("admins");
	await assert.rejects(f.client.security({ ...pin, method: "roles", ids: ["2"] }));
	assert.equal(f.writes(), 0);
});
