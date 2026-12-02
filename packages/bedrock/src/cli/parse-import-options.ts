import type { Result } from "@bedrock-rbx/ocale";

import process from "node:process";

import type { ImportReadKind, ImportSelection } from "../core/import-plan-types.ts";
import type { AdoptTarget } from "../shell/import-adopt-icons.ts";
import { isRobloxAssetId } from "../types/ids.ts";
import {
	type CommonOptions,
	credentialOptions,
	type ParseOptionsError,
	resolveVerbose,
} from "./parse-options.ts";

/** Typed shape the import command consumes. */
export interface ImportOptions extends Pick<
	CommonOptions,
	"apiKey" | "configFile" | "githubToken"
> {
	/** The universes named by `--select universe:<id>`, to adopt. */
	readonly adopt: ReadonlyArray<AdoptTarget>;
	/** The Environment whose live items are imported. */
	readonly environment: string;
	/** The Kinds named by `--kind`; `undefined` reads every Kind. */
	readonly kinds: ReadonlyArray<ImportReadKind> | undefined;
	/**
	 * How `--select` items link in the other Environments: `auto` by name,
	 * `none` not at all; `undefined` when `--link` is not given.
	 */
	readonly link: "auto" | "none" | undefined;
	/** The items named by `--select`, in flag order. */
	readonly selections: ReadonlyArray<ImportSelection>;
	/** Whether failures print their verbose diagnostics. */
	readonly verbose: boolean;
	/** Whether `--yes` was given, which imports without prompts. */
	readonly yes: boolean;
}

/** Why the import flags were refused. */
export type ParseImportError =
	| ParseOptionsError
	| { readonly kind: "invalidKind"; readonly received: string }
	| { readonly kind: "invalidSelection"; readonly received: string }
	| {
			readonly kind: "selectionOutsideKinds";
			readonly kinds: ReadonlyArray<ImportReadKind>;
			readonly received: string;
			readonly selection: NamedItem;
	  };

/** An item `--select` names: a Kind an import reads, and a Roblox ID. */
interface NamedItem {
	readonly kind: ImportReadKind;
	readonly robloxId: ImportSelection["robloxId"];
}

const RECOGNIZED_FLAGS: ReadonlySet<string> = new Set([
	"--",
	"_",
	"api-key",
	"apiKey",
	"config",
	"environment",
	"github-token",
	"githubToken",
	"h",
	"help",
	"kind",
	"link",
	"select",
	"v",
	"verbose",
	"version",
	"yes",
]);

/** How `--kind` and `--select` spell each Kind, in help order. */
const KIND_SPELLINGS: ReadonlyArray<readonly [string, ImportReadKind]> = [
	["game-pass", "gamePass"],
	["developer-product", "developerProduct"],
	["badge", "badge"],
	["place", "place"],
	["universe", "universe"],
];

/** The `--kind` spellings, in the order help lists them. */
export const KIND_NAMES: ReadonlyArray<string> = KIND_SPELLINGS.map(([flag]) => flag);

const FLAG_OF: ReadonlyMap<ImportReadKind, string> = new Map(
	KIND_SPELLINGS.map(([flag, kind]) => [kind, flag]),
);

/** Each Kind by its flag spelling or its own name. */
const READ_KINDS: ReadonlyMap<string, ImportReadKind> = new Map([
	...KIND_SPELLINGS,
	...KIND_SPELLINGS.map(([, kind]) => [kind, kind] as const),
]);

const SELECTION = /^([A-Za-z-]+):([^:]+)$/;

/**
 * How `--kind` and `--select` spell a Kind.
 *
 * @param kind - A Kind an import can read.
 * @returns Its flag spelling, such as `game-pass`.
 */
export function kindFlag(kind: ImportReadKind): string {
	return String(FLAG_OF.get(kind));
}

/**
 * Translate the raw sade options of `bedrock import` into typed options.
 * `--environment` falls back to `BEDROCK_ENVIRONMENT`, and `--verbose` to
 * `BEDROCK_VERBOSE`.
 *
 * @param rawOptions - The options object sade hands the action callback.
 * @param getEnvironment - Reads an environment variable.
 * @returns The typed options, or the offending flag or selection.
 */
