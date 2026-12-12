import type { ConfigValidationIssue } from "./config-error.ts";

/** The universe fields the start place rule reads, among any others. */
interface UniverseFields {
	readonly [field: string]: unknown;
	readonly startPlace?: string | undefined;
	readonly universeId?: string | undefined;
}

/**
 * The fields of one config layer (the root or an Environment) the rule reads.
 */
interface Layer {
	readonly places?: Readonly<Record<string, object>> | undefined;
	readonly universe?: undefined | UniverseFields;
}

/** Parsed config, as the root narrow sees it. */
interface StartPlaceConfig extends Layer {
	readonly environments: Readonly<Record<string, Layer>>;
}

/** One Environment's view of the config, as the rule checks it. */
interface EnvironmentView {
	readonly config: StartPlaceConfig;
	readonly environment: string;
	readonly overlay: Layer;
}

/**
 * Check `universe.startPlace` in every Environment. A universe that names no
 * `universeId` is provisioned, so it needs `startPlace` to name the place
 * entry that takes its root place. A declared `startPlace` must name a place
 * entry the Environment deploys, and the start place of a provisioned
 * universe cannot declare its own `placeId`.
 *
 * @param config - Parsed config with validated fields.
 * @returns Issues attributed to the layer that declares the offending field.
 */
export function collectStartPlaceIssues(
	config: StartPlaceConfig,
): ReadonlyArray<ConfigValidationIssue> {
	const isAnyAdopted = Object.values(config.environments).some(
		(overlay) => overlay.universe?.universeId !== undefined,
	);
	return Object.entries(config.environments).flatMap(([environment, overlay]) => {
		if (config.universe === undefined && overlay.universe === undefined) {
			return [];
		}

		// An Environment that only inherits a root universe with no ID, next
		// to one that names its own ID, is checked when a run selects it.
		if (isAnyAdopted && overlay.universe === undefined) {
			return [];
		}

		const view = { config, environment, overlay };
		const { startPlace } = { ...config.universe, ...overlay.universe };
		return startPlace === undefined
			? missingStartPlace(view)
			: startPlaceIssues(view, startPlace);
	});
}

function isProvisioned({ config, overlay }: EnvironmentView): boolean {
	return { ...config.universe, ...overlay.universe }.universeId === undefined;
}

function missingStartPlace(view: EnvironmentView): ReadonlyArray<ConfigValidationIssue> {
	if (!isProvisioned(view)) {
		return [];
	}

	const { environment, overlay } = view;
	return [
		{
			message: `Environment "${environment}" provisions a new universe, so universe.startPlace must name the place entry that becomes its root place.`,
			path:
				overlay.universe === undefined
					? ["universe", "startPlace"]
					: ["environments", environment, "universe", "startPlace"],
		},
	];
}

function startPlaceIssues(
	view: EnvironmentView,
	startPlace: string,
): ReadonlyArray<ConfigValidationIssue> {
	const { config, environment, overlay } = view;
	const environmentEntry = overlay.places?.[startPlace];
	const entries = [config.places?.[startPlace], environmentEntry].filter(
		(entry) => entry !== undefined,
	);
	if (entries.length === 0 || entries.some((entry) => "retired" in entry)) {
		return [
			{
				message: `universe.startPlace "${startPlace}" names no place entry in environment "${environment}".`,
				path:
					overlay.universe?.startPlace === undefined
						? ["universe", "startPlace"]
						: ["environments", environment, "universe", "startPlace"],
			},
		];
	}

	if (environmentEntry !== undefined && "placeId" in environmentEntry && isProvisioned(view)) {
		return [
			{
				message: `places.${startPlace} is the start place of a universe bedrock provisions, so it takes the new universe's root place and cannot declare placeId.`,
				path: ["environments", environment, "places", startPlace, "placeId"],
			},
		];
	}

	return [];
}
