import type { AdoptItem } from "../core/import-plan-types.ts";
import type { ImportPromptClackHelpers } from "./default-import-prompt-port.ts";
import type { ImportPromptResult } from "./import-prompt-port.ts";

const CANCELLED = { err: { kind: "cancelled" }, success: false } as const;

/**
 * The label of a resource to adopt.
 *
 * @param item - The resource.
 * @returns `universe`, or `place:<key>`.
 */
export function adoptLabel({ key, kind }: AdoptItem): string {
	return kind === "universe" ? "universe" : `place:${key}`;
}

/**
 * The fields adopting a resource writes.
 *
 * @param item - The resource.
 * @returns The field names, comma-separated.
 */
export function adoptedFields({ fields }: AdoptItem): string {
	return fields
		.filter(({ status }) => status === "adopt")
		.map(({ field }) => field)
		.join(", ");
}

/**
 * Ask which resources to adopt; none are selected at first.
 *
 * @param helpers - The prompts.
 * @param adoptable - The resources that have fields to adopt.
 * @returns The picked resources, or a cancel.
 */
export async function promptAdoptAsync(
	helpers: Pick<ImportPromptClackHelpers, "isCancel" | "multiselect">,
	adoptable: ReadonlyArray<AdoptItem>,
): Promise<ImportPromptResult<ReadonlyArray<AdoptItem>>> {
	const result = await helpers.multiselect({
		message:
			"Adopt the fields config leaves unmanaged for which resources? Fields config declares stay as they are.",
		options: adoptable.map((item) => {
			return {
				hint: `writes ${adoptedFields(item)}`,
				label: adoptLabel(item),
				value: adoptValue(item),
			};
		}),
		required: false,
	});
	if (helpers.isCancel(result)) {
		return CANCELLED;
	}

	const chosen = new Set(result);
	return { data: adoptable.filter((item) => chosen.has(adoptValue(item))), success: true };
}

function adoptValue({ kind, robloxId }: AdoptItem): string {
	return `${kind}:${robloxId}`;
}
