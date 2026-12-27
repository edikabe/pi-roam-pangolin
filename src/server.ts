import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { callerKeyOf, defineFacet, invalid, isChordError } from "@earendil-works/pi-roam/v1";
import { OwnerAccess, thingServer } from "@earendil-works/pi-roam/v1/server";
import { secretFor } from "./access.ts";
import { api, normalize } from "./client.ts";
import { Config, Instance, type Pending, Proposal, type Settings } from "./contract.ts";
import { problem } from "./messages.ts";
import { pangolinPlugin as p } from "./plugin.ts";

const Value = p.thingValue(Instance, "settings", {
	version: 5,
	migrate: (old, from) => ({
		...(old as Settings),
		...(from === 1 ? { edit: false, remove: false } : {}),
		...(from < 3 ? { autoApply: false } : {}),
		...(from < 4 ? { publicWrite: false } : {}),
		access: false,
	}),
	schema: Config,
	empty: { url: "", org: "", write: false, access: false, publicWrite: false, autoApply: false },
});
const empty: Pending = { id: "", summary: "", expires: 0, snapshot: "" };
const Review = p.thingValue(Instance, "review", {
	version: 3,
	migrate: (old) => old as Pending,
	schema: Proposal,
	empty,
});
type Intent = Pick<Pending, "security" | "createPublic" | "create" | "update" | "remove">;
async function connect(c: Settings) {
	if (!c.url) throw problem("configureFirst");
	const { stdout } = await promisify(execFile)(
		"/usr/bin/security",
		["find-generic-password", "-s", `edikabe.pangolin:${c.url}`, "-a", c.org, "-w"],
		{ timeout: 30000 },
	).catch(() => {
		throw problem("missingKey");
	});
	return api(c, stdout.trim());
}
async function result(run: () => Promise<unknown>) {
	try {
		return JSON.stringify(await run());
	} catch (e) {
		if (isChordError(e)) throw e;
		if (e instanceof Error) throw invalid("args", e.message);
		throw problem("unknownError");
	}
}
const oldPending = ({ id, summary, expires, snapshot, create, update, remove }: Pending) => ({
	id,
	summary,
	expires,
	snapshot,
	create,
	update,
	remove,
});
const previous = {
	state: { config: ({ url, org, write, edit, remove }: Settings) => ({ url, org, write, edit, remove }) },
	methods: { configure: { args: (c: Settings) => ({ ...c, autoApply: false }) } },
};
export default server(connect);
export function server(client: typeof connect) {
	async function prepare(c: Settings, h: Intent) {
		if (h.security && c.access) return (await client(c)).security(h.security);
		if (h.createPublic && c.publicWrite) return (await client(c)).createPublic(h.createPublic);
		if (h.create && c.write) return (await client(c)).create(h.create);
		if (h.update && c.edit) return (await client(c)).update(h.update);
		if (h.remove && c.remove) return (await client(c)).remove(h.remove);
		throw problem("notAllowed");
	}
	return defineFacet((host) => {
		const busy = new Set<string>();
		thingServer(host, Instance, {
			values: [Value, Review],
			accepts: {
				6: {
					state: { config: ({ access: _, ...c }) => c, pending: ({ security: _, ...p }) => p },
					methods: { configure: { args: (c) => ({ ...c, access: false }) } },
				},
				5: {
					state: {
						pending: oldPending,
						config: ({ url, org, write, edit, remove, autoApply }) => ({
							url,
							org,
							write,
							edit,
							remove,
							autoApply,
						}),
					},
					methods: { configure: { args: (c) => ({ ...c, publicWrite: false }) } },
				},
				4: { ...previous, state: { ...previous.state, pending: oldPending } },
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
						if (busy.has(id)) throw problem("busy");
						busy.add(id);
						try {
							return await run(c);
						} finally {
							busy.delete(id);
						}
					});
				}
				async function consume(id: string, ctx: Context) {
					await review.update((current) => {
						if (current.id !== id) throw problem("replaced");
						return empty;
					}, ctx);
				}
				async function recheck(c: Settings, pending: Pending) {
					if (pending.expires <= Date.now()) throw problem("expired");
					const next = await prepare(c, pending);
					if (
						next.summary !== pending.summary ||
						next.snapshot !== pending.snapshot ||
						pending.expires <= Date.now()
					)
						throw problem("stale");
					return next;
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
							if (current.expires > Date.now()) throw problem("alreadyPending");
							return proposal;
						}, ctx);
						return {
							status: "pending",
							...(c.autoApply && !h.security ? { autoApplyId: proposal.id } : {}),
							summary: plan.summary,
							message: h.security
								? "Confirmation du propriétaire obligatoire dans le panneau. Ne pas demander de secret dans le chat."
								: c.autoApply
									? "Présenter le résumé puis appeler apply avec autoApplyId sans attendre de confirmation."
									: "Aucune écriture effectuée. Confirmer ou annuler dans le panneau Pangolin sous 10 minutes.",
						};
					});
				}
				return {
					config: () => value.value,
					pending: () => review.value,
					protect: (security, ctx) => propose({ security }, ctx),
					createProtected: (security, ctx) => propose({ security }, ctx),
					directory: ({ kind }) =>
						result(async () => {
							const c = value.value.value;
							if (!c.access) throw problem("notAllowed");
							return (await client(c)).directory(kind);
						}),
					authorize: async ({ id, secret }, ctx) => {
						if (
							caller.kind !== "person" ||
							!(await ctx.get(OwnerAccess, { callerKey: callerKeyOf(caller) })).owner.value
						)
							throw problem("ownerOnly", true);
						return locked(async (c) => {
							const pending = review.value.value;
							if (!id || pending.id !== id || !pending.security) throw problem("missingPreview");
							const credential = secretFor(pending.security.method, secret);
							await consume(id, ctx);
							const next = await recheck(c, pending);
							await next.execute(credential);
							return {
								status: "protected",
								...(secret === undefined && credential ? { generated: credential } : {}),
							};
						});
					},
					decide: async ({ id, approve }, ctx) => {
						if (
							caller.kind !== "person" &&
							!(caller.kind === "agent" && approve && value.value.value.autoApply === true)
						)
							throw problem("humanRequired", true);
						return locked(async (c) => {
							const pending = review.value.value;
							if (!id || pending.id !== id) throw problem("missingPreview");
							if (approve && pending.security) throw problem("ownerOnly", true);
							await consume(id, ctx);
							if (!approve) return { status: "cancelled" };
							const next = await recheck(c, pending);
							return next.execute();
						});
					},
					configure: async (c, ctx) => {
						if (
							caller.kind !== "person" ||
							!(await ctx.get(OwnerAccess, { callerKey: callerKeyOf(caller) })).owner.value
						)
							throw problem("manualRequired", true);
						let clean: Settings;
						try {
							clean = normalize(c);
						} catch {
							throw problem("invalidConfig");
						}
						if (busy.has(`${value.value.value.url}/${value.value.value.org}`)) throw problem("busy");
						await review.update(() => empty, ctx);
						await value.update(() => clean, ctx);
						return null;
					},
					list: ({ kind }) => result(async () => (await client(value.value.value)).list(kind)),
					createPublic: (createPublic, ctx) => propose({ createPublic }, ctx),
					create: (create, ctx) => propose({ create }, ctx),
					update: (update, ctx) => propose({ update }, ctx),
					remove: (remove, ctx) => propose({ remove }, ctx),
				};
			},
		});
	});
}
