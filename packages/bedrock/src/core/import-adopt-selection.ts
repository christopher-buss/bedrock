import type {
	AdoptItem,
	AdoptSelection,
	ImportPlanInput,
	ImportRefusal,
} from "./import-plan-types.ts";

/**
 * The refusal of an adopt selection that is not live in the source
 * Environment.
 *
 * @param environment - The source Environment.
 * @param selection - Kind and Roblox ID of the selection.
 * @returns The `notLive` refusal.
 */
export function notLive(environment: string, { kind, robloxId }: AdoptSelection): ImportRefusal {
	const text =
		kind === "universe"
			? `is not the live universe of "${environment}".`
			: `is not a live place that "${environment}" declares.`;
	return { kind, message: `${kind} ${robloxId} ${text}`, reason: "notLive", robloxId };
}

/**
 * The refusal of an adopt selection that the same import stops tracking:
 * an untracked entry holds `retired`, which takes no other field.
 *
 * @param input - The plan input with the items to untrack.
 * @param selection - Kind and Roblox ID of the selection.
 * @returns The `untracked` refusal, or `undefined` when the import keeps
 *   the item tracked.
 */
export function untrackedRefusal(
	input: Pick<ImportPlanInput, "untrack">,
	{ kind, robloxId }: AdoptSelection,
): ImportRefusal | undefined {
	const stopped = (input.untrack ?? []).some((target) => {
		return target.kind === kind && target.robloxId === robloxId;
	});
	return stopped
		? {
				kind,
				message: `${kind} ${robloxId} is untracked by this import, so it adopts no fields.`,
				reason: "untracked",
				robloxId,
			}
		: undefined;
}

/**
 * Apply what the icon download found to an adopted item's icon field.
 *
 * @param item - The adoptable item.
 * @param icon - What the download found, if it ran.
 * @returns The item, its icon field unchanged when the icon is written.
 */
export function withIconOutcome(item: AdoptItem, icon: AdoptSelection["icon"]): AdoptItem {
	if (icon === undefined || icon === "write") {
		return item;
	}

	const status = icon === "same" ? "sameIcon" : "notDownloaded";
	return {
		...item,
		fields: item.fields.map((field) => {
			return field.field === "icon" && field.status === "adopt"
				? { field: "icon", status }
				: field;
		}),
	};
}