export function parseImportOptions(
	rawOptions: Readonly<Record<string, unknown>>,
	getEnvironment: (name: string) => string | undefined = (name) => process.env[name],
): Result<ImportOptions, ParseImportError> {
	const unknown = Object.keys(rawOptions).find((key) => !RECOGNIZED_FLAGS.has(key));
	if (unknown !== undefined) {
		return { err: { flag: unknown, kind: "unknownFlag" }, success: false };
	}

	const environment = resolveEnvironment(rawOptions["environment"], getEnvironment);
	if (!environment.success) {
		return environment;
	}

	const items = parseItems(rawOptions);
	if (!items.success) {
		return items;
	}

	const switches = resolveSwitches(rawOptions, getEnvironment);
	if (!switches.success) {
		return switches;
	}

	return {
		data: {
			...credentialOptions(rawOptions),
			environment: environment.data,
			...items.data,
			...switches.data,
		},
		success: true,
	};
}

function resolveEnvironment(
	raw: unknown,
	getEnvironment: (name: string) => string | undefined,
): Result<string, ParseOptionsError> {
	const value = raw ?? getEnvironment("BEDROCK_ENVIRONMENT");
	if (value === undefined) {
		return { err: { flag: "environment", kind: "missingRequired" }, success: false };
	}

	if (typeof value !== "string" || value === "") {
		return { err: { flag: "environment", kind: "invalidValue" }, success: false };
	}

	return { data: value, success: true };
}

function parseLink(raw: unknown): Result<ImportOptions["link"], ParseOptionsError> {
	return raw === undefined || raw === "auto" || raw === "none"
		? { data: raw, success: true }
		: { err: { flag: "link", kind: "invalidValue" }, success: false };
}

function resolveSwitches(
	rawOptions: Readonly<Record<string, unknown>>,
	getEnvironment: (name: string) => string | undefined,
): Result<Pick<ImportOptions, "link" | "verbose" | "yes">, ParseOptionsError> {
	const verbose = resolveVerbose(rawOptions["verbose"], getEnvironment);
	if (!verbose.success) {
		return verbose;
	}

	const { yes } = rawOptions;
	if (yes !== undefined && typeof yes !== "boolean") {
		return { err: { flag: "yes", kind: "switchGivenValue" }, success: false };
	}

	const link = parseLink(rawOptions["link"]);
	return link.success
		? { data: { link: link.data, verbose: verbose.data, yes: yes === true }, success: true }
		: link;
}

function parseKinds(
	raw: unknown,
): Result<ReadonlyArray<ImportReadKind> | undefined, ParseImportError> {
	if (raw === undefined) {
		return { data: undefined, success: true };
	}

	const kinds: Array<ImportReadKind> = [];
	for (const value of [raw].flat()) {
		if (typeof value !== "string") {
			return { err: { flag: "kind", kind: "invalidValue" }, success: false };
		}

		for (const name of value.split(",")) {
			const kind = READ_KINDS.get(name);
			if (kind === undefined) {
				return { err: { kind: "invalidKind", received: name }, success: false };
			}

			kinds.push(kind);
		}
	}

	return { data: kinds, success: true };
}

function parseSelection(raw: string): NamedItem | undefined {
	const match = SELECTION.exec(raw);
	if (match === null) {
		return undefined;
	}

	const kind = READ_KINDS.get(String(match[1]));
	const robloxId = String(match[2]);
	return kind !== undefined && isRobloxAssetId(robloxId) ? { kind, robloxId } : undefined;
}

function parseSelections(
	raw: unknown,
	kinds: ReadonlyArray<ImportReadKind> | undefined,
): Result<Pick<ImportOptions, "adopt" | "selections">, ParseImportError> {
	const values: ReadonlyArray<unknown> = raw === undefined ? [] : [raw].flat();
	const adopt: Array<AdoptTarget> = [];
	const selections: Array<ImportSelection> = [];
	for (const value of values) {
		if (typeof value !== "string") {
			return { err: { flag: "select", kind: "invalidValue" }, success: false };
		}

		const selection = parseSelection(value);
		if (selection === undefined) {
			return { err: { kind: "invalidSelection", received: value }, success: false };
		}

		if (kinds !== undefined && !kinds.includes(selection.kind)) {
			return {
				err: { kind: "selectionOutsideKinds", kinds, received: value, selection },
				success: false,
			};
		}

		const { kind, robloxId } = selection;
		if (kind === "universe") {
			adopt.push({ kind, robloxId });
		} else {
			selections.push({ kind, robloxId });
		}
	}

	return { data: { adopt, selections }, success: true };
}

function parseItems(
	rawOptions: Readonly<Record<string, unknown>>,
): Result<Pick<ImportOptions, "adopt" | "kinds" | "selections">, ParseImportError> {
	const kinds = parseKinds(rawOptions["kind"]);
	if (!kinds.success) {
		return kinds;
	}

	const selections = parseSelections(rawOptions["select"], kinds.data);
	return selections.success
		? { data: { kinds: kinds.data, ...selections.data }, success: true }
		: selections;
}
