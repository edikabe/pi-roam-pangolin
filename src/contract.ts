import {
	admin,
	arr,
	bool,
	editor,
	type IdOf,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { pangolinPlugin as p } from "./plugin.ts";
export const View = p.view("inventory");
const base = { url: str({ max: 512 }), org: str({ max: 128 }), write: bool() };
const Legacy = obj(base);
const permissions = { ...base, edit: opt(bool()), remove: opt(bool()) };
const PreviousConfig = obj(permissions);
const options = { ...permissions, autoApply: opt(bool()) };
const ConfigV5 = obj(options);
const v6Settings = { ...options, publicWrite: opt(bool()) };
const ConfigV6 = obj(v6Settings);
export const Config = obj({ ...v6Settings, access: opt(bool()) });
export type Settings = Static<typeof Config>;
export const fields = {
	name: str({ min: 1, max: 255 }),
	siteId: int({ min: 1 }),
	destination: str({ min: 1, max: 253 }),
	port: int({ min: 1, max: 65535 }),
	web: opt(
		obj({ hostname: str({ min: 3, max: 253 }), scheme: str(), ssl: opt(bool()), allowSharedTarget: opt(bool()) }),
	),
};
export const Host = obj(fields);
export type Draft = Static<typeof Host>;
const V1 = p.thing("instance", {
	version: 1,
	make: { atLeast: editor },
	placeAtLeast: editor,
	state: { config: Legacy },
	methods: {
		configure: method(Legacy, nul()),
		list: method(obj({ kind: str() }), str()),
		create: method(Host, str()),
	},
	ticks: {
		read: { label: messages.message("read"), gives: ["config", "list"], atLeast: editor },
		write: { label: messages.message("write"), gives: ["read", "create"], atLeast: editor },
		setup: { label: messages.message("setup"), gives: ["read", "configure"], atLeast: admin },
	},
});
export const target = { kind: str(), id: int({ min: 1 }), expectedName: fields.name };
const previousChanges = {
	...target,
	name: opt(fields.name),
	enabled: opt(bool()),
	destination: opt(fields.destination),
	port: opt(fields.port),
	scheme: opt(str()),
};
export const deletion = { ...target, confirm: str() };
export const changes = { ...previousChanges, subdomain: opt(str({ min: 1, max: 253 })) };
const Update = obj(changes),
	Remove = obj(deletion);
export type Change = Static<typeof Update>;
export type Removal = Static<typeof Remove>;
const V2 = V1.evolve(
	(e) =>
		e
			.state("config", PreviousConfig)
			.args("configure", PreviousConfig)
			.addMethod("update", obj(previousChanges), str())
			.addMethod("remove", Remove, str())
			.addTick("manage", { label: messages.message("manage"), gives: ["read", "update", "remove"] }),
	{ atLeast: { manage: editor } },
);
const V3 = V2.evolve((e) => e.args("update", Update));
export const publicFields = {
	name: fields.name,
	siteId: fields.siteId,
	destination: fields.destination,
	port: fields.port,
	hostname: str({ min: 3, max: 253 }),
	scheme: str(),
};
const PublicHost = obj(publicFields);
export type PublicDraft = Static<typeof PublicHost>;
const reviewFields = {
	id: str(),
	summary: str(),
	expires: int(),
	snapshot: str(),
	create: opt(Host),
	update: opt(Update),
	remove: opt(Remove),
};
const ProposalV4 = obj(reviewFields);
const proposalFields = { ...reviewFields, createPublic: opt(PublicHost) };
const ProposalV6 = obj(proposalFields);

export const protectionFields = {
	id: target.id,
	expectedName: target.expectedName,
	method: oneOf("pin", "password", "users", "roles"),
	ids: opt(arr(str({ min: 1, max: 255 }), { max: 200 })),
};
const Protect = obj(protectionFields);
const NewProtected = obj({ draft: PublicHost, method: protectionFields.method, ids: protectionFields.ids });
const Security = union([Protect, NewProtected]);
export type Protection = Static<typeof Protect>;
export type SecurityRequest = Static<typeof Security>;
export const Proposal = obj({ ...proposalFields, security: opt(Security) });
export type Pending = Static<typeof Proposal>;
const V4 = V3.evolve(
	(e) =>
		e
			.addState("pending", ProposalV4)
			.addMethod("decide", obj({ id: str(), approve: bool() }), str())
			.addTick("review", { label: messages.message("review"), gives: ["read", "pending", "decide"] }),
	{ atLeast: { review: editor } },
);
const V5 = V4.evolve((e) => e.state("config", ConfigV5).args("configure", ConfigV5));
const V6 = V5.evolve(
	(e) =>
		e
			.state("config", ConfigV6)
			.args("configure", ConfigV6)
			.state("pending", ProposalV6)
			.addMethod("createPublic", PublicHost, str())
			.addTick("publish", { label: messages.message("publicCreation"), gives: ["read", "createPublic"] }),
	{ atLeast: { publish: editor } },
);
export const Instance = V6.evolve(
	(e) =>
		e
			.state("config", Config)
			.args("configure", Config)
			.state("pending", Proposal)
			.addMethod("protect", Protect, str())
			.addMethod("createProtected", NewProtected, str())
			.addMethod("directory", obj({ kind: oneOf("users", "roles") }), str())
			.addMethod("authorize", obj({ id: str(), secret: opt(str({ min: 1, max: 100 })) }), str())
			.addTick("security", {
				label: messages.message("security"),
				gives: ["read", "protect", "createProtected", "directory"],
			})
			.addTick("approveSecurity", { label: messages.message("confirmSecurity"), gives: ["review", "authorize"] }),
	{ atLeast: { security: editor, approveSecurity: admin } },
);
export const InstanceId = str<IdOf<typeof Instance>>();
