import { randomBytes, randomInt } from "node:crypto";
import type { Protection, Settings } from "./contract.ts";
import { fr, problem } from "./messages.ts";

type Row = Record<string, unknown>;
type Directory = "users" | "roles";
type Link = {
	request: (path: string, body?: object, method?: "GET" | "POST") => Promise<Row>;
	inventory: () => Promise<Row[]>;
	directory: (kind: Directory) => Promise<Row[]>;
};
const quoted = (value: unknown) => JSON.stringify(value).replace(/[\u202a-\u202e\u2066-\u2069]/g, "�");
export function secretFor(method: Protection["method"], custom?: string) {
	if (method === "users" || method === "roles") {
		if (custom !== undefined) throw problem("invalidSecret");
		return undefined;
	}
	if (custom !== undefined) {
		if (
			method === "pin"
				? !/^\d{6}$/.test(custom)
				: custom.length < 12 || custom.length > 100 || !custom.trim() || /[\r\n\0]/.test(custom)
		)
			throw problem("invalidSecret");
		return custom;
	}
	return method === "pin" ? String(randomInt(1000000)).padStart(6, "0") : randomBytes(24).toString("base64url");
}
function credentialId(row: Row, key: string) {
	const id = row[key];
	if (id !== null && !(typeof id === "number" && Number.isSafeInteger(id) && id > 0)) throw problem("unsafePolicy");
	return id;
}
function members(rows: unknown, kind: Directory, org = false) {
	if (!Array.isArray(rows)) throw problem("unsafePolicy");
	const result = rows
		.map((r) => {
			if (!r || typeof r !== "object") throw problem("unsafePolicy");
			const raw = kind === "roles" ? r.roleId : org ? r.id : r.userId;
			const label = kind === "roles" ? r.name : r.username;
			if (
				(kind === "roles"
					? !Number.isSafeInteger(raw) || raw < 1 || typeof r.isAdmin !== "boolean"
					: typeof raw !== "string" || !raw) ||
				typeof label !== "string" ||
				!label
			)
				throw problem("unsafePolicy");
			return { id: String(raw), name: label, admin: kind === "roles" && r.isAdmin === true };
		})
		.sort((a, b) => a.id.localeCompare(b.id));
	if (new Set(result.map((r) => r.id)).size !== result.length) throw problem("unsafePolicy");
	return result;
}
export function accessApi(c: Settings, link: Link) {
	async function directory(kind: Directory) {
		if (!c.access) throw problem("notAllowed");
		return members(await link.directory(kind), kind, true);
	}
	async function selection(method: Directory, ids?: string[]) {
		if (!ids || new Set(ids).size !== ids.length) throw problem("invalidSelection");
		const choices = await directory(method);
		// Pangolin 1.28.3 preserves only adminRoleIds[0] when replacing inline roles.
		if (method === "roles" && choices.filter((r) => r.admin).length !== 1) throw problem("unsafeRoles");
		const selected = choices.filter((item) => ids.includes(item.id));
		if (selected.length !== ids.length || selected.some((r) => r.admin)) throw problem("invalidSelection");
		return { selected, adminId: choices.find((r) => r.admin)?.id };
	}
	const display = (group: ReturnType<typeof members>) =>
		group.map((r) => `${quoted(r.name)} (${quoted(r.id)})`).join(", ") || "—";
	async function initial({ method, ids }: Pick<Protection, "method" | "ids">) {
		if (method === "pin" || method === "password") {
			if (ids !== undefined) throw problem("invalidSelection");
			return { lines: [method === "pin" ? fr.setPin : fr.setPassword, fr.accessWarning], selected: [] };
		}
		if (!ids?.length) throw problem("invalidSelection");
		const { selected } = await selection(method, ids);
		return {
			lines: [`${method === "roles" ? fr.roleAccess : fr.userAccess} : — → ${display(selected)}`, fr.ssoWarning],
			selected,
		};
	}
	async function prepare(h: Protection, initial?: { host: string; selected: ReturnType<typeof members> }) {
		if (!c.access) throw problem("notAllowed");
		if (!Number.isSafeInteger(h.id) || h.id < 1) throw problem("invalidTarget");
		const path = `public-resource/${h.id}`;
		async function inspect() {
			const rows = (await link.inventory()).filter((r) => r.resourceId === h.id);
			const row = rows[0];
			if (
				rows.length !== 1 ||
				!row ||
				row.name !== h.expectedName ||
				row.enabled !== false ||
				row.mode !== "http" ||
				row.ssl !== true ||
				typeof row.fullDomain !== "string" ||
				!row.fullDomain
			)
				throw problem("disabledOnly");
			const info = await link.request(path);
			if (
				info.orgId !== c.org ||
				info.resourceId !== h.id ||
				info.name !== row.name ||
				info.fullDomain !== row.fullDomain ||
				info.enabled !== false ||
				info.mode !== "http" ||
				info.ssl !== true ||
				info.resourcePolicyId !== null ||
				typeof info.defaultResourcePolicyId !== "number" ||
				!Number.isSafeInteger(info.defaultResourcePolicyId) ||
				info.defaultResourcePolicyId < 1 ||
				typeof row.sso !== "boolean"
			)
				throw problem("unsafePolicy");
			return {
				id: h.id,
				name: h.expectedName,
				host: row.fullDomain,
				policy: info.defaultResourcePolicyId,
				sso: row.sso,
				pin: credentialId(row, "pincodeId"),
				password: credentialId(row, "passwordId"),
			};
		}
		const before = await inspect();
		if (initial && initial.host !== before.host) throw problem("stale");
		const method = h.method;
		const lines = [
			`${fr.security} : #${h.id} · ${quoted(h.expectedName)} · ${quoted(before.host)}`,
			`${fr.org} : ${c.org} · ${c.url}`,
		];
		if (method === "pin" || method === "password") {
			if (h.ids !== undefined || (initial && before[method] !== null)) throw problem("invalidSelection");
			const field = method === "pin" ? "pincode" : "password";
			lines.push(
				method === "pin" ? fr.setPin : fr.setPassword,
				before[method] === null ? fr.newCredential : fr.replaceCredential,
				fr.accessWarning,
			);
			return {
				summary: lines.join("\n"),
				snapshot: JSON.stringify(before),
				execute: async (secret?: string) => {
					if (!secret) throw problem("invalidSecret");
					secretFor(method, secret);
					try {
						await link.request(`${path}/${field}`, { [field]: secret }, "POST");
						const after = await inspect();
						if (
							after.policy !== before.policy ||
							after.host !== before.host ||
							after[method] === null ||
							after[method] === before[method] ||
							after.sso !== before.sso ||
							(method === "pin" ? after.password !== before.password : after.pin !== before.pin)
						)
							throw problem("accessFailed");
					} catch {
						throw problem("accessFailed");
					}
					return { id: h.id, method, enabled: false };
				},
			};
		}
		if (!before.sso) throw problem("invalidSelection");
		const { selected, adminId } = await selection(method, h.ids);
		const readMembers = async () => members((await link.request(`${path}/${method}`))[method], method);
		const current = await readMembers();
		const admins = current.filter((m) => m.admin);
		if (method === "roles" && (admins.length !== 1 || admins[0]?.id !== adminId)) throw problem("unsafeRoles");
		const expected = [...admins, ...selected].sort((a, b) => a.id.localeCompare(b.id));
		if (
			initial &&
			(current.length !== admins.length || JSON.stringify(initial.selected) !== JSON.stringify(selected))
		)
			throw problem("stale");
		if (JSON.stringify(expected) === JSON.stringify(current)) throw problem("noChanges");
		lines.push(
			`${method === "roles" ? fr.roleAccess : fr.userAccess} : ${display(current)} → ${display(expected)}`,
			fr.ssoWarning,
		);
		return {
			summary: lines.join("\n"),
			snapshot: JSON.stringify([before, current, expected]),
			execute: async () => {
				try {
					await link.request(
						`${path}/${method}`,
						method === "users"
							? { userIds: selected.map((r) => r.id) }
							: { roleIds: selected.map((r) => Number(r.id)) },
						"POST",
					);
					if (
						JSON.stringify(await readMembers()) !== JSON.stringify(expected) ||
						JSON.stringify(await inspect()) !== JSON.stringify(before)
					)
						throw problem("accessFailed");
				} catch {
					throw problem("accessFailed");
				}
				return { id: h.id, method, enabled: false };
			},
		};
	}
	return { directory, prepare, initial };
}
