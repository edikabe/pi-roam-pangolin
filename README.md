# Pangolin

[Français](README.fr.md) · [Browse all Pi Roam plugins by edikabe](https://edikabe.github.io/pi-roam-plugins/)

Browse sites, domains and public or private resources. Create private hosts and web apps, prepare disabled public HTTPS resources, preview edits and review deletions. The panel requires **macOS** for Keychain access. This is an independent community plugin.

The panel follows the language selected in Pi Roam or the browser language in automatic mode (English and French, with English as fallback). Switching languages updates the open panel, including shared previews. Names, addresses, identifiers, protocol values and raw Pangolin statuses remain unchanged.

## Quick start

1. In Pi Roam → Plugins → Add plugin, paste `git:github.com/edikabe/pi-roam-pangolin`. Ask your agent to create one Pangolin panel per organization.
2. As the Pi owner and panel admin, open **Connection**, enter the HTTPS Integration API URL ending in `/v1` and the organization ID, not its display name. Keep writes disabled, click **Review configuration**, then **Confirm configuration**.
3. In macOS Keychain Access on the server, add a generic password to the login keychain. Use the exact service name shown in the panel, your organization ID as account and a least-privilege organization API key as password. Never use a root key. Click **Sites** to test.
4. Enable creation, edits or deletion separately if needed. By default a human editor must approve the preview within ten minutes. The owner can opt into **Run without human confirmation** to let agents apply permitted changes after the preview, including deletions if enabled. Share the panel only with trusted editors. See [Contributing](CONTRIBUTING.md) to run tests.

## Prepare a public HTTPS resource

In **Connection**, enable **Allow agents to create disabled public HTTPS resources and targets** and confirm the configuration. This permission starts off, including on upgraded panels. It does not grant general editing or deletion. The API key must list sites, domains and both inventories, create, read and update public resources, and list and create targets.

Ask: “Prepare a disabled public HTTPS resource called Demo at `demo.example.org` on Home, pointing to `http://192.0.2.1:8080`.” The `create_public` tool takes `siteId`, `name`, `hostname` (full name under a verified domain), `destination` (IP or FQDN), `port` and `scheme` (`http` or `https` internally). External HTTPS is mandatory. The normal preview and owner-controlled confirmation settings apply.

**Pangolin 1.28.3 can briefly enable the empty resource.** The plugin sends no destination at creation. It disables the resource and checks HTTPS, identity, disabled state and the absence of targets before adding a disabled target. It reads both back. These calls are not atomic. After an error, inspect the resource and targets in Pangolin before retrying: partial objects may remain. No automatic deletion or retry.

**This is not a temporary share.** Before enabling the target and resource, check sign-in options, sessions, connectivity, certificate and any expiry in Pangolin. The plugin does not activate the route or schedule expiry as part of provisioning or protection.

## PIN, password and SSO assignments

Enable access protection separately in **Connection** (off by default). This lets editors and their agents list organization usernames and roles. The organization key needs public resource list/read and the relevant `setResourcePincode`, `setResourcePassword`, `setResourceUsers` or `setResourceRoles` action. For SSO also allow listing the corresponding organization and resource members. Protected creation requires public creation permission too.

- Ask “Prepare Demo with a random PIN” during creation (`create_public`, optional `protection`: `pin`, `password`, `users` or `roles`). For an existing **disabled public HTTPS** resource with its own policy, expand the row in **Public** or ask the agent to use `protect`. Active resources and shared policies are refused.
- The Pi owner with panel admin rights must confirm the preview within ten minutes, **even in automatic mode**. Never type secrets in chat. Choose generation or enter a six-digit PIN or 12–100 character password in the owner panel. Generated secrets appear there once for up to 60 seconds. The plugin does not store them in previews or settings.
- For enabled SSO, use `access_directory` and pass string `ids` for **one complete replacement list**. An empty list clears non-admin assignments in that list on existing resources only. Admin roles, the other list and other sign-in options are not removed. Roles are Pangolin roles, not external identity-provider groups.

The plugin checks the resulting assignments or credential ID, not a live login. An unchanged credential ID is inconclusive. A PIN or password is not a second factor; other sign-in methods or existing sessions may still grant access. If verification fails, inspect Pangolin before retrying. Never assume a resource is accessible only to the selected users.

## Credentials and private TCP hosts

The Keychain service name is `edikabe.pangolin:` followed by the API URL without a trailing slash. The plugin reads the key with macOS `security`. Panels for the same URL and organization share the key. Removing the panel does not remove the key.

Click **Sites**, **Domains**, **Private** or **Public**. Each inventory requires its corresponding list permission. Private creation also requires private resource creation permission and the matching panel setting. If you receive HTTP 429, wait before retrying. Refresh the inventory before retrying a failed write.

Ask your agent: “Create Grafana on the Home site, destination 192.0.2.1, TCP port 3000.” The tool checks the site and looks for duplicates. It creates a private host without explicit user, role or client assignments. Check inherited access in Pangolin.

Designed for API 1.28.3. [Development](CONTRIBUTING.md): local Pi Roam SDK 1.10.0, `npm run check`, `npm test`, `npm run test:page` and `node --test test/panel.test.mjs`. Tests do not contact a real server.

## Private web apps

Ask: “Create a private HTTPS resource `app.example.org` pointing to `http://192.0.2.1:3000` on Home.” The key must also be able to list domains and public resources to verify the hostname. Creation only uses the private endpoint. The `web` option separates `hostname` (fully qualified DNS name), `ssl` (browser HTTPS by default) and `scheme` (internal protocol). After creation check client access, the certificate and the names accepted by the application.

## Editing and deleting

In **Connection**, the owner with panel Admin access can independently enable editing and deletion. Both are off by default even if creation is enabled. These settings apply to editors and their agents. The organization key needs permission to list and perform the operation for the selected resource type.

In **Private** or **Public**, expand a resource. **Edit** changes the name and state. For private TCP hosts and web apps you can change the destination and port (single TCP port only for hosts); for private web apps you can change the internal HTTP/HTTPS protocol. For private or public web resources, **Subdomain** takes only the prefix: `stats` replaces `grafana` in `grafana.example.org`. The base domain stays the same. The key must be able to list domains and both inventories to check conflicts. You cannot edit access rights or public targets. **Delete…** requires typing the displayed phrase. Deletion is permanent.

Ask your agent: “Disable the public Grafana resource” or “Delete the private Grafana resource.” The deletion phrase does not replace preview approval. Before every operation the plugin checks the type, ID and name against the organization inventory. After an error, refresh before retrying.

## Mandatory preview and optional human approval

For each creation, edit or deletion, the plugin prepares a summary without writing to Pangolin. It shows the organization, target and changes (before → after). The agent receives the summary and the panel displays it. By default a human editor must **confirm** or **cancel** in the panel. Only one request per panel can be active, for 10 minutes. Expired requests cannot be executed. Changing the configuration cancels the pending request.

In **Connection**, the owner with panel Admin access may enable **Run without human confirmation** (off by default). A preview is still generated before writing. The agent receives a single-use ID and can call `apply` without waiting for approval. The panel shows changes as you type without asking for a second confirmation. The deletion phrase remains mandatory in the panel. This grants no additional permissions but applies to permitted operations **except access protection**, including permanent deletion. Agents are instructed to present the summary before calling `apply`; the server cannot verify that it has been read.

Before writing, the server rechecks the data and rejects stale previews. The check and the write are not an atomic transaction in Pangolin. Do not edit the same resource concurrently. Reads need no confirmation.
