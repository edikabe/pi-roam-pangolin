import type { Context } from "@earendil-works/pi-roam/v1";
import { type ThingViewProps, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { Instance, Protection } from "./contract.ts";
import { messages } from "./messages.ts";

type Capabilities = ThingViewProps<typeof Instance, ["config", "pending"]>["held"]["can"];
type Member = { id: string; name: string; admin: boolean };
export function AccessControls({
	security,
	id,
	name,
	run,
	ready,
	disabled,
}: {
	security: NonNullable<Capabilities["security"]>;
	id: number;
	name: string;
	run: (f: (ctx: Context) => Promise<void>) => void;
	ready: () => void;
	disabled: boolean;
}) {
	const { t } = useMessages(messages);
	const [method, choose] = useState<Protection["method"]>("pin");
	const [members, setMembers] = useState<Member[]>();
	const list = method === "users" || method === "roles";
	return (
		<fieldset disabled={disabled}>
			<legend>{t("security")}</legend>
			<select
				aria-label={t("security")}
				value={method}
				onChange={(event) => {
					choose(event.target.value as Protection["method"]);
					setMembers(undefined);
				}}
			>
				<option value="pin">{t("setPin")}</option>
				<option value="password">{t("setPassword")}</option>
				<option value="users">{t("userAccess")}</option>
				<option value="roles">{t("roleAccess")}</option>
			</select>
			{list && !members ? (
				<button
					type="button"
					onClick={() =>
						run(async (ctx) => setMembers(JSON.parse(await security.directory({ kind: method }, ctx))))
					}
				>
					{t("loadMembers")}
				</button>
			) : (
				<form
					onSubmit={(event) => {
						event.preventDefault();
						const ids = new window.FormData(event.currentTarget).getAll("member").map(String);
						run(async (ctx) => {
							await security.protect({ id, expectedName: name, method, ...(list ? { ids } : {}) }, ctx);
							ready();
						});
					}}
				>
					{members && (
						<>
							<p>{t("selectMembers")}</p>
							{members
								.filter((r) => !r.admin)
								.map((r) => (
									<label key={r.id} style={{ display: "block" }}>
										<input type="checkbox" name="member" value={r.id} />
										{r.name} · {r.id}
									</label>
								))}
						</>
					)}
					<button type="submit">{t("prepareAccess")}</button>
				</form>
			)}
		</fieldset>
	);
}
export function Approval({
	method,
	expired,
	confirm,
}: {
	method: Protection["method"];
	expired: boolean;
	confirm: (value?: string) => void;
}) {
	const { t } = useMessages(messages);
	const [custom, setCustom] = useState(false);
	return (
		<form
			autoComplete="off"
			onSubmit={(event) => {
				event.preventDefault();
				const el = event.currentTarget;
				const value = custom ? String(new window.FormData(el).get("credential")) : undefined;
				el.reset();
				setCustom(false);
				confirm(value);
			}}
		>
			{(method === "pin" || method === "password") && (
				<>
					<label>
						<input type="checkbox" checked={custom} onChange={(e) => setCustom(e.target.checked)} />
						{t("customAccess")}
					</label>
					{custom ? (
						<input
							required
							aria-label={t("customAccess")}
							type="password"
							autoComplete="new-password"
							name="credential"
							minLength={method === "pin" ? 6 : 12}
							maxLength={method === "pin" ? 6 : 100}
							pattern={method === "pin" ? "[0-9]{6}" : undefined}
						/>
					) : (
						<p>{t("generateAccess")}</p>
					)}
				</>
			)}
			<button type="submit" disabled={expired}>
				{t("confirmSecurity")}
			</button>
		</form>
	);
}
