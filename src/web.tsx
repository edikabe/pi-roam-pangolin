import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { thingPage } from "@earendil-works/pi-roam/v1/web";
import { Instance, View } from "./contract.ts";
import { Screen } from "./inventory.tsx";
import { messages } from "./messages.ts";

function PangolinIcon() {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 24 24"
			width="1em"
			height="1em"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.8"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M12 2 3.5 5.3v5.2c0 5.3 3.6 9.2 8.5 11.5 4.9-2.3 8.5-6.2 8.5-11.5V5.3Z" />
			<path d="M12 8v3.4l-3.5 2.4m3.5-2.4 3.5 2.4" />
			<g fill="currentColor" stroke="none">
				<circle cx="12" cy="7.8" r="1.8" />
				<circle cx="8.5" cy="13.8" r="1.8" />
				<circle cx="15.5" cy="13.8" r="1.8" />
			</g>
		</svg>
	);
}
export default defineFacet((_host, self) => {
	thingPage(self, Instance, {
		title: messages.message("title"),
		icon: PangolinIcon,
		views: [
			{ id: View, title: messages.message("view"), area: "main", component: Screen, read: ["config", "pending"] },
		],
	});
	self.contribute(Translations, messages.translations);
});
