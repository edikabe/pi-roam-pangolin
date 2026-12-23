import { pangolinPlugin as p } from "./plugin.ts";
export const messages = p.messages({
	en: {
		review: "Review changes",
		title: "Pangolin",
		view: "Inventory",
		read: "List resources",
		write: "Create private hosts and web apps",
		manage: "Edit and delete resources",
		setup: "Configure",
	},
	fr: {
		review: "Valider les changements",
		title: "Pangolin",
		view: "Inventaire",
		read: "Consulter les ressources",
		write: "Créer des ressources privées TCP et web",
		manage: "Modifier et supprimer des ressources",
		setup: "Configurer",
	},
});
