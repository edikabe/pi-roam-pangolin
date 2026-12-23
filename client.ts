import { isIP } from "node:net";
import type { Change, Draft, Removal, Settings } from "./contract.ts";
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
		throw Error("URL HTTPS terminée par /v1 et identifiant d’organisation requis.");
	return { ...c, url: u.href.replace(/\/$/, "") };
}
const groups = {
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
		throw Error("Vérifier le nom, l’adresse IP ou FQDN et le port TCP.");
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
		const prefix = method === "POST" || method === "DELETE" ? c.url : `${c.url}/org/${c.org}`;
		const res = await send(`${prefix}/${path}`, {
			method,
			headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
			redirect: "error",
			signal: AbortSignal.timeout(12000),
			body: body ? JSON.stringify(body) : undefined,
		});
		if (!res.ok)
			throw Error(`Pangolin HTTP ${res.status} ${res.status === 429 ? "— attendre avant de réessayer" : ""}`);
		const j = await res.json();
		if (method === "DELETE" && j?.success === true && !j.error) return;
		if (method === "DELETE" || !j?.data || j.success === false || j.error) throw Error("Réponse Pangolin inattendue");
		return j.data;
	}
	async function list(kind: string) {
		if (!Object.hasOwn(groups, kind)) throw Error("Choisir sites, domains, private ou public");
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
				throw Error("Pagination Pangolin inattendue");
			rows.push(...items.map((r: Row) => select(r, keys)));
			if (rows.length >= pg.total) return rows;
			if (!items.length) break;
		}
		throw Error("Inventaire incomplet");
	}
	async function create(h: Draft) {
		if (!c.write) throw Error("Instance en lecture seule");
		const body = payload(h);
		const site = (await list("sites")).find((r) => r.siteId === h.siteId);
		if (!site) throw Error("Site introuvable");
		const existing = await list("private");
		const hostname = h.web?.hostname.trim().toLowerCase();
		for (const row of existing) {
			if (String(row.name).toLowerCase() === body.name.toLowerCase())
				throw Error("Nom déjà utilisé. Vérifier les ressources privées.");
			if (hostname && String(row.fullDomain).toLowerCase() === hostname) throw Error("Nom DNS privé déjà utilisé.");
			if (
				Array.isArray(row.siteIds) &&
				row.siteIds.includes(h.siteId) &&
				String(row.destination).toLowerCase() === body.destination &&
				(h.web
					? !h.web.allowSharedTarget && row.mode === "http" && row.destinationPort === h.port
					: row.mode !== "http")
			)
				throw Error("Destination déjà utilisée sur ce site. Vérifier les ressources privées.");
		}
		let requestBody: object = body;
		if (h.web) {
			if (
				!hostname ||
				!["http", "https"].includes(h.web.scheme) ||
				!hostname.split(".").every((s) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s))
			)
				throw Error("Nom DNS privé et protocole interne http ou https requis.");
			const domain = (await list("domains"))
				.filter((d) => typeof d.baseDomain === "string" && hostname.endsWith(`.${d.baseDomain.toLowerCase()}`))
				.sort((a, b) => String(b.baseDomain).length - String(a.baseDomain).length)[0];
			if (!domain?.domainId || !domain.verified || domain.failed)
				throw Error("Domaine Pangolin absent ou non vérifié.");
			if ((await list("public")).some((r) => String(r.fullDomain).toLowerCase() === hostname))
				throw Error("Domaine déjà utilisé publiquement.");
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
					throw Error(
						"Création non confirmée ou restrictions inattendues : vérifier dans Pangolin avant toute nouvelle tentative.",
					);
				return select(row, groups.private[2]);
			},
		);
	}
	async function lookup({ kind, id, expectedName }: Change) {
		if ((kind !== "private" && kind !== "public") || !Number.isSafeInteger(id) || id < 1 || !expectedName.trim())
			throw Error("Type private ou public, ID et nom actuel requis");
		const field = kind === "private" ? "siteResourceId" : "resourceId";
		const rows = await list(kind);
		const matches = rows.filter((r) => r[field] === id);
		const row = matches[0];
		if (matches.length !== 1 || !row || row.name !== expectedName)
			throw Error("Ressource absente, ambiguë ou renommée : actualiser la liste.");
		const title = `ressource ${kind === "private" ? "privée" : "publique"} #${id} · ${show(expectedName)}`;
		return { title, row, rows, field, path: `${kind}-resource/${id}`, keys: groups[kind][2] };
	}
	async function update(h: Change) {
		if (!c.edit) throw Error("Modification non autorisée");
		const { title, row, rows, field, path, keys } = await lookup(h);
		const patch: Row = {};
		let newHostname: string | undefined;
		if (h.subdomain !== undefined) {
			if (row.mode !== "http" || !row.domainId || typeof row.fullDomain !== "string")
				throw Error("Ressource web HTTP(S) avec domaine requis");
			const subdomain = h.subdomain.trim().toLowerCase();
			if (!subdomain.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))
				throw Error("Sous-domaine invalide (ex. grafana, sans protocole ni domaine)");
			const domain = (await list("domains")).find((d) => d.domainId === row.domainId);
			if (!domain?.verified || domain.failed || typeof domain.baseDomain !== "string" || !domain.baseDomain)
				throw Error("Domaine Pangolin absent ou non vérifié.");
			const base = domain.baseDomain.toLowerCase();
			const current = row.fullDomain.toLowerCase();
			if (current !== base && !current.endsWith(`.${base}`)) throw Error("Domaine actuel incohérent");
			const hostname = `${subdomain}.${base}`;
			if (hostname.length > 253 || subdomain === base || subdomain.endsWith(`.${base}`))
				throw Error("Saisir uniquement le sous-domaine, sans le domaine de base");
			if (hostname !== current) {
				const other = await list(h.kind === "private" ? "public" : "private");
				if ([...rows, ...other].some((r) => String(r.fullDomain).toLowerCase() === hostname))
					throw Error("Adresse déjà utilisée par une ressource privée ou publique");
				newHostname = hostname;
				patch.subdomain = subdomain;
			}
		}
		if (h.name !== undefined) {
			const name = h.name.trim();
			if (!name || rows.some((r) => r !== row && String(r.name).toLowerCase() === name.toLowerCase()))
				throw Error("Nom vide ou déjà utilisé");
			patch.name = name;
		}
		if (h.enabled !== undefined) patch.enabled = h.enabled;
		if (h.destination !== undefined || h.port !== undefined || h.scheme !== undefined) {
			if (h.kind !== "private" || (row.mode !== "host" && row.mode !== "http"))
				throw Error("Cible modifiable uniquement pour un hôte privé TCP ou web");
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
						if (!/^\d+$/.test(String(row.tcpPortRangeString))) throw Error("Port TCP unique requis");
						patch.tcpPortRangeString = String(h.port);
					}
				}
			}
			if (h.scheme !== undefined) {
				if (row.mode !== "http" || !["http", "https"].includes(h.scheme))
					throw Error("Protocole interne http ou https requis");
				patch.scheme = h.scheme;
			}
		}
		for (const key of Object.keys(patch)) if (row[key] === patch[key]) delete patch[key];
		// Pangolin only recomputes fullDomain when domainId is included.
		if (newHostname) patch.domainId = row.domainId;
		if (!Object.keys(patch).length) throw Error("Aucun changement");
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
				throw Error("Modification non confirmée : actualiser avant tout nouvel essai.");
			return select(result, keys);
		});
	}
	async function remove(h: Removal) {
		if (!c.remove) throw Error("Suppression non autorisée");
		if (h.confirm !== `SUPPRIMER ${h.kind} ${h.id} ${h.expectedName}`)
			throw Error("Confirmation de suppression incorrecte");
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
	return { list, create, update, remove };
}
