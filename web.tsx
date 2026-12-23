import { Button, Stack } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AddIcon, ErrorLine, type ThingViewProps, thingPage, useAction } from "@earendil-works/pi-roam/v1/web";
import { useRef, useState } from "react";
import { type Change, Instance, type Settings, View } from "./contract.ts";
import { messages } from "./messages.ts";
export default defineFacet((_host, self) => {
	thingPage(self, Instance, {
		title: messages.message("title"),
		icon: AddIcon,
		views: [
			{ id: View, title: messages.message("view"), area: "main", component: Screen, read: ["config", "pending"] },
		],
	});
	self.contribute(Translations, messages.translations);
});
function Screen({ held }: ThingViewProps<typeof Instance, ["config", "pending"]>) {
	const { config } = held.data;
	return <Inventory key={JSON.stringify(config)} held={held} />;
}
function Inventory({ held }: Pick<ThingViewProps<typeof Instance, ["config", "pending"]>, "held">) {
	const { config } = held.data;
	const { setup, read, manage, review } = held.can;
	const { pending } = held.data;
	const top = useRef<HTMLDivElement>(null);
	const action = useAction(held);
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
	const [title, setTitle] = useState("");
	const [kind, setKind] = useState("");
	const [notice, setNotice] = useState("");
	function save(change: Change, confirm?: string) {
		if (!manage || !read) return;
		setNotice("");
		action.run(async (ctx) => {
			const proposal = JSON.parse(
				confirm === undefined ? await manage.update(change, ctx) : await manage.remove({ ...change, confirm }, ctx),
			);
			top.current?.scrollIntoView({ block: "start" });
			if (config.autoApply && proposal.autoApplyId && review) {
				setNotice(proposal.summary);
				await review.decide({ id: proposal.autoApplyId, approve: true }, ctx);
				setNotice(`Changement appliqué dans Pangolin.\n${proposal.summary}`);
				setRows(null);
				setRows(JSON.parse(await read.list({ kind }, ctx)));
			}
		});
	}
	function decide(approve: boolean) {
		if (!review) return;
		setNotice("");
		action.run(async (ctx) => {
			await review.decide({ id: pending.id, approve }, ctx);
			setNotice(approve ? "Changement appliqué dans Pangolin." : "Demande annulée. Aucune écriture effectuée.");
			if (approve) {
				setRows(null);
				if (kind && read) setRows(JSON.parse(await read.list({ kind }, ctx)));
			}
		});
	}
	const [query, filter] = useState("");
	return (
		<Stack gap="small">
			<div ref={top} />
			<strong>
				{config.org || "Nouvelle instance"} ·{" "}
				{[config.write && "Création privée", config.edit && "Modification", config.remove && "Suppression"]
					.filter(Boolean)
					.join(" · ") || "Lecture seule"}
			</strong>
			{config.autoApply && <strong>Exécution sans confirmation humaine activée</strong>}
			{pending.id && review && (
				<fieldset key={pending.id} disabled={action.pending}>
					<legend>Changement en attente · aucune écriture effectuée</legend>
					<div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{pending.summary}</div>
					<p>
						Valable jusqu’à {new Date(pending.expires).toLocaleTimeString("fr-FR")}. Vérifiez la cible avant de
						confirmer.
					</p>
					<button type="button" onClick={() => decide(false)}>
						Annuler
					</button>{" "}
					<button type="button" disabled={pending.expires <= Date.now()} onClick={() => decide(true)}>
						{pending.remove
							? "Confirmer la suppression définitive"
							: pending.create
								? "Confirmer la création"
								: "Confirmer la modification"}
					</button>
				</fieldset>
			)}
			<output style={{ whiteSpace: "pre-wrap" }}>{notice}</output>
			<ErrorLine text={action.error} />
			{setup && (
				<details open={!config.url}>
					<summary>Connexion</summary>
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
								edit: f.has("edit"),
								remove: f.has("remove"),
								autoApply: f.has("autoApply"),
							});
						}}
					>
						<label>
							URL de l’API{" "}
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
							Identifiant d’organisation <input name="org" required defaultValue={config.org} />
						</label>
						<label>
							<input name="write" type="checkbox" defaultChecked={config.write} /> Autoriser les agents à créer
							des ressources privées
						</label>
						<label>
							<input name="edit" type="checkbox" defaultChecked={config.edit} /> Autoriser la modification des
							ressources privées et publiques
						</label>
						<label>
							<input name="remove" type="checkbox" defaultChecked={config.remove} /> Autoriser la suppression des
							ressources privées et publiques
						</label>
						<label>
							<input name="autoApply" type="checkbox" defaultChecked={config.autoApply} /> Exécuter sans
							confirmation humaine
						</label>
						<small>
							Après le résumé, les agents peuvent appliquer les opérations autorisées sans votre accord, y
							compris les suppressions définitives si elles sont permises. Le panneau ne demande plus de seconde
							validation.
						</small>
						<small>Ces droits s’appliquent aux éditeurs du panneau et à leurs agents.</small>
						{!connection && (
							<button type="submit" style={configButton} disabled={action.pending}>
								Voir le résumé et valider la configuration
							</button>
						)}
					</form>
					{connection && (
						<fieldset style={{ minWidth: 0 }} disabled={action.pending}>
							<legend>Résumé de la configuration</legend>
							<p>Les changements ne sont pas encore enregistrés. Confirmez ci-dessous pour les appliquer.</p>
							{(
								[
									["url", "API"],
									["org", "Organisation"],
									["write", "Création"],
									["edit", "Modification"],
									["remove", "Suppression"],
									["autoApply", "Exécution sans confirmation humaine"],
								] as const
							).map(([k, label]) => {
								const show = (s: Settings) =>
									k === "url" || k === "org" ? s[k] || "—" : s[k] ? "autorisée" : "interdite";
								return (
									<div key={k} style={{ overflowWrap: "anywhere" }}>
										{label} : {show(config)} → {show(connection)}
									</div>
								);
							})}
							{pending.id && <p>Le changement en attente sera annulé.</p>}
							<button
								style={configButton}
								type="button"
								onClick={() =>
									action.run(async (ctx) => {
										await setup.configure(connection, ctx);
										setConnection(null);
									})
								}
							>
								Confirmer la configuration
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
								Annuler
							</button>
						</fieldset>
					)}
				</details>
			)}
			{config.url && (
				<>
					<details>
						<summary>Clé API · Trousseau macOS</summary>Dans Trousseaux d’accès, ajouter un mot de passe au
						trousseau de session. Nom de l’élément :{" "}
						<code style={{ overflowWrap: "anywhere" }}>edikabe.pangolin:{config.url}</code> · Compte :{" "}
						<code>{config.org}</code> · Mot de passe : clé API d’organisation. Cliquer sur Sites pour tester.
					</details>
					<div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
						{[
							["sites", "Sites"],
							["domains", "Domaines"],
							["private", "Privées"],
							["public", "Publiques"],
						].map(([kind = "sites", label = "Sites"]) => (
							<Button
								key={kind}
								pending={action.pending}
								onClick={() => {
									if (!read) return;
									setRows(null);
									action.run(async (ctx) => {
										const data = await read.list({ kind }, ctx);
										setKind(kind);
										setNotice("");
										setTitle(label);
										setRows(JSON.parse(data));
									});
								}}
							>
								{label}
							</Button>
						))}
					</div>
				</>
			)}

			{rows && (
				<>
					<strong>
						{title} · {rows.length}
					</strong>
					<input
						type="search"
						placeholder="Filtrer par nom, site ou adresse…"
						value={query}
						onChange={(e) => filter(e.target.value)}
					/>
					{rows
						.filter((r) => JSON.stringify(r).toLowerCase().includes(query.toLowerCase()))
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
													(r.verified ? "Vérifié" : "—"),
											)}{" "}
									{r.online === true ? "🟢" : r.online === false ? "⚪" : ""}
								</summary>
								{Object.entries(r).map(([k, v]) => (
									<div key={k} style={{ overflowWrap: "anywhere" }}>
										<small>{k}</small> · {String(v ?? "—")}
									</div>
								))}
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
	const id = kind === "private" ? row.siteResourceId : row.resourceId;
	const [diff, setDiff] = useState("");
	const [confirm, setConfirm] = useState("");
	const expectedName = row.name;
	if (typeof id !== "number" || typeof expectedName !== "string") return null;
	const target = { kind, id, expectedName };
	const subdomain = typeof row.subdomain === "string" ? row.subdomain : "";
	const web = kind === "private" && row.mode === "http";
	const host = kind === "private" && row.mode === "host";
	const port = String(web ? row.destinationPort : row.tcpPortRangeString);
	const confirmation = `SUPPRIMER ${kind} ${id} ${expectedName}`;

	return (
		<fieldset disabled={pending}>
			{edit && (
				<details>
					<summary>Modifier</summary>
					<form
						style={{ display: "grid", gap: 8 }}
						onChange={(e) => {
							if (!autoApply) return;
							const f = new FormData(e.currentTarget);
							const fields = [
								["name", "Nom", expectedName],
								["enabled", "Activation", row.enabled ? "yes" : "no"],
								["destination", "Destination", row.destination],
								["port", "Port", port],
								["scheme", "Protocole", row.scheme],
								["subdomain", "Sous-domaine", subdomain],
							] as const;
							const show = (k: string, v: unknown) =>
								k === "enabled" ? (v === "yes" ? "oui" : "non") : String(v || "—");
							setDiff(
								fields
									.filter(([k, , v]) => f.has(k) && f.get(k) !== v)
									.map(([k, label, v]) => `${label} : ${show(k, v)} → ${show(k, f.get(k))}`)
									.join("\n"),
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
							Nom <input required name="name" maxLength={255} defaultValue={expectedName} />
						</label>
						{row.mode === "http" && typeof row.domainId === "string" && typeof row.fullDomain === "string" && (
							<label>
								Sous-domaine{" "}
								<input
									name="subdomain"
									defaultValue={subdomain}
									required={!!subdomain}
									placeholder="Ex. grafana"
									maxLength={253}
								/>
								<br />
								<small>
									Adresse actuelle : {row.fullDomain} · Saisir uniquement le préfixe, sans le domaine.
								</small>
							</label>
						)}
						{typeof row.enabled === "boolean" && (
							<label>
								État{" "}
								<select name="enabled" defaultValue={row.enabled ? "yes" : "no"}>
									<option value="yes">Activée</option>
									<option value="no">Désactivée</option>
								</select>
							</label>
						)}
						{(web || host) && typeof row.destination === "string" && (
							<label>
								Destination <input required name="destination" defaultValue={row.destination} />
							</label>
						)}
						{(web || host) && /^\d+$/.test(port) && (
							<label>
								{web ? "Port interne" : "Port TCP"}{" "}
								<input required name="port" type="number" min={1} max={65535} defaultValue={port} />
							</label>
						)}
						{web && (
							<label>
								Protocole interne{" "}
								<select name="scheme" defaultValue={String(row.scheme)}>
									<option>http</option>
									<option>https</option>
								</select>
							</label>
						)}
						{autoApply && diff && (
							<div style={{ whiteSpace: "pre-wrap" }}>
								Modification de {expectedName} (#{id}) :<br />
								{diff}
							</div>
						)}
						<button type="submit" disabled={autoApply && !diff}>
							{autoApply ? "Appliquer les modifications" : "Prévisualiser les modifications"}
						</button>
					</form>
				</details>
			)}
			{remove && (
				<details>
					<summary>Supprimer…</summary>
					<label>
						Suppression définitive. Saisir <code>{confirmation}</code>{" "}
						<input value={confirm} onChange={(e) => setConfirm(e.target.value)} />
					</label>
					<button type="button" disabled={confirm !== confirmation} onClick={() => save(target, confirm)}>
						{autoApply ? "Supprimer définitivement" : "Prévisualiser la suppression"}
					</button>
				</details>
			)}
		</fieldset>
	);
}
