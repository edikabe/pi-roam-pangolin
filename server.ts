import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { callerKeyOf, defineFacet, forbidden, invalid } from "@earendil-works/pi-roam/v1";
import { OwnerAccess, thingServer } from "@earendil-works/pi-roam/v1/server";
import { api, normalize } from "./client.ts";
import { Config, Instance, type Pending, Proposal, type Settings } from "./contract.ts";
import { pangolinPlugin as p } from "./plugin.ts";

const Value = p.thingValue(Instance, "settings", {
	version: 3,
	migrate: (old, from) => ({
		...(old as Settings),
		...(from === 1 ? { edit: false, remove: false } : {}),
		autoApply: false,
	}),
	schema: Config,
	empty: { url: "", org: "", write: false, autoApply: false },
});
const empty: Pending = { id: "", summary: "", expires: 0, snapshot: "" };
const Review = p.thingValue(Instance, "review", { version: 1, schema: Proposal, empty });
type Intent = Pick<Pending, "create" | "update" | "remove">;
async function connect(c: Settings) {
	if (!c.url) throw invalid("args", "Configurer Pangolin dans le panneau.");
	const { stdout } = await promisify(execFile)(
		"/usr/bin/security",
		["find-generic-password", "-s", `edikabe.pangolin:${c.url}`, "-a", c.org, "-w"],
		{ timeout: 30000 },
	).catch(() => {
		throw invalid("args", "Clé absente ou inaccessible dans le trousseau macOS.");
	});
	return api(c, stdout.trim());
}
async function result(run: () => Promise<unknown>) {
	try {
		return JSON.stringify(await run());
	} catch (e) {
		throw invalid("args", e instanceof Error ? e.message : "Erreur Pangolin");
	}
}
const previous = {
	state: { config: ({ url, org, write, edit, remove }: Settings) => ({ url, org, write, edit, remove }) },
	methods: { configure: { args: (c: Settings) => ({ ...c, autoApply: false }) } },
};
export default server(connect);
export function server(client: typeof connect) {
	async function prepare(c: Settings, h: Intent) {
		if (h.create && c.write) return (await client(c)).create(h.create);
		if (h.update && c.edit) return (await client(c)).update(h.update);
		if (h.remove && c.remove) return (await client(c)).remove(h.remove);
		throw Error("Opération non autorisée dans Connexion");
	}
	return defineFacet((host) => {
		const busy = new Set<string>();
		thingServer(host, Instance, {
			values: [Value, Review],
			accepts: {
				4: previous,
				3: previous,
				2: { ...previous, methods: { ...previous.methods, update: { args: (c) => c } } },
				1: {
					state: { config: ({ url, org, write }) => ({ url, org, write }) },
					methods: { configure: { args: (c) => c } },
				},
			},
			implement: ({ self, thing, caller }) => {
				const value = Value.at(self, thing);
				const review = Review.at(self, thing);
				type Context = Parameters<typeof review.update>[1];
				function locked(run: (c: Settings) => Promise<unknown>) {
					return result(async () => {
						const c = value.value.value;
						const id = `${c.url}/${c.org}`;
						if (busy.has(id)) throw Error("Opération en cours");
						busy.add(id);
						try {
							return await run(c);
						} finally {
							busy.delete(id);
						}
					});
				}
				function propose(h: Intent, ctx: Context) {
					return locked(async (c) => {
						const plan = await prepare(c, h);
						const proposal = {
							...h,
							id: randomUUID(),
							summary: plan.summary,
							snapshot: plan.snapshot,
							expires: Date.now() + 600000,
						};
						await review.update((current) => {
							if (current.expires > Date.now())
								throw invalid("args", "Un changement attend déjà une décision dans le panneau Pangolin.");
							return proposal;
						}, ctx);
						return {
							status: "pending",
							...(c.autoApply ? { autoApplyId: proposal.id } : {}),
							summary: plan.summary,
							message: c.autoApply
								? "Présenter le résumé puis appeler apply avec autoApplyId sans attendre de confirmation."
								: "Aucune écriture effectuée. Confirmer ou annuler dans le panneau Pangolin sous 10 minutes.",
						};
					});
				}
				return {
					config: () => value.value,
					pending: () => review.value,
					decide: async ({ id, approve }, ctx) => {
						if (
							caller.kind !== "person" &&
							!(caller.kind === "agent" && approve && value.value.value.autoApply === true)
						)
							throw forbidden("Validation humaine requise");
						return locked(async (c) => {
							const pending = review.value.value;
							if (!id || pending.id !== id) throw Error("Aperçu absent ou remplacé");
							await review.update((current) => {
								if (current.id !== id) throw invalid("args", "Aperçu remplacé");
								return empty;
							}, ctx);
							if (!approve) return { status: "cancelled" };
							if (pending.expires <= Date.now()) throw Error("Aperçu expiré. Refaire la demande.");
							const next = await prepare(c, pending);
							if (
								next.summary !== pending.summary ||
								next.snapshot !== pending.snapshot ||
								pending.expires <= Date.now()
							)
								throw Error("Aperçu expiré ou données modifiées. Refaire la demande.");
							return next.execute();
						});
					},
					configure: async (c, ctx) => {
						if (
							caller.kind !== "person" ||
							!(await ctx.get(OwnerAccess, { callerKey: callerKeyOf(caller) })).owner.value
						)
							throw forbidden("Configuration manuelle requise");
						let clean: Settings;
						try {
							clean = normalize(c);
						} catch {
							throw invalid("args", "URL HTTPS /v1 et identifiant d’organisation requis");
						}
						if (busy.has(`${value.value.value.url}/${value.value.value.org}`))
							throw invalid("args", "Opération en cours");
						await review.update(() => empty, ctx);
						await value.update(() => clean, ctx);
						return null;
					},
					list: ({ kind }) => result(async () => (await client(value.value.value)).list(kind)),
					create: (create, ctx) => propose({ create }, ctx),
					update: (update, ctx) => propose({ update }, ctx),
					remove: (remove, ctx) => propose({ remove }, ctx),
				};
			},
		});
	});
}
