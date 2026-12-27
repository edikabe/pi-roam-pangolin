import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as ctx, type IdOf, Pi, uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { componentOf, ErrorLine, useThing } from "@earendil-works/pi-roam/v1/web";
import { Instance } from "../src/contract.ts";
import { Inventory } from "../src/inventory.tsx";
import { problem } from "../src/messages.ts";
import { pangolinPlugin } from "../src/plugin.ts";
import facet from "../src/web.tsx";

it("updates the open inventory and shared preview when the reader switches languages", async (t) => {
	const workspace = uuidv7() as WorkspaceId;
	const thing = uuidv7() as IdOf<typeof Instance>;
	const config = standInValue({ url: "https://example.org/v1", org: "demo", write: false });
	const expires = Date.now() + 600000;
	const pending = standInValue({
		id: "review",
		summary: 'Modifier la ressource privée #1234 · "Nom"',
		expires,
		snapshot: "",
	});
	const page = await pageStandIns(
		{
			language: "en",
			components: [componentOf(ErrorLine, ({ text }) => <div>{text}</div>)],
			facets: [{ name: pangolinPlugin.name, facet }],
			tree: {
				workspace,
				kind: Pi.name,
				name: "Pi",
				things: [{ thing, kind: Instance.name, name: "Pangolin", ticks: ["read", "review"] }],
			},
			serve: [
				standIn(Instance, ({ self }) => ({
					config: () => config.watch(self),
					pending: () => pending.watch(self),
					list: async ({ kind }) => {
						if (kind === "domains") throw problem("missingKey");
						return JSON.stringify([{ siteId: 12, name: "Nom", online: true, resourceCount: 12345 }]);
					},
					createPublic: async () => "",
					create: async () => "",
					update: async () => "",
					remove: async () => "",
					decide: async () => "",
					configure: async () => null,
				})),
			],
		},
		ctx,
	);
	t.after(() => page.close(ctx));
	function Panel() {
		const load = useThing(Instance, workspace, thing, ["config", "pending"]);
		return load.kind === "ready" ? <Inventory held={load.held} /> : null;
	}
	page.render(<Panel />);
	const { screen, user } = page;
	await screen.findByText('Edit private resource #1234 · "Nom"');
	await user.click(await screen.findByText("Domains"));
	await screen.findByText("The key is missing or inaccessible in macOS Keychain.");
	page.behavior.setLanguage("fr");
	await screen.findByText("Clé absente ou inaccessible dans le trousseau macOS.");
	page.behavior.setLanguage("en");
	await screen.findByText("The key is missing or inaccessible in macOS Keychain.");
	await user.click(await screen.findByText("Sites"));
	await screen.findByLabelText("Filter by name, site or address…");
	await screen.findByLabelText("Online");
	page.behavior.setLanguage("fr");
	await screen.findByText('Modifier la ressource privée #1234 · "Nom"');
	await screen.findByLabelText("En ligne");
	await screen.findByLabelText("Filtrer par nom, site ou adresse…");
	assert.ok(document.body.textContent?.includes(new Intl.NumberFormat("fr").format(12345)));
	assert.ok(document.body.textContent?.includes(new Date(expires).toLocaleTimeString("fr")));
	await user.click(await screen.findByText("Domaines"));
	await screen.findByText("Clé absente ou inaccessible dans le trousseau macOS.");
});
