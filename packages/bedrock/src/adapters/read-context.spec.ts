import { AssetsClient } from "@bedrock-rbx/ocale/assets";
import { BadgesClient } from "@bedrock-rbx/ocale/badges";
import { DeveloperProductsClient } from "@bedrock-rbx/ocale/developer-products";
import { GamePassesClient } from "@bedrock-rbx/ocale/game-passes";
import { PlacesClient } from "@bedrock-rbx/ocale/places";
import {
	createFakeHttpClient,
	type FakeHttpClient,
	validPlaceBody,
	validUniverseBody,
} from "@bedrock-rbx/ocale/testing";
import { UniversesClient } from "@bedrock-rbx/ocale/universes";

import { describe, it } from "vitest";

import { mockLiveIcon } from "#tests/helpers/asset-icon";
import { asRobloxAssetId } from "../types/ids.ts";
import { createBadgeDriver } from "./badge-driver.ts";
import { createDeveloperProductDriver } from "./developer-product-driver.ts";
import { createGamePassDriver } from "./game-pass-driver.ts";
import { createPlaceDriver } from "./place-driver.ts";
import { createUniverseDriver } from "./universe-driver.ts";

const UNIVERSE = asRobloxAssetId("1234567890");
const ID = asRobloxAssetId("11");
const LOCATION = "https://cdn.example.test/v1/bytes/icon";

function drivers(http: FakeHttpClient) {
	const options = {
		credential: { apiKey: "fake", kind: "apiKey" as const },
		httpClient: http,
		sleep: async () => {},
	};
	const assets = new AssetsClient({
		...options,
		fetch: async () => new Response(new Uint8Array([1])),
	});
	const universes = new UniversesClient(options);
	const shared = { assets, readFile: async () => new Uint8Array(), universeId: UNIVERSE };
	return {
		badge: createBadgeDriver({ ...shared, client: new BadgesClient(options), universes }),
		developerProduct: createDeveloperProductDriver({
			...shared,
			client: new DeveloperProductsClient(options),
		}),
		gamePass: createGamePassDriver({ ...shared, client: new GamePassesClient(options) }),
		place: createPlaceDriver({
			client: new PlacesClient(options),
			icon: { assets, universes },
			readFile: async () => new Uint8Array(),
			universeId: UNIVERSE,
		}),
		universe: createUniverseDriver({
			icon: { assets, readFile: async () => new Uint8Array() },
			places: new PlacesClient(options),
			universes,
		}),
	};
}

/**
 * Run `send` with a read context, abort it, and report whether each
 * request the reads sent saw the abort.
 *
 * @param http - The fake client the reads send through.
 * @param send - Sends the reads with the given context.
 * @returns Whether each sent request's signal aborted, in send order.
 */
async function abortedRequestsAsync(
	http: FakeHttpClient,
	send: (context: { readonly signal: AbortSignal }) => Promise<unknown>,
): Promise<ReadonlyArray<boolean | undefined>> {
	const controller = new AbortController();
	await send({ signal: controller.signal });
	controller.abort();
	return http.requests.map(({ config }) => config.signal?.aborted);
}

function failing(count: number): FakeHttpClient {
	const http = createFakeHttpClient();
	for (let index = 0; index < count; index++) {
		http.mockApiError({ statusCode: 400 });
	}

	return http;
}

describe("driver read context", () => {
	it("should send the read signal on each game pass and developer product read", async ({
		expect,
	}) => {
		expect.assertions(1);

		const http = failing(4);
		const { developerProduct, gamePass } = drivers(http);

		const aborted = await abortedRequestsAsync(http, async (context) => {
			await gamePass.list!(context);
			await gamePass.read!(ID, context);
			await developerProduct.list!(context);
			await developerProduct.read!(ID, context);
		});

		expect(aborted).toStrictEqual([true, true, true, true]);
	});

	it("should send the read signal on each badge read and quota read", async ({ expect }) => {
		expect.assertions(1);

		const http = failing(4);
		const { badge } = drivers(http);

		const aborted = await abortedRequestsAsync(http, async (context) => {
			await badge.list!(context);
			await badge.read!(ID, context);
			await badge.readCreateCapacity!(context);
			await badge.readCreatePrice!(context);
		});

		expect(aborted).toStrictEqual([true, true, true, true]);
	});

	it("should send the read signal on the stored icon download", async ({ expect }) => {
		expect.assertions(1);

		const http = createFakeHttpClient().mockResponse({
			body: { location: LOCATION },
			status: 200,
		});
		const { gamePass } = drivers(http);

		const aborted = await abortedRequestsAsync(http, async (context) => {
			await gamePass.readIcon!(
				{ kind: "gamePass", outputs: { iconAssetIds: { "en-us": ID } } },
				context,
			);
		});

		expect(aborted).toStrictEqual([true]);
	});

	it("should send the read signal on the place list, each place read, its icon read, and the key probe", async ({
		expect,
	}) => {
		expect.assertions(1);

		const http = createFakeHttpClient().mockResponse({
			body: { data: [{ id: 11, name: "", description: "", universeId: 123 }] },
			status: 200,
		});
		http.mockResponse({
			body: validPlaceBody({ path: `universes/${UNIVERSE}/places/11` }),
			status: 200,
		});
		mockLiveIcon(http, undefined);
		http.mockApiError({ statusCode: 400 }).mockApiError({ statusCode: 400 });
		const { place } = drivers(http);

		const aborted = await abortedRequestsAsync(http, async (context) => {
			await place.list!(context);
			await place.read!(ID, context);
			await place.probeCreate!(context);
		});

		expect(aborted).toStrictEqual([true, true, true, true, true]);
	});

	it("should send the read signal on the universe read, its icon read, the owner read, and the key probe", async ({
		expect,
	}) => {
		expect.assertions(1);

		const http = createFakeHttpClient().mockResponse({
			body: validUniverseBody(),
			status: 200,
		});
		mockLiveIcon(http, undefined);
		http.mockApiError({ statusCode: 400 }).mockApiError({ statusCode: 400 });
		const { universe } = drivers(http);

		const aborted = await abortedRequestsAsync(http, async (context) => {
			await universe.read!(UNIVERSE, context);
			await universe.readOwner!(UNIVERSE, context);
			await universe.probeCreate!(context);
		});

		expect(aborted).toStrictEqual([true, true, true, true]);
	});

	it("should send a read without a context on no signal", async ({ expect }) => {
		expect.assertions(1);

		const http = failing(1);
		const { gamePass } = drivers(http);

		await gamePass.read!(ID);

		expect(http.requests[0]!.config.signal).toBeUndefined();
	});
});
