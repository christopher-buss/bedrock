import type { Result } from "@bedrock-rbx/ocale";

import type { ResourceCurrentState } from "../core/resources.ts";
import type { ResolvedConfig } from "../core/schema.ts";
import { bindStartPlace, unboundStartPlaceKey } from "../core/start-place-binding.ts";
import type { BedrockState } from "../core/state.ts";
import type { ResourceDriver } from "../ports/resource-driver.ts";
import { asRobloxAssetId, type RobloxAssetId } from "../types/ids.ts";
import type { MissingCredentialError } from "./build-state-port.ts";
import type { LiveCheckError } from "./read-live-state.ts";

/** Inputs of {@link bindStartPlaceAsync}. */
export interface BindStartPlaceInputs {
	/** The resolved config, with the universe ID filled in. */
	readonly config: ResolvedConfig;
	/** The resources State tracks. */
	readonly resources: ReadonlyArray<ResourceCurrentState>;
	/**
	 * Builds the universe Driver, called only when the root place is read
	 * live.
	 */
	readonly universe: () => Result<ResourceDriver<"universe"> | undefined, MissingCredentialError>;
}

/**
 * Bind a start place entry that names no `placeId` to the universe's root
 * place before the Diff, so the Diff updates the root place and never creates
 * a second place. The root place comes from the universe State tracks, else
 * from a live read of the universe the config names.
 *
 * @param inputs - The config, the tracked resources, and the universe Driver.
 * @returns The State entry to record, `undefined` when nothing is bound, or
 *   why the universe could not be read.
 */
export async function bindStartPlaceAsync(
	inputs: BindStartPlaceInputs,
): Promise<
	Result<ResourceCurrentState<"place"> | undefined, LiveCheckError | MissingCredentialError>
> {
	const key = unboundStartPlaceKey(inputs.config);
	const isTracked = inputs.resources.some((resource) => {
		return resource.kind === "place" && resource.key === key;
	});
	if (key === undefined || isTracked) {
		return { data: undefined, success: true };
	}

	const root = await rootPlaceIdAsync(inputs);
	if (!root.success) {
		return root;
	}

	return {
		data:
			root.data === undefined
				? undefined
				: bindStartPlace(inputs.resources, { key, rootPlaceId: root.data }),
		success: true,
	};
}

/**
 * Bind the start place to the universe's root place in a saved State that is
 * not written, as a preview compares it.
 *
 * @param inputs - The config, the Environment, the saved State, and the
 *   universe Driver.
 * @returns The State with the start place bound, or why the universe could
 *   not be read.
 */
export async function bindStateStartPlaceAsync({
	environment,
	state,
	...inputs
}: Pick<BindStartPlaceInputs, "config" | "universe"> & {
	readonly environment: string;
	readonly state: BedrockState | undefined;
}): Promise<Result<BedrockState | undefined, LiveCheckError | MissingCredentialError>> {
	const resources = state?.resources ?? [];
	const bound = await bindStartPlaceAsync({ ...inputs, resources });
	if (!bound.success || bound.data === undefined) {
		return bound.success ? { data: state, success: true } : bound;
	}

	return {
		data: {
			...(state ?? { environment, version: 1 }),
			resources: [bound.data, ...resources],
		},
		success: true,
	};
}

async function rootPlaceIdAsync({
	config,
	resources,
	universe,
}: BindStartPlaceInputs): Promise<
	Result<RobloxAssetId | undefined, LiveCheckError | MissingCredentialError>
> {
	const tracked = resources.find(
		(resource): resource is ResourceCurrentState<"universe"> => resource.kind === "universe",
	);
	const universeId = config.universe?.universeId;
	if (tracked !== undefined || universeId === undefined) {
		return { data: tracked?.outputs.rootPlaceId, success: true };
	}

	const driver = universe();
	if (!driver.success) {
		return driver;
	}

	const live = await driver.data?.read?.(asRobloxAssetId(universeId));
	if (live?.success === false) {
		return {
			err: { cause: live.err, kind: "liveCheckFailed", resourceKind: "universe" },
			success: false,
		};
	}

	return { data: live?.data?.outputs.rootPlaceId, success: true };
}
