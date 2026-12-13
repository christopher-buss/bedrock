import {
	asRobloxAssetId,
	type CreateKeyCheckInconclusiveEvent,
	createPlaceDriver,
	createUniverseDriver,
	deploy,
	type DriverRegistry,
	type ProgressEvent,
} from "@bedrock-rbx/core";
import { PlacesClient } from "@bedrock-rbx/ocale/places";
import {
	createFakeHttpClient,
	type FakeHttpClient,
	validPlaceBody,
	validUniverseBody,
} from "@bedrock-rbx/ocale/testing";
import { UniversesClient } from "@bedrock-rbx/ocale/universes";

import { assert, describe, it } from "vitest";

import type { Config } from "#src/core/schema";
import { requestLines } from "#tests/helpers/asset-icon";
import { fakeStateStore } from "#tests/helpers/state-store";

const NEW_UNIVERSE_ID = "900";
const ROOT_PLACE_ID = "901";
const CREATE_URL = "POST /universes/v1/universes/create";

const trap = {
	create() {
		throw new Error("Unexpected create");
	},
	retire() {
		throw new Error("Unexpected retire");
	},
};

const CONFIG: Config = {
	environments: { production: {} },
	places: { start: { displayName: "Start" } },
	universe: { startPlace: "start" },
};

function registryFor(universes: FakeHttpClient, places: FakeHttpClient): DriverRegistry {
	const options = {
		credential: { apiKey: "fake", kind: "apiKey" as const },
		sleep: async () => {},
	};
	const placesClient = new PlacesClient({ ...options, httpClient: places });
	return {
		badge: trap,
		developerProduct: trap,
		gamePass: trap,
		place: createPlaceDriver({
			client: placesClient,
			readFile: async () => new Uint8Array(),
			universeId: asRobloxAssetId(NEW_UNIVERSE_ID),
		}),
		universe: createUniverseDriver({
			places: placesClient,
			universes: new UniversesClient({ ...options, httpClient: universes }),
		}),
	};
}

function created(): { body: unknown; status: number } {
	return {
		body: { rootPlaceId: Number(ROOT_PLACE_ID), universeId: Number(NEW_UNIVERSE_ID) },
		status: 200,
	};
}

function universeBody(): unknown {
	return validUniverseBody({
		path: `universes/${NEW_UNIVERSE_ID}`,
		rootPlace: `universes/${NEW_UNIVERSE_ID}/places/${ROOT_PLACE_ID}`,
	});
}

async function deployWith(universes: FakeHttpClient, places = createFakeHttpClient()) {
	const events: Array<ProgressEvent> = [];
	const store = fakeStateStore();
	const result = await deploy({
		config: CONFIG,
		environment: "production",
		live: false,
		progress: {
			emit(event) {
				events.push(event);
			},
		},
		readFile: async () => new Uint8Array(),
		registry: registryFor(universes, places),
		statePort: store.port,
	});
	return { events, result, store };
}

function inconclusiveChecks(
	events: ReadonlyArray<ProgressEvent>,
): ReadonlyArray<CreateKeyCheckInconclusiveEvent> {
	return events.filter((event): event is CreateKeyCheckInconclusiveEvent => {
		return event.kind === "createKeyCheckInconclusive";
	});
}

describe("checking the API key before the universe create", () => {
	it("should send one create with no template before the universe create, and go on when Roblox rejects it as invalid", async ({
		expect,
	}) => {
		expect.assertions(3);

		const universes = createFakeHttpClient()
			.mockApiError({ message: "Invalid template", statusCode: 400 })
			.mockResponse(created());
		const places = createFakeHttpClient().mockResponse({ body: validPlaceBody(), status: 200 });

		const { events, result } = await deployWith(universes, places);
		assert(result.success, JSON.stringify(result));

		expect(requestLines(universes)).toStrictEqual([CREATE_URL, CREATE_URL]);
		expect(universes.requests[0]!.request.body).toStrictEqual({});
		expect(inconclusiveChecks(events)).toBeEmpty();
	});

	it("should stop before the universe create when Roblox refuses the key", async ({ expect }) => {
		expect.assertions(3);

		const universes = createFakeHttpClient().mockApiError({ statusCode: 403 });

		const { result, store } = await deployWith(universes);
		assert(!result.success);

		expect(result.err).toMatchObject({ kind: "createKeyRejected", resourceKind: "universe" });
		expect(requestLines(universes)).toStrictEqual([CREATE_URL]);
		expect(store.writes).toBeEmpty();
	});

	it("should warn and create the universe when the check gets another reply", async ({
		expect,
	}) => {
		expect.assertions(2);

		const universes = createFakeHttpClient()
			.mockApiError({ statusCode: 500 })
			.mockResponse(created())
			.mockResponse({ body: universeBody(), status: 200 });
		const places = createFakeHttpClient().mockResponse({ body: validPlaceBody(), status: 200 });

		const { events, result } = await deployWith(universes, places);
		assert(result.success, JSON.stringify(result));

		expect(inconclusiveChecks(events)).toStrictEqual([
			expect.objectContaining({ environment: "production", resourceKind: "universe" }),
		]);
		expect(requestLines(universes).slice(0, 2)).toStrictEqual([CREATE_URL, CREATE_URL]);
	});
});
