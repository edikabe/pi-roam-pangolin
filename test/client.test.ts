import assert from "node:assert/strict";
import { it } from "node:test";
import { api, normalize, payload } from "../src/client.ts";

const c = { url: "https://example.org/v1", org: "demo", write: true };
const h = { name: "Service", destination: "192.0.2.1", siteId: 1, port: 3000 };
it("rejects unsafe inputs", () => {
	for (const url of ["http://example.org/v1", "https://user:pass@example.org/v1"])
		assert.throws(() => normalize({ ...c, url }));
	for (const destination of ["*", "192.0.2.0/24", "https://example.org"])
		assert.throws(() => payload({ ...h, destination }));
	assert.throws(() => payload({ ...h, port: 65536 }));
});
it("paginates, filters sensitive fields, creates a single restricted host and rejects duplicates", async () => {
	let writes = 0;
	const send: typeof fetch = async (input, init) => {
		const u = new URL(String(input));
		assert.equal(init?.redirect, "error");
		const page = Number(u.searchParams.get("page"));
		const pagination = { page, total: 2 };
		if (u.pathname.endsWith("/sites"))
			return Response.json({ data: { sites: [{ siteId: page, pubKey: "secret" }], pagination } });
		if (u.pathname.endsWith("/private-resources"))
			return Response.json({
				data: { siteResources: writes ? [{ name: h.name }] : [], pagination: { page, total: writes } },
			});
		assert.equal(init?.method, "PUT");
		assert.equal(u.pathname, "/v1/org/demo/private-resource");
		const body = JSON.parse(String(init.body));
		assert.deepEqual(body, {
			name: "Service",
			mode: "host",
			siteIds: [1],
			destination: h.destination,
			tcpPortRangeString: "3000",
			udpPortRangeString: "",
			disableIcmp: true,
			userIds: [],
			clientIds: [],
			roleIds: [],
		});
		writes++;
		return Response.json({ data: { ...body, siteResourceId: 42 } });
	};
	const client = api(c, "dummy", send);
	const rows = await client.list("sites");
	assert.equal(rows.length, 2);
	assert.ok(!JSON.stringify(rows).includes("secret"));
	const plan = await client.create(h);
	assert.equal(writes, 0);
	assert.match(plan.summary, /TCP 3000/);
	await plan.execute();
	await assert.rejects(client.create(h), /déjà/);
	assert.equal(writes, 1);
});
it("creates HTTPS over HTTP only on a verified private hostname and detects conflicting routes", async () => {
	const web = { hostname: "app.example.org", scheme: "http", allowSharedTarget: true };
	let writes = 0;
	let verified = true;
	let conflict = false;
	const send: typeof fetch = async (input, init) => {
		const path = new URL(String(input)).pathname.split("/").pop();
		const page = (key: string, items: unknown[]) =>
			Response.json({ data: { [key]: items, pagination: { total: items.length, page: 1, offset: 0 } } });
		if (path === "sites") return page("sites", [{ siteId: 1 }]);
		if (path === "private-resources")
			return page("siteResources", [
				{ siteIds: [1], mode: "http", destination: h.destination, destinationPort: 4000 },
				{
					siteIds: [1],
					mode: "http",
					destination: h.destination,
					destinationPort: 3000,
					fullDomain: "original.example.org",
				},
			]);
		if (path === "domains") return page("domains", [{ domainId: "d", baseDomain: "example.org", verified }]);
		if (path === "public-resources") return page("resources", conflict ? [{ fullDomain: web.hostname }] : []);
		assert.equal(path, "private-resource");
		assert.equal(init?.method, "PUT");
		writes++;
		const body = JSON.parse(String(init.body));
		assert.deepEqual(body, {
			...payload(h),
			mode: "http",
			scheme: "http",
			ssl: true,
			domainId: "d",
			subdomain: "app",
			destinationPort: 3000,
			tcpPortRangeString: "443,80",
		});
		return Response.json({ data: { ...body, siteResourceId: 42, fullDomain: web.hostname } });
	};
	const client = api(c, "dummy", send);
	await assert.rejects(client.create({ ...h, web: { ...web, hostname: "original.example.org" } }), /déjà/);
	assert.equal((await (await client.create({ ...h, web })).execute()).fullDomain, web.hostname);
	await assert.rejects(client.create({ ...h, web: { ...web, allowSharedTarget: false }, port: 4000 }), /déjà/);
	await assert.rejects(client.create({ ...h, web: { ...web, hostname: "app.notexample.org" } }), /absent/);
	conflict = true;
	await assert.rejects(client.create({ ...h, web }), /publiquement/);
	verified = false;
	await assert.rejects(client.create({ ...h, web }), /vérifié/);
	assert.equal(writes, 1);
});
const target = { kind: "private", id: 7, expectedName: "Grafana" };
it("checks independent permissions and confirmation before network access", async () => {
	const send: typeof fetch = async () => assert.fail("unexpected request");
	const client = api(c, "dummy", send);
	await assert.rejects(client.update({ ...target, name: "Test" }), /non autorisée/);
	await assert.rejects(client.remove({ ...target, confirm: "SUPPRIMER private 7 Grafana" }), /non autorisée/);
	await assert.rejects(
		api({ ...c, remove: true }, "dummy", send).remove({ ...target, confirm: "SUPPRIMER public 7 Grafana" }),
		/incorrecte/,
	);
});
for (const kind of ["public", "private"]) {
	it(`edits and deletes only a freshly matched ${kind} resource`, async () => {
		let writes = 0;
		const row = {
			name: "Grafana",
			enabled: true,
			[kind === "private" ? "siteResourceId" : "resourceId"]: 7,
			mode: "http",
			destination: "192.0.2.1",
			destinationPort: 80,
			roleIds: [23],
		};
		const send: typeof fetch = async (url, init) => {
			const path = new URL(String(url)).pathname;
			if (init?.method === "GET") {
				assert.equal(path, `/v1/org/demo/${kind}-resources`);
				return Response.json({
					data: { [kind === "private" ? "siteResources" : "resources"]: [row], pagination: { page: 1, total: 1 } },
				});
			}
			assert.equal(path, `/v1/${kind}-resource/7`);
			writes++;
			if (init?.method === "DELETE") {
				assert.equal(init.body, undefined);
				return Response.json({ success: true, data: null });
			}
			assert.equal(init?.method, "POST");
			const patch = JSON.parse(String(init.body));
			assert.deepEqual(patch, kind === "private" ? { destinationPort: 8080, enabled: false } : { enabled: false });
			return Response.json({ success: true, data: { ...row, ...patch } });
		};
		const client = api({ ...c, edit: true, remove: true }, "dummy", send);
		const t = { ...target, kind };
		await assert.rejects(client.update({ ...t, name: "Grafana" }), /Aucun/);
		await assert.rejects(
			client.remove({ ...t, expectedName: "Old", confirm: `SUPPRIMER ${kind} 7 Old` }),
			/renommée/,
		);
		await assert.rejects(client.update({ ...t, port: 99999 }));
		assert.equal(writes, 0);
		const plan = await client.update({ ...t, enabled: false, ...(kind === "private" ? { port: 8080 } : {}) });
		assert.equal(writes, 0);
		assert.match(plan.summary, /oui → non/);
		const result = await plan.execute();
		assert.equal(result.enabled, false);
		assert.ok(!("roleIds" in result));
		const deletion = await client.remove({ ...t, confirm: `SUPPRIMER ${kind} 7 Grafana` });
		assert.equal(writes, 1);
		assert.match(deletion.summary, /irréversible/);
		await deletion.execute();
		assert.equal(writes, 2);
	});
}
for (const kind of ["public", "private"]) {
	it(`changes the ${kind} web prefix only, checking both inventories and the resulting hostname`, async () => {
		const row = {
			name: "Grafana",
			[kind === "private" ? "siteResourceId" : "resourceId"]: 7,
			mode: "http",
			domainId: "d",
			fullDomain: "old.example.org",
			...(kind === "private" ? { subdomain: "old" } : {}),
		};
		let writes = 0;
		const send: typeof fetch = async (url, init) => {
			const path = new URL(String(url)).pathname;
			if (init?.method === "GET") {
				const domains = path.endsWith("/domains");
				const field = domains ? "domains" : path.endsWith("/private-resources") ? "siteResources" : "resources";
				const items = domains
					? [{ domainId: "d", baseDomain: "example.org", verified: true }]
					: path.endsWith(`/${kind}-resources`)
						? [row, { fullDomain: "local.example.org" }]
						: [{ fullDomain: "taken.example.org" }];
				return Response.json({ data: { [field]: items, pagination: { page: 1, offset: 0, total: items.length } } });
			}
			assert.equal(path, `/v1/${kind}-resource/7`);
			assert.equal(init?.method, "POST");
			const patch = JSON.parse(String(init.body));
			assert.deepEqual(patch, { domainId: "d", subdomain: "new.app" });
			writes++;
			return Response.json({
				success: true,
				data: { ...row, ...patch, fullDomain: writes === 1 ? "new.app.example.org" : row.fullDomain },
			});
		};
		const client = api({ ...c, edit: true }, "dummy", send);
		const change = (subdomain: string) => client.update({ ...target, kind, subdomain });
		for (const invalid of ["old", "new.example.org", "bad..name", "*", "https://new", "-bad", "local", "taken"])
			await assert.rejects(change(invalid));
		assert.equal(writes, 0);
		assert.equal((await (await change(" New.App ")).execute()).fullDomain, "new.app.example.org");
		await assert.rejects((await change("new.app")).execute(), /non confirmée/);
		assert.equal(writes, 2);
	});
}
