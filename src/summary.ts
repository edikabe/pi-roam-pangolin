import { fr, type TextKey, type Translate } from "./messages.ts";

// Only inventory keys are translatable. IDs, ports, addresses, names and external status strings stay literal.
const fields = [
	"name",
	"enabled",
	"destination",
	"scheme",
	"destinationPort",
	"tcpPortRangeString",
	"subdomain",
	"proxyPort",
	"fullDomain",
	"mode",
	"siteNames",
	"siteIds",
	"udpPortRangeString",
	"alias",
	"ssl",
	"siteId",
	"siteResourceId",
	"resourceId",
	"niceId",
	"domainId",
	"baseDomain",
	"failed",
	"status",
	"type",
	"resourceCount",
	"disableIcmp",
	"health",
	"online",
	"verified",
] as const;
export function fieldLabel(t: Translate, field: string) {
	const key = fields.find((k) => k === field);
	return key ? t(key) : field;
}

// The French preview is part of the server's freshness check and is already stored on existing panels.
// Translate its fixed headings, never the data. The client JSON-quotes external values on description and
// diff lines, so consume each quoted string as one opaque token before matching separators or booleans.
const headings = ["editPrivate", "editPublic", "deletePrivate", "deletePublic"] as const;
const single = [
	"security",
	"roleAccess",
	"userAccess",
	"publicHeading",
	"createTcp",
	"createWeb",
	"site",
	"address",
	"org",
] as const;
const labels = new Map<string, TextKey>(([...fields, "webAddress"] as const).map((key) => [fr[key], key]));
function localLine(t: Translate, line: string) {
	for (const key of headings) if (line.startsWith(`${fr[key]} #`)) return t(key) + line.slice(fr[key].length);
	for (const key of single) {
		const prefix = `${fr[key]} : `;
		if (line.startsWith(prefix)) return t("field", t(key), line.slice(prefix.length));
	}
	for (const key of [
		"setPin",
		"setPassword",
		"accessWarning",
		"ssoWarning",
		"newCredential",
		"replaceCredential",
		"protectedNotice",
		"publicNotice",
		"inheritance",
		"irreversible",
	] as const)
		if (line === fr[key]) return t(key);
	if (line.startsWith("TCP : ") && line.endsWith(fr.restrictions))
		return `${t("field", "TCP", line.slice(6, -fr.restrictions.length))}${t("restrictions")}`;
	return line.replace(
		/"(?:[^"\\]|\\.)*"|(^| · )([^:·"]+) : |( → |(?<= : ))(oui|non)(?=$| · | → )/g,
		(token, separator, label, arrow, boolean) => {
			if (boolean) return arrow + t(boolean === "oui" ? "yes" : "no");
			const key = labels.get(label);
			return key ? separator + t("field", t(key), "") : token;
		},
	);
}
export function localSummary(t: Translate, summary: string) {
	return summary
		.split("\n")
		.map((line) => localLine(t, line))
		.join("\n");
}
