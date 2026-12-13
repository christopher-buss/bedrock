import { assert, describe, it } from "vitest";

import { environmentFrom } from "#tests/helpers/environment";
import { placeCurrent, universeCurrent } from "#tests/helpers/resources";
import { fakeStateStore } from "#tests/helpers/state-store";
import type { ResolvedConfig } from "../core/schema.ts";
import { asRobloxAssetId } from "../types/ids.ts";
import { readPreviewLiveRegistryAsync } from "./preview-live-registry.ts";

const ENVIRONMENT = "production";
const OUTPUTS = { rootPlaceId: asRobloxAssetId("901"), universeId: asRobloxAssetId("900") };

async function readWith(config: ResolvedConfig, resources: Parameters<typeof fakeStateStore>[0]) {
	return readPreviewLiveRegistryAsync(ENVIRONMENT, {
		config,
		getEnv: environmentFrom({}),
		live: false,
		readFile: async () => new Uint8Array(),
		statePort: fakeStateStore(resources).port,
	});
}

describe(readPreviewLiveRegistryAsync, () => {
	it("should fill in the universe ID State records for a universe bedrock provisioned", async ({
		expect,
	}) => {
		expect.assertions(1);

		const { universeId: _universeId, ...universe } = universeCurrent({ outputs: OUTPUTS });
		const result = await readWith(
			{ environments: {}, universe: { startPlace: "start" } },
			{
				initial: {
					[ENVIRONMENT]: {
						environment: ENVIRONMENT,
						resources: [placeCurrent(), universe],
						version: 1,
					},
				},
			},
		);
		assert(result.success);

		expect(result.data.config.universe).toStrictEqual({
			startPlace: "start",
			universeId: "900",
		});
	});

	it("should keep the universe ID the config names when State tracks another universe", async ({
		expect,
	}) => {
		expect.assertions(1);

		const config: ResolvedConfig = { environments: {}, universe: { universeId: "555" } };
		const result = await readWith(config, {
			initial: {
				[ENVIRONMENT]: {
					environment: ENVIRONMENT,
					resources: [universeCurrent({ outputs: OUTPUTS })],
					version: 1,
				},
			},
		});
		assert(result.success);

		expect(result.data.config).toBe(config);
	});
});
