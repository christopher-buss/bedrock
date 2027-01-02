import { BadgesClient } from "@bedrock-rbx/ocale/badges";
import { createFakeHttpClient, validBadgeBody } from "@bedrock-rbx/ocale/testing";

import { assert, describe, it } from "vitest";

import { fakeStateStore } from "#tests/helpers/state-store";
import { fakeUniverses } from "#tests/helpers/universe-owner";
import { createBadgeDriver } from "../adapters/badge-driver.ts";
import type { Config } from "../core/schema.ts";
import { asRobloxAssetId } from "../types/ids.ts";
import { deploy } from "./deploy.ts";

const UNIVERSE_ID = asRobloxAssetId("1234567890");
const ICON = { "en-us": "assets/badge.png" } as const;

const CONFIG = {
	badges: {
		alpha: { name: "Alpha", description: "First.", icon: ICON },
		beta: { name: "Beta", description: "Second.", icon: ICON },
		gamma: { name: "Gamma", description: "Third.", icon: ICON },
	},
	environments: { dev: { allowDeferredCreates: true } },
} satisfies Config;

const trap = {
	async create(): Promise<never> {
		throw new Error("Unexpected create");
	},
	async retire(): Promise<never> {
		throw new Error("Unexpected retire");
	},
};

async function readIconAsync(): Promise<Uint8Array> {
	return new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
}

describe(deploy, () => {
	it("should create only the badges the free quota covers and defer the rest", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const httpClient = createFakeHttpClient()
			.mockResponse({ body: 1, status: 200 })
			.mockResponse({ body: validBadgeBody({ id: 111, iconImageId: 112 }), status: 200 });
		const result = await deploy({
			config: CONFIG,
			environment: "dev",
			live: false,
			readFile: readIconAsync,
			registry: {
				badge: createBadgeDriver({
					client: new BadgesClient({
						credential: { apiKey: "fake", kind: "apiKey" },
						httpClient,
						sleep: async () => {},
					}),
					readFile: readIconAsync,
					universeId: UNIVERSE_ID,
					universes: fakeUniverses(),
				}),
				developerProduct: trap,
				gamePass: trap,
				place: trap,
				universe: trap,
			},
			statePort: fakeStateStore().port,
		});

		assert(result.success, JSON.stringify(result));

		expect(result.data.deferredCreates).toStrictEqual([
			{ key: "beta", kind: "badge" },
			{ key: "gamma", kind: "badge" },
		]);
		expect(httpClient.requests.filter(({ request }) => request.method === "POST")).toHaveLength(
			1,
		);
	});
});
