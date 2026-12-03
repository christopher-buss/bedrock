import { adoptLabel } from "../core/import-adopt-request.ts";
import type { AdoptFieldStatus, AdoptItem } from "../core/import-plan-types.ts";

/** Every status an adopted resource reports, in print order. */
const STATUSES: ReadonlyArray<AdoptFieldStatus> = [
	"adopt",
	"declared",
	"noLiveValue",
	"unspecified",
	"placeholder",
	"startPlaceIcon",
	"sameIcon",
	"notDownloaded",
];

/**
 * The lines that report what an import did with each field of the adopted
 * universe and places.
 *
 * @param adopted - The adopted universe and places.
 * @param environment - The source Environment.
 * @returns One line per resource and status, in print order.
 */
export function adoptLines(
	adopted: ReadonlyArray<AdoptItem>,
	environment: string,
): ReadonlyArray<string> {
	return adopted.flatMap((item) => {
		const { fields } = item;
		const label = adoptLabel(item);
		return STATUSES.flatMap((status) => {
			const named = fields
				.filter((field) => field.status === status)
				.map(({ field }) => field);
			return named.length === 0
				? []
				: [`${label}: ${statusText(status, { environment, fields: named.join(", ") })}`];
		});
	});
}

function statusText(
	status: AdoptFieldStatus,
	{ environment, fields }: { readonly environment: string; readonly fields: string },
): string {
	switch (status) {
		case "adopt": {
			return `adopted ${fields}.`;
		}
		case "declared": {
			return `already declared, so unchanged: ${fields}.`;
		}
		case "noLiveValue": {
			return `no live value, so nothing written: ${fields}.`;
		}
		case "notDownloaded": {
			return "the live icon could not be downloaded, so it was not written.";
		}
		case "placeholder": {
			return `the live value is the redaction placeholder of "${environment}", so it was not written: ${fields}.`;
		}
		case "sameIcon": {
			return "the live icon matches the root icon file, so no overlay icon was written.";
		}
		case "startPlaceIcon": {
			return "the icon of the start place is the experience icon; adopt it as universe.icon.";
		}
		case "unspecified": {
			return "Roblox reports the visibility as unspecified, so it was skipped.";
		}
	}
}
