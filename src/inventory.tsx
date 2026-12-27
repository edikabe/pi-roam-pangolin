import { Button, Stack } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	messageOf,
	type ThingViewProps,
	useAction,
	useMessages,
	useMessageText,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { AccessControls, Approval } from "./access-controls.tsx";
import type { Change, Instance, Settings } from "./contract.ts";
import { messages, type TextKey } from "./messages.ts";
import { fieldLabel, localSummary } from "./summary.ts";

export function Screen({ held }: ThingViewProps<typeof Instance, ["config", "pending"]>) {
	const { config } = held.data;
	return <Inventory key={JSON.stringify(config)} held={held} />;
}
export function Inventory({ held }: Pick<ThingViewProps<typeof Instance, ["config", "pending"]>, "held">) {
	const { config } = held.data;
	const { setup, read, manage, review, security, approveSecurity } = held.can;
	const { t, locale } = useMessages(messages);
	const number = new Intl.NumberFormat(locale ?? "en");
	const { pending } = held.data;
	const top = useRef<HTMLDivElement>(null);
	const action = useAction(held);
	const text = useMessageText();
	const [refusal, setRefusal] = useState<ReturnType<typeof messageOf>>(undefined);
	// useAction keeps the already rendered text. Retain the native message too for live language changes.
	function run(call: (ctx: Context) => Promise<void>) {
		return action.run(async (ctx) => {
			setRefusal(undefined);
			try {
				await call(ctx);
			} catch (error) {
				setRefusal(messageOf(error));
				throw error;
			}
		});
	}
	const configButton = {
		display: "block",
		boxSizing: "border-box",
		width: "fit-content",
		maxWidth: "100%",
		minHeight: 38,
		height: "auto",
		margin: "4px auto 0",
		padding: "8px 14px",
		border: "1px solid #2563eb",
		borderRadius: 7,
		backgroundColor: "#1d4ed8",
		color: "#fff",
		fontSize: 14,
		fontWeight: 600,
		lineHeight: 1.4,
		textAlign: "center",
		whiteSpace: "normal",
		overflowWrap: "anywhere",
		cursor: action.pending ? "wait" : "pointer",
		opacity: action.pending ? 0.65 : 1,
	} as const;
	const [connection, setConnection] = useState<Settings | null>(null);

	const [rows, setRows] = useState<Record<string, unknown>[] | null>(null);
	const [kind, setKind] = useState<"sites" | "domains" | "private" | "public">("sites");
	const [notice, setNotice] = useState<{ status?: "accessDone" | "applied" | "cancelled"; summary?: string }>({});
	const [generated, reveal] = useState<string>();
	useEffect(() => {
		if (!generated) return;
		const timeout = window.setTimeout(() => reveal(undefined), 60000);
		return () => window.clearTimeout(timeout);
	}, [generated]);
	function authorize(secret?: string) {
		if (!approveSecurity) return;
		setNotice({});
		reveal(undefined);
		run(async (ctx) => {
			const response = JSON.parse(
				await approveSecurity.authorize({ id: pending.id, ...(secret !== undefined ? { secret } : {}) }, ctx),
			);
			reveal(response.generated);
			setNotice({ status: "accessDone" });
			setRows(null);
		});
	}
	function save(change: Change, confirm?: string) {
		if (!manage || !read) return;
		setNotice({});
		run(async (ctx) => {
			const proposal = JSON.parse(
				confirm === undefined ? await manage.update(change, ctx) : await manage.remove({ ...change, confirm }, ctx),
			);
			top.current?.scrollIntoView({ block: "start" });
			if (config.autoApply && proposal.autoApplyId && review) {
				setNotice({ summary: proposal.summary });
				await review.decide({ id: proposal.autoApplyId, approve: true }, ctx);
				setNotice({ status: "applied", summary: proposal.summary });
				setRows(null);
				setRows(JSON.parse(await read.list({ kind }, ctx)));
			}
		});
	}
	function decide(approve: boolean) {
		if (!review) return;
		setNotice({});
		run(async (ctx) => {
			await review.decide({ id: pending.id, approve }, ctx);
			setNotice({ status: approve ? "applied" : "cancelled" });
			if (approve) {
				setRows(null);
				if (rows && read) setRows(JSON.parse(await read.list({ kind }, ctx)));
			}
		});
	}
	const [query, filter] = useState("");
	return (
		<Stack gap="small">
			<div ref={top} />
			<strong>
				{config.org || t("newInstance")} ·{" "}
				{[
					config.write && t("privateCreation"),
					config.publicWrite && t("publicCreation"),
					config.access && t("security"),
					config.edit && t("editing"),
					config.remove && t("deletion"),
				]
					.filter(Boolean)
					.join(" · ") || t("readOnly")}
			</strong>
			{config.autoApply && <strong>{t("autoActive")}</strong>}
			{pending.id && review && (
				<fieldset key={pending.id} disabled={action.pending}>
					<legend>{t("pending")}</legend>
					<div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
						{localSummary(t, pending.summary)}
					</div>
					<p>{t("expires", new Date(pending.expires).toLocaleTimeString(locale ?? "en"))}</p>
					<button type="button" onClick={() => decide(false)}>
						{t("cancel")}
					</button>{" "}
					{pending.security ? (
						<>
							<p>{t("ownerOnly")}</p>
							{approveSecurity && (
								<Approval
									confirm={authorize}
									method={pending.security.method}
									expired={pending.expires <= Date.now()}
								/>
							)}
						</>
					) : (
						<button type="button" disabled={pending.expires <= Date.now()} onClick={() => decide(true)}>
							{pending.remove
								? t("confirmRemove")
								: pending.create || pending.createPublic
									? t("confirmCreate")
									: t("confirmEdit")}
						</button>
					)}
				</fieldset>
			)}
			{generated && (
				<div>
					{t("onceAccess")} <code>{generated}</code>{" "}
					<button type="button" onClick={() => reveal(undefined)}>
						{t("hideAccess")}
					</button>
				</div>
			)}
			<output style={{ whiteSpace: "pre-wrap" }}>
				{notice.status && t(notice.status)}
				{notice.summary && `\n${localSummary(t, notice.summary)}`}
			</output>
			<ErrorLine text={refusal ? text(refusal) : action.error} />
			{setup && (
				<details open={!config.url}>
					<summary>{t("connection")}</summary>
					<form
						key={JSON.stringify(config)}
						onChange={() => setConnection(null)}
						style={{ display: "grid", gap: 10, paddingBlock: 12 }}
						onSubmit={(e) => {
							e.preventDefault();
							const f = new FormData(e.currentTarget);
							setConnection({
								url: String(f.get("url")).trim(),
								org: String(f.get("org")).trim(),
								write: f.has("write"),
								publicWrite: f.has("publicWrite"),
								access: f.has("access"),
								edit: f.has("edit"),
								remove: f.has("remove"),
								autoApply: f.has("autoApply"),
							});
						}}
					>
						<label>
							{t("apiUrl")}{" "}
							<input
								name="url"
								type="url"
								required
								defaultValue={config.url}
								placeholder="https://api.example.org/v1"
								style={{ width: "100%" }}
							/>
						</label>
						<label>
							{t("orgId")} <input name="org" required defaultValue={config.org} />
						</label>
						<label>
							<input name="publicWrite" type="checkbox" defaultChecked={config.publicWrite} /> {t("allowPublic")}
						</label>
						<label>
							<input name="access" type="checkbox" defaultChecked={config.access} /> {t("allowAccess")}
						</label>
						<label>
							<input name="write" type="checkbox" defaultChecked={config.write} /> {t("allowCreate")}
						</label>
						<label>
							<input name="edit" type="checkbox" defaultChecked={config.edit} /> {t("allowEdit")}
						</label>
						<label>
							<input name="remove" type="checkbox" defaultChecked={config.remove} /> {t("allowRemove")}
						</label>
						<label>
							<input name="autoApply" type="checkbox" defaultChecked={config.autoApply} /> {t("autoApply")}
						</label>
						<small>{t("autoWarning")}</small>
						<small>{t("permissions")}</small>
						{!connection && (
							<button type="submit" style={configButton} disabled={action.pending}>
								{t("previewConfig")}
							</button>
						)}
					</form>
					{connection && (
						<fieldset style={{ minWidth: 0 }} disabled={action.pending}>
							<legend>{t("configSummary")}</legend>
							<p>{t("unsaved")}</p>
							{(
								[
									["url", "api"],
									["org", "org"],
									["write", "privateCreation"],
									["publicWrite", "publicCreation"],
									["access", "security"],
									["edit", "editing"],
									["remove", "deletion"],
									["autoApply", "autoPermission"],
								] as const
							).map(([k, label]) => {
								const show = (s: Settings) =>
									k === "url" || k === "org" ? s[k] || "—" : s[k] ? t("allowed") : t("denied");
								return (
									<div key={k} style={{ overflowWrap: "anywhere" }}>
										{t("change", t(label), show(config), show(connection))}
									</div>
								);
							})}
							{pending.id && <p>{t("pendingCancel")}</p>}
							<button
								style={configButton}
								type="button"
								onClick={() =>
									run(async (ctx) => {
										await setup.configure(connection, ctx);
										setConnection(null);
									})
								}
							>
								{t("confirmConfig")}
							</button>
							<button
								type="button"
								style={{
									display: "block",
									margin: "6px auto 0",
									minHeight: 40,
									padding: "6px 16px",
									fontSize: 15,
								}}
								onClick={() => setConnection(null)}
							>
								{t("cancel")}
							</button>
						</fieldset>
					)}
				</details>
			)}
			{config.url && (
				<>
					<details>
						<summary>{t("apiKey")}</summary>
						{t("keychain")} <code style={{ overflowWrap: "anywhere" }}>edikabe.pangolin:{config.url}</code> ·{" "}
						{t("account")} <code>{config.org}</code> · {t("password")}
					</details>
					<div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
						{(["sites", "domains", "private", "public"] as const).map((kind) => (
							<Button
								key={kind}
								pending={action.pending}
								onClick={() => {
									if (!read) return;
									setRows(null);
									run(async (ctx) => {
										const data = await read.list({ kind }, ctx);
										setKind(kind);
										setNotice({});
										setRows(JSON.parse(data));
									});
								}}
							>
								{t(kind)}
							</Button>
						))}
					</div>
				</>
			)}

			{rows && (
				<>
					<strong>
						{t(kind)} · {number.format(rows.length)}
					</strong>
					<input
						type="search"
						aria-label={t("filter")}
						placeholder={t("filter")}
						value={query}
						onChange={(e) => filter(e.target.value)}
					/>
					{rows
						.filter((r) => JSON.stringify(r).toLocaleLowerCase(locale).includes(query.toLocaleLowerCase(locale)))
						.map((r) => (
							<details
								key={String(r.siteResourceId ?? r.resourceId ?? r.siteId ?? r.domainId)}
								style={{ borderBottom: "1px solid #8884", paddingBlock: 8 }}
							>
								<summary style={{ cursor: "pointer" }}>
									<strong>{String(r.name ?? r.baseDomain)}</strong> ·{" "}
									{r.mode === "http" && r.siteResourceId
										? `${r.ssl ? "https" : "http"}://${r.fullDomain} → ${r.scheme}://${r.destination}:${r.destinationPort}`
										: String(
												r.destination ??
													r.fullDomain ??
													r.status ??
													r.mode ??
													(r.verified ? t("verified") : "—"),
											)}{" "}
									{typeof r.online === "boolean" && (
										<span role="img" aria-label={t(r.online ? "online" : "offline")}>
											{r.online ? "🟢" : "⚪"}
										</span>
									)}
								</summary>
								{Object.entries(r).map(([k, v]) => (
									<div key={k} style={{ overflowWrap: "anywhere" }}>
										<small>{fieldLabel(t, k)}</small> ·{" "}
										{typeof v === "boolean"
											? t(v ? "yes" : "no")
											: k === "resourceCount" && typeof v === "number"
												? number.format(v)
												: String(v ?? "—")}
									</div>
								))}
								{kind === "public" &&
									r.enabled === false &&
									r.ssl === true &&
									r.mode === "http" &&
									config.access &&
									security && (
										<AccessControls
											security={security}
											id={Number(r.resourceId)}
											name={String(r.name)}
											run={run}
											ready={() => top.current?.scrollIntoView?.({ block: "start" })}
											disabled={action.pending || !!pending.id}
										/>
									)}
								{manage && (config.edit || config.remove) && (kind === "private" || kind === "public") && (
									<Controls
										row={r}
										kind={kind}
										autoApply={!!config.autoApply}
										edit={!!config.edit}
										remove={!!config.remove}
										pending={action.pending}
										save={save}
									/>
								)}
							</details>
						))}
				</>
			)}
		</Stack>
	);
}
function Controls({
	autoApply,
	row,
	kind,
	edit,
	remove,
	pending,
	save,
}: {
	autoApply: boolean;
	row: Record<string, unknown>;
	kind: string;
	edit: boolean;
	remove: boolean;
	pending: boolean;
	save: (h: Change, confirm?: string) => void;
}) {
	const { t } = useMessages(messages);
	const id = kind === "private" ? row.siteResourceId : row.resourceId;
	const [diff, setDiff] = useState<{ label: TextKey; before: unknown; after: unknown }[]>([]);
	const [confirm, setConfirm] = useState("");
	const expectedName = row.name;
	if (typeof id !== "number" || typeof expectedName !== "string") return null;
	const target = { kind, id, expectedName };
	const subdomain = typeof row.subdomain === "string" ? row.subdomain : "";
	const web = kind === "private" && row.mode === "http";
	const host = kind === "private" && row.mode === "host";
	const port = String(web ? row.destinationPort : row.tcpPortRangeString);
	const suffix = `${kind} ${id} ${expectedName}`;
	const confirmation = `${t("deleteWord")} ${suffix}`;
	const show = (label: TextKey, v: unknown) =>
		label === "enabled" ? t(v === "yes" ? "yes" : "no") : String(v || "—");

	return (
		<fieldset disabled={pending}>
			{edit && (
				<details>
					<summary>{t("edit")}</summary>
					<form
						style={{ display: "grid", gap: 8 }}
						onChange={(e) => {
							if (!autoApply) return;
							const f = new FormData(e.currentTarget);
							const fields = [
								["name", expectedName],
								["enabled", row.enabled ? "yes" : "no"],
								["destination", row.destination],
								["port", port],
								["scheme", row.scheme],
								["subdomain", subdomain],
							] as const;

							setDiff(
								fields
									.filter(([k, v]) => f.has(k) && f.get(k) !== v)
									.map(([label, before]) => ({ label, before, after: f.get(label) })),
							);
						}}
						onSubmit={(e) => {
							e.preventDefault();
							const f = new FormData(e.currentTarget);
							const h: Change = { ...target };
							if (f.get("name") !== expectedName) h.name = String(f.get("name"));
							if (f.has("enabled") && (f.get("enabled") === "yes") !== row.enabled)
								h.enabled = f.get("enabled") === "yes";
							if (f.has("destination") && f.get("destination") !== row.destination)
								h.destination = String(f.get("destination"));
							if (f.has("port") && f.get("port") !== port) h.port = Number(f.get("port"));
							if (f.has("scheme") && f.get("scheme") !== row.scheme) h.scheme = String(f.get("scheme"));
							if (f.has("subdomain") && f.get("subdomain") !== subdomain)
								h.subdomain = String(f.get("subdomain"));
							save(h);
						}}
					>
						<label>
							{t("name")} <input required name="name" maxLength={255} defaultValue={expectedName} />
						</label>
						{row.mode === "http" && typeof row.domainId === "string" && typeof row.fullDomain === "string" && (
							<label>
								{t("subdomain")}{" "}
								<input
									name="subdomain"
									defaultValue={subdomain}
									required={!!subdomain}
									placeholder={t("example")}
									maxLength={253}
								/>
								<br />
								<small>{t("addressHint", row.fullDomain)}</small>
							</label>
						)}
						{typeof row.enabled === "boolean" && (
							<label>
								{t("state")}{" "}
								<select name="enabled" defaultValue={row.enabled ? "yes" : "no"}>
									<option value="yes">{t("active")}</option>
									<option value="no">{t("inactive")}</option>
								</select>
							</label>
						)}
						{(web || host) && typeof row.destination === "string" && (
							<label>
								{t("destination")} <input required name="destination" defaultValue={row.destination} />
							</label>
						)}
						{(web || host) && /^\d+$/.test(port) && (
							<label>
								{web ? t("destinationPort") : t("tcpPortRangeString")}{" "}
								<input required name="port" type="number" min={1} max={65535} defaultValue={port} />
							</label>
						)}
						{web && (
							<label>
								{t("scheme")}{" "}
								<select name="scheme" defaultValue={String(row.scheme)}>
									<option>http</option>
									<option>https</option>
								</select>
							</label>
						)}
						{autoApply && diff.length > 0 && (
							<div style={{ whiteSpace: "pre-wrap" }}>
								{t("changeHeading", expectedName, id)}
								<br />
								{diff
									.map(({ label, before, after }) =>
										t("change", t(label), show(label, before), show(label, after)),
									)
									.join("\n")}
							</div>
						)}
						<button type="submit" disabled={autoApply && !diff.length}>
							{autoApply ? t("applyChanges") : t("previewChanges")}
						</button>
					</form>
				</details>
			)}
			{remove && (
				<details>
					<summary>{t("remove")}</summary>
					<label>
						{t("removeWarning")} <code>{confirmation}</code>{" "}
						<input value={confirm} onChange={(e) => setConfirm(e.target.value)} />
					</label>
					<button
						type="button"
						disabled={confirm !== confirmation}
						onClick={() => save(target, `SUPPRIMER ${suffix}`)}
					>
						{autoApply ? t("removeNow") : t("previewRemoval")}
					</button>
				</details>
			)}
		</fieldset>
	);
}
