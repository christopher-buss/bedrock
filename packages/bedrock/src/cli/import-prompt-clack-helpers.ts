import type {
	ConfirmOptions,
	GroupMultiSelectOptions,
	MultiSelectOptions,
	SelectOptions,
	TextOptions,
} from "@clack/prompts";

/**
 * Test seam for `createDefaultImportPromptPort`. Production callers
 * omit `helpers` and the port delegates to `@clack/prompts`. Slot signatures
 * pin clack's generic prompts to `string` values so a `vi.fn` can stand in.
 */
export interface ImportPromptClackHelpers {
	/** Yes/no prompt; defaults to `@clack/prompts`'s `confirm`. */
	readonly confirm: (options: ConfirmOptions) => Promise<boolean | symbol>;
	/**
	 * Grouped multiselect; defaults to `@clack/prompts`'s `groupMultiselect`.
	 */
	readonly groupMultiselect: (
		options: GroupMultiSelectOptions<string>,
	) => Promise<Array<string> | symbol>;
	/** Cancel predicate; defaults to `@clack/prompts`'s `isCancel`. */
	readonly isCancel: (value: unknown) => value is symbol;
	/** Multiselect; defaults to `@clack/prompts`'s `multiselect`. */
	readonly multiselect: (options: MultiSelectOptions<string>) => Promise<Array<string> | symbol>;
	/** Boxed message; defaults to `@clack/prompts`'s `note`. */
	readonly note: (message?: string, title?: string) => void;
	/** Single select; defaults to `@clack/prompts`'s `select`. */
	readonly select: (options: SelectOptions<string>) => Promise<string | symbol>;
	/** Text prompt; defaults to `@clack/prompts`'s `text`. */
	readonly text: (options: TextOptions) => Promise<string | symbol>;
}
