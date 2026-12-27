import { isIP } from "node:net";
import { accessApi, secretFor } from "./access.ts";
import type { Change, Draft, PublicDraft, Removal, SecurityRequest, Settings } from "./contract.ts";
import { fr, problem } from "./messages.ts";
export function normalize(c: Settings) {
	const u = new URL(c.url.trim());
	if (
		u.protocol !== "https:" ||
		u.username ||
		u.password ||
		u.search ||
		u.hash ||
		(!u.pathname.endsWith("/v1") && !u.pathname.endsWith("/v1/")) ||
		!/^[-\w]+$/.test(c.org)
	)
		throw problem("invalidUrl");
	return { ...c, url: u.href.replace(/\/$/, "") };
}
const groups = {
	users: ["users", "users", "id username"],
	roles: ["roles", "roles", "roleId name isAdmin"],
	domains: ["domains", "domains", "domainId baseDomain verified failed"],
	sites: ["sites", "sites", "siteId niceId name online status type resourceCount"],
	private: [
		"private-resources",
		"siteResources",
		"siteResourceId name niceId mode destination destinationPort scheme ssl fullDomain domainId subdomain alias siteIds siteNames tcpPortRangeString udpPortRangeString disableIcmp enabled status",
	],
	public: [
		"public-resources",
		"resources",
		"resourceId name niceId fullDomain domainId subdomain proxyPort enabled health mode ssl",
	],
} as const;
type Row = Record<string, unknown>;
function select(row: Row, keys: string): Row {
	return Object.fromEntries(keys.split(" ").map((k) => [k, row[k]]));
}
function validate(h: Pick<Draft, "name" | "port" | "destination">) {
	const dest = h.destination.trim().toLowerCase();
	if (
		!h.name.trim() ||
		!Number.isInteger(h.port) ||
		h.port < 1 ||
		h.port > 65535 ||
		!(
			isIP(dest) ||
			(/^[a-z0-9.-]+$/.test(dest) &&
				/[a-z]/.test(dest) &&
				dest.includes(".") &&
				dest.split(".").every((s) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s)))
		)
	)
		throw problem("invalidHost");
	return dest;
}
export function payload(h: Draft) {
	const dest = validate(h);
	return {
		name: h.name.trim(),
		mode: "host",
		siteIds: [h.siteId],
		destination: dest,
		tcpPortRangeString: String(h.port),
		udpPortRangeString: "",
		disableIcmp: true,
		userIds: [],
		roleIds: [],
		clientIds: [],
	};
}
const labels: Record<string, string> = {
	name: "Nom",
	enabled: "Activation",
	destination: "Destination",
	scheme: "Protocole interne",
	destinationPort: "Port interne",
	tcpPortRangeString: "Port TCP",
	subdomain: "Adresse web",
	proxyPort: "Port public",
	fullDomain: "Adresse actuelle",
	mode: "Mode",
	siteNames: "Sites",
	siteIds: "ID des sites",
	udpPortRangeString: "Ports UDP",
	alias: "Alias",
	ssl: "HTTPS",
};
function show(value: unknown): string {
	if (value == null || value === "") return "—";
	if (typeof value === "boolean") return value ? "oui" : "non";
	return JSON.stringify(value).replace(/[\u202a-\u202e\u2066-\u2069]/g, "�");
}
function describe(row: Row) {
	return Object.entries(row)
		.filter(([k, v]) => labels[k] && k !== "subdomain" && k !== "name" && v != null && v !== "")
		.map(([k, v]) => `${labels[k]} : ${show(v)}`)
		.join(" · ");
}
export function api(settings: Settings, key: string, send = fetch) {
	const c = normalize(settings);
	function plan<T>(lines: string[], snapshot: unknown, execute: () => Promise<T>) {
		return {
			summary: [...lines, `Organisation : ${c.org} · ${c.url}`].join("\n"),
			snapshot: JSON.stringify(snapshot),
			execute,
		};
	}
	async function request(
		path: string,
		body?: object,
		method: "GET" | "PUT" | "POST" | "DELETE" = body ? "PUT" : "GET",
	) {
		const prefix =
			path.startsWith("public-resource/") || method === "POST" || method === "DELETE"
				? c.url
				: `${c.url}/org/${c.org}`;
		const res = await send(`${prefix}/${path}`, {
			method,
			headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
			redirect: "error",
			signal: AbortSignal.timeout(12000),
			body: body ? JSON.stringify(body) : undefined,
		});
		if (!res.ok) throw res.status === 429 ? problem("rateLimited") : Error(`Pangolin HTTP ${res.status}`);
		const j = await res.json();
		if (method === "DELETE" && j?.success === true && !j.error) return;
		if (method === "DELETE" || !j?.data || j.success === false || j.error) throw problem("unexpectedResponse");
		return j.data;
	}
	async function list(kind: string) {
		if (kind === "users" || kind === "roles") throw problem("invalidList");
		return inventory(kind);
	}
	async function inventory(kind: string, auth = false) {
		if (!Object.hasOwn(groups, kind)) throw problem("invalidList");
		const [path, field, keys] = groups[kind as keyof typeof groups];
		const rows: Row[] = [];
		for (let page = 1; page <= 100; page++) {
			const offset = rows.length;
			const query = kind === "domains" ? `limit=50&offset=${offset}` : `page=${page}&pageSize=50`;
			const data = await request(`${path}?${query}`);
			const items = data[field];
			const pg = data.pagination;
			if (
				!Array.isArray(items) ||
				!Number.isInteger(pg?.total) ||
				(kind === "domains" ? Number(pg.offset) !== offset : Number(pg.page) !== page)
			)
				throw problem("pagination");
			rows.push(...items.map((r: Row) => select(r, auth ? `${keys} pincodeId passwordId sso` : keys)));
			if (rows.length >= pg.total) return rows;
			if (!items.length) break;
		}
		throw problem("incomplete");
	}
	async function createPublic(h: PublicDraft, notice: string = fr.publicNotice) {
		if (!c.publicWrite) throw problem("notAllowed");
		const ip = validate(h);
		const hostname = h.hostname.trim().toLowerCase();
		const name = h.name.trim();
		if (!["http", "https"].includes(h.scheme)) throw problem("invalidScheme");
		if (
			hostname.length > 253 ||
			!hostname.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
		)
			throw problem("invalidPublicHost");
		const sites = (await list("sites")).filter((s) => s.siteId === h.siteId);
		const site = sites[0];
		if (!site || sites.length !== 1) throw problem("notFound");
		const domains = (await list("domains"))
			.filter(
				(d) =>
					typeof d.baseDomain === "string" &&
					(hostname === d.baseDomain.toLowerCase() || hostname.endsWith(`.${d.baseDomain.toLowerCase()}`)),
			)
			.sort((a, b) => String(b.baseDomain).length - String(a.baseDomain).length);
		const domain = domains[0];
		if (
			!domain ||
			typeof domain.domainId !== "string" ||
			!domain.domainId ||
			domain.verified !== true ||
			domain.failed ||
			(domains[1] && String(domain.baseDomain).length === String(domains[1].baseDomain).length)
		)
			throw problem("missingDomain");
		const subdomain = hostname.slice(0, -String(domain.baseDomain).length - 1);
		if (!subdomain) throw problem("invalidPublicHost");
		const matches = (r: Row) => String(r.fullDomain ?? "").toLowerCase() === hostname;
		if (
			(await list("public")).some((r) => matches(r) || String(r.name).toLowerCase() === name.toLowerCase()) ||
			(await list("private")).some(matches)
		)
			throw problem("publicDuplicate");
		const resource = { name, mode: "http", domainId: domain.domainId, subdomain };
		const target = { siteId: h.siteId, ip, port: h.port, mode: "http", method: h.scheme, enabled: false };
		const address = isIP(ip) === 6 ? `[${ip}]` : ip;
		return plan(
			[
				`${fr.publicHeading} : ${show(name)}`,
				`${fr.site} : ${show(site.name)} (#${h.siteId})`,
				`${fr.address} : https://${hostname} → ${h.scheme}://${address}:${h.port}`,
				notice,
			],
			{ resource, target },
			async () => {
				// 1.28.3 does not accept enabled at creation. Never pass the target in this request.
				try {
					const created = await request("public-resource", resource);
					const id = created.resourceId;
					const path = `public-resource/${id}`;
					const identity = { resourceId: id, orgId: c.org, ...resource, fullDomain: hostname, ssl: true };
					const same = (row: Row, expected: Row) => Object.entries(expected).every(([key, v]) => row?.[key] === v);
					if (!Number.isSafeInteger(id) || id < 1 || !same(created, identity)) throw problem("publicIncomplete");
					const disabled = { ...identity, enabled: false };
					if (!same(await request(path, { enabled: false }, "POST"), disabled)) throw problem("publicIncomplete");
					async function verify(count: number) {
						const data = await request(`${path}/targets?limit=2&offset=0`);
						if (
							!Array.isArray(data.targets) ||
							data.pagination?.total !== count ||
							data.pagination.offset !== 0 ||
							data.targets.length !== count
						)
							throw problem("publicIncomplete");
						const state = await request(path);
						if (!same(state, disabled)) throw problem("publicIncomplete");
						return data.targets;
					}
					await verify(0);
					const added = await request(`${path}/target`, target, "PUT");
					const targetId = added.targetId;
					const expected = { ...target, resourceId: id, targetId };
					if (!Number.isSafeInteger(targetId) || targetId < 1 || !same(added, expected))
						throw problem("publicIncomplete");
					const targets = await verify(1);
					if (!same(targets[0], expected)) throw problem("publicIncomplete");
					return { ...disabled, target: expected };
				} catch (error) {
					if (error instanceof Error && error.message === "Pangolin HTTP 403") throw problem("publicDenied");
					if (error instanceof Error && error.message === fr.rateLimited) throw problem("publicLimited");
					throw problem("publicIncomplete");
				}
			},
		);
	}
	async function create(h: Draft) {
		if (!c.write) throw problem("readOnlyInstance");
		const body = payload(h);
		const site = (await list("sites")).find((r) => r.siteId === h.siteId);
		if (!site) throw problem("notFound");
		const existing = await list("private");
		const hostname = h.web?.hostname.trim().toLowerCase();
		for (const row of existing) {
			if (String(row.name).toLowerCase() === body.name.toLowerCase()) throw problem("duplicateName");
			if (hostname && String(row.fullDomain).toLowerCase() === hostname) throw problem("duplicateDns");
			if (
				Array.isArray(row.siteIds) &&
				row.siteIds.includes(h.siteId) &&
				String(row.destination).toLowerCase() === body.destination &&
				(h.web
					? !h.web.allowSharedTarget && row.mode === "http" && row.destinationPort === h.port
					: row.mode !== "http")
			)
				throw problem("duplicateTarget");
		}
		let requestBody: object = body;
		if (h.web) {
			if (
				!hostname ||
				!["http", "https"].includes(h.web.scheme) ||
				!hostname.split(".").every((s) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s))
			)
				throw problem("invalidWeb");
			const domain = (await list("domains"))
				.filter((d) => typeof d.baseDomain === "string" && hostname.endsWith(`.${d.baseDomain.toLowerCase()}`))
				.sort((a, b) => String(b.baseDomain).length - String(a.baseDomain).length)[0];
			if (!domain?.domainId || !domain.verified || domain.failed) throw problem("missingDomain");
			if ((await list("public")).some((r) => String(r.fullDomain).toLowerCase() === hostname))
				throw problem("publicConflict");
			requestBody = {
				...body,
				mode: "http",
				ssl: h.web.ssl ?? true,
				scheme: h.web.scheme,
				domainId: domain.domainId,
				subdomain: hostname.slice(0, -String(domain.baseDomain).length - 1),
				destinationPort: h.port,
				tcpPortRangeString: "443,80",
			};
		}
		return plan(
			[
				`Créer une ressource privée ${h.web ? "web" : "TCP"} : ${show(body.name)}`,
				`Site : ${show(site.name)} (#${h.siteId})`,
				h.web
					? `Adresse : ${h.web.ssl === false ? "http" : "https"}://${hostname} → ${h.web.scheme}://${body.destination}:${h.port}`
					: `Destination : ${body.destination} · TCP ${h.port}`,
				`TCP : ${h.web ? "443, 80" : h.port} · UDP et ICMP désactivés`,
				`Aucune attribution explicite de droits. Des accès peuvent être hérités.`,
			],
			requestBody,
			async () => {
				const row = await request("private-resource", requestBody);
				if (
					!row.siteResourceId ||
					(h.web
						? row.mode !== "http" ||
							row.destinationPort !== h.port ||
							row.scheme !== h.web.scheme ||
							row.ssl !== (h.web.ssl ?? true) ||
							row.fullDomain !== hostname ||
							String(row.tcpPortRangeString).split(",").sort().join(",") !== "443,80"
						: row.tcpPortRangeString !== body.tcpPortRangeString) ||
					row.destination !== body.destination ||
					row.udpPortRangeString !== "" ||
					row.disableIcmp !== true
				)
					throw problem("creationFailed");
				return select(row, groups.private[2]);
			},
		);
	}
	async function lookup({ kind, id, expectedName }: Change) {
		if ((kind !== "private" && kind !== "public") || !Number.isSafeInteger(id) || id < 1 || !expectedName.trim())
			throw problem("invalidTarget");
		const field = kind === "private" ? "siteResourceId" : "resourceId";
		const rows = await list(kind);
		const matches = rows.filter((r) => r[field] === id);
		const row = matches[0];
		if (matches.length !== 1 || !row || row.name !== expectedName) throw problem("ambiguous");
		const title = `ressource ${kind === "private" ? "privée" : "publique"} #${id} · ${show(expectedName)}`;
		return { title, row, rows, field, path: `${kind}-resource/${id}`, keys: groups[kind][2] };
	}
	async function update(h: Change) {
		if (!c.edit) throw problem("noEdit");
		const { title, row, rows, field, path, keys } = await lookup(h);
		const patch: Row = {};
		let newHostname: string | undefined;
		if (h.subdomain !== undefined) {
			if (row.mode !== "http" || !row.domainId || typeof row.fullDomain !== "string") throw problem("webRequired");
			const subdomain = h.subdomain.trim().toLowerCase();
			if (!subdomain.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))
				throw problem("invalidPrefix");
			const domain = (await list("domains")).find((d) => d.domainId === row.domainId);
			if (!domain?.verified || domain.failed || typeof domain.baseDomain !== "string" || !domain.baseDomain)
				throw problem("missingDomain");
			const base = domain.baseDomain.toLowerCase();
			const current = row.fullDomain.toLowerCase();
			if (current !== base && !current.endsWith(`.${base}`)) throw problem("inconsistent");
			const hostname = `${subdomain}.${base}`;
			if (hostname.length > 253 || subdomain === base || subdomain.endsWith(`.${base}`)) throw problem("prefixOnly");
			if (hostname !== current) {
				const other = await list(h.kind === "private" ? "public" : "private");
				if ([...rows, ...other].some((r) => String(r.fullDomain).toLowerCase() === hostname))
					throw problem("addressUsed");
				newHostname = hostname;
				patch.subdomain = subdomain;
			}
		}
		if (h.name !== undefined) {
			const name = h.name.trim();
			if (!name || rows.some((r) => r !== row && String(r.name).toLowerCase() === name.toLowerCase()))
				throw problem("invalidName");
			patch.name = name;
		}
		if (h.enabled !== undefined) patch.enabled = h.enabled;
		if (h.destination !== undefined || h.port !== undefined || h.scheme !== undefined) {
			if (h.kind !== "private" || (row.mode !== "host" && row.mode !== "http")) throw problem("privateOnly");
			if (h.destination !== undefined || h.port !== undefined) {
				const dest = validate({
					name: h.expectedName,
					destination: h.destination ?? String(row.destination),
					port: h.port ?? 1,
				});
				if (h.destination !== undefined) patch.destination = dest;
				if (h.port !== undefined) {
					if (row.mode === "http") patch.destinationPort = h.port;
					else {
						if (!/^\d+$/.test(String(row.tcpPortRangeString))) throw problem("singlePort");
						patch.tcpPortRangeString = String(h.port);
					}
				}
			}
			if (h.scheme !== undefined) {
				if (row.mode !== "http" || !["http", "https"].includes(h.scheme)) throw problem("invalidScheme");
				patch.scheme = h.scheme;
			}
		}
		for (const key of Object.keys(patch)) if (row[key] === patch[key]) delete patch[key];
		// Pangolin only recomputes fullDomain when domainId is included.
		if (newHostname) patch.domainId = row.domainId;
		if (!Object.keys(patch).length) throw problem("noChanges");
		const diff = Object.entries(patch)
			.filter(([key]) => key !== "domainId")
			.map(([key, v]) =>
				key === "subdomain"
					? `Adresse web : ${show(row.fullDomain)} → ${show(newHostname)}`
					: `${labels[key] ?? key} : ${show(row[key])} → ${show(v)}`,
			);
		return plan([`Modifier la ${title}`, describe(row), ...diff], [row, patch], async () => {
			const result = await request(path, patch, "POST");
			if (
				(newHostname && result.fullDomain !== newHostname) ||
				result[field] !== h.id ||
				Object.keys(patch).some((k) => result[k] !== patch[k])
			)
				throw problem("editFailed");
			return select(result, keys);
		});
	}
	async function remove(h: Removal) {
		if (!c.remove) throw problem("noRemove");
		if (h.confirm !== `SUPPRIMER ${h.kind} ${h.id} ${h.expectedName}`) throw problem("incorrect");
		const { path, row, title } = await lookup(h);
		return plan(
			[
				`Supprimer définitivement la ${title}`,
				describe(row),
				"L’accès via cette ressource sera perdu. Opération irréversible.",
			],
			row,
			async () => {
				await request(path, undefined, "DELETE");
				return { deleted: true, kind: h.kind, id: h.id, name: h.expectedName };
			},
		);
	}
	const access = accessApi(c, { request, inventory: () => inventory("public", true), directory: inventory });
	async function security(h: SecurityRequest) {
		if (!c.access) throw problem("notAllowed");
		if (!("draft" in h)) return access.prepare(h);
		const base = await createPublic(h.draft, fr.protectedNotice);
		const initial = await access.initial(h);
		return {
			summary: [base.summary, ...initial.lines].join("\n"),
			snapshot: JSON.stringify([base.snapshot, h.method, initial.selected]),
			execute: async (secret?: string) => {
				if ((h.method === "pin" || h.method === "password") && !secret) throw problem("invalidSecret");
				secretFor(h.method, secret);
				const resource = await base.execute();
				try {
					const prepared = await access.prepare(
						{
							id: resource.resourceId,
							expectedName: resource.name,
							method: h.method,
							ids: h.ids,
						},
						{ host: resource.fullDomain, selected: initial.selected },
					);
					return await prepared.execute(secret);
				} catch {
					throw problem("accessFailed");
				}
			},
		};
	}
	return { list, create, createPublic, update, remove, security, directory: access.directory };
}
