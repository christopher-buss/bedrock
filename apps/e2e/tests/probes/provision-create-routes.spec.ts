import { ApiError, PermissionError } from "@bedrock-rbx/ocale";
import { PlacesClient } from "@bedrock-rbx/ocale/places";
import { UniversesClient } from "@bedrock-rbx/ocale/universes";

import process from "node:process";
import { assert, describe, it } from "vitest";

// Probes of the EXPERIMENTAL place and universe create routes that bedrock's
// Provisioning relies on. A created place or universe cannot be deleted, so
// these probes live outside the smoke suite, which runs on every PR. Run them
// by hand with `BEDROCK_RUN_PROBES=1 pnpm --filter @bedrock-rbx/e2e
// test:probes`. Every probe expects Roblox to refuse the request, except the
// group-owned key probe, which creates one universe per run.
//
// Known results:
//
//  - 2026-12-11, user-owned key with both scopes: `{}` gets HTTP 400 on both
//    routes and creates nothing.
//  - 2026-12-12, same key: the universe route rejects a place the key owner
//    owns with HTTP 400 "Invalid template place.", whether it is a root
//    place or not. Roblox's Baseplate (95206881) is accepted. The place route
//    accepts the same owned places.
//  - 2026-12-12, user-owned key with access to the test universe but without
//    the create scopes: `{}` gets HTTP 403 on both routes.
//  - Not yet run: a group-owned key.
const RUN_PROBES = process.env["BEDROCK_RUN_PROBES"] === "1";
const API_KEY = process.env["BEDROCK_API_KEY"];
const UNIVERSE_ID = process.env["ROBLOX_TEST_UNIVERSE_ID"];
// A key with access to the test universe but without `universe.place:write`
// and `universe:write`.
const UNSCOPED_API_KEY = process.env["BEDROCK_TEST_UNSCOPED_API_KEY"];
// A key that a group owns, with `universe:write` on all experiences.
const GROUP_API_KEY = process.env["BEDROCK_TEST_GROUP_API_KEY"];

const BASEPLATE_PLACE_ID = "95206881";

const HAS_KEY = RUN_PROBES && API_KEY !== undefined && UNIVERSE_ID !== undefined;
const HAS_UNSCOPED_KEY = RUN_PROBES && UNSCOPED_API_KEY !== undefined && UNIVERSE_ID !== undefined;
const HAS_GROUP_KEY = RUN_PROBES && GROUP_API_KEY !== undefined;

function clients(apiKey: string): { places: PlacesClient; universes: UniversesClient } {
	const credential = { apiKey, kind: "apiKey" } as const;
	return {
		places: new PlacesClient({ credential }),
		universes: new UniversesClient({ credential }),
	};
}

async function readRootPlaceIdAsync(
	universes: UniversesClient,
	universeId: string,
): Promise<string> {
	const universe = await universes.get({ universeId });
	assert(universe.success, "expected the test universe to be readable");
	assert(
		universe.data.rootPlaceId !== undefined,
		"expected the test universe to have a root place",
	);
	return universe.data.rootPlaceId;
}

describe("key check on the create routes", () => {
	it.skipIf(!HAS_KEY)(
		"should reject {} with HTTP 400 for a key with the scopes",
		async ({ expect }) => {
			expect.assertions(4);

			assert(API_KEY !== undefined && UNIVERSE_ID !== undefined);

			const { places, universes } = clients(API_KEY);
			const placeReply = await places.create({ universeId: UNIVERSE_ID });
			const universeReply = await universes.create({});

			assert(
				!placeReply.success && !universeReply.success,
				"expected Roblox to create nothing",
			);

			expect(placeReply.err).toBeInstanceOf(ApiError);
			expect(placeReply.err).toHaveProperty("statusCode", 400);
			expect(universeReply.err).toBeInstanceOf(ApiError);
			expect(universeReply.err).toHaveProperty("statusCode", 400);
		},
	);

	// Bedrock fails the run only on a 403 PermissionError, so this pins the
	// reply that check depends on.
	it.skipIf(!HAS_UNSCOPED_KEY)(
		"should reject {} with HTTP 403 for a key without universe.place:write",
		async ({ expect }) => {
			expect.assertions(2);

			assert(UNSCOPED_API_KEY !== undefined && UNIVERSE_ID !== undefined);

			const reply = await clients(UNSCOPED_API_KEY).places.create({
				universeId: UNIVERSE_ID,
			});

			assert(!reply.success, "expected Roblox to create nothing");

			expect(reply.err).toBeInstanceOf(PermissionError);
			expect(reply.err).toHaveProperty("statusCode", 403);
		},
	);

	it.skipIf(!HAS_UNSCOPED_KEY)(
		"should reject {} with HTTP 403 for a key without universe:write",
		async ({ expect }) => {
			expect.assertions(2);

			assert(UNSCOPED_API_KEY !== undefined);

			const reply = await clients(UNSCOPED_API_KEY).universes.create({});

			assert(!reply.success, "expected Roblox to create nothing");

			expect(reply.err).toBeInstanceOf(PermissionError);
			expect(reply.err).toHaveProperty("statusCode", 403);
		},
	);
});

describe("universe create template", () => {
	it.skipIf(!HAS_KEY)(
		"should reject the root place of the key owner's universe as template",
		async ({ expect }) => {
			expect.assertions(3);

			assert(API_KEY !== undefined && UNIVERSE_ID !== undefined);

			const { universes } = clients(API_KEY);
			const rootPlaceId = await readRootPlaceIdAsync(universes, UNIVERSE_ID);
			const reply = await universes.create({ templatePlaceId: rootPlaceId });

			assert(!reply.success, "expected Roblox to create nothing");

			expect(reply.err).toBeInstanceOf(ApiError);
			expect(reply.err).toHaveProperty("statusCode", 400);
			expect(reply.err.message).toContain("Invalid template place.");
		},
	);

	// Settles why the root place is rejected: a place the key owner owns that
	// is not a root place gets the same reply, so ownership, not root status,
	// is what the route refuses.
	it.skipIf(!HAS_KEY)(
		"should reject a non-root place the key owner owns as template",
		async ({ expect }) => {
			expect.assertions(3);

			assert(API_KEY !== undefined && UNIVERSE_ID !== undefined);

			const { places, universes } = clients(API_KEY);
			const rootPlaceId = await readRootPlaceIdAsync(universes, UNIVERSE_ID);
			const page = await places.list({ pageSize: 100, universeId: UNIVERSE_ID });

			assert(page.success, "expected the test universe places to be listable");

			const owned = page.data.items.find(({ id }) => id !== rootPlaceId);

			assert(owned !== undefined, "expected the test universe to hold a non-root place");

			const reply = await universes.create({ templatePlaceId: owned.id });

			assert(!reply.success, "expected Roblox to create nothing");

			expect(reply.err).toBeInstanceOf(ApiError);
			expect(reply.err).toHaveProperty("statusCode", 400);
			expect(reply.err.message).toContain("Invalid template place.");
		},
	);
});

describe("universe owner", () => {
	// Creates one universe per run. Records which owner Roblox gives a
	// universe that a group-owned key creates with no groupId.
	it.skipIf(!HAS_GROUP_KEY)(
		"should record the owner of a universe a group-owned key creates with no groupId",
		async ({ annotate, expect }) => {
			expect.assertions(1);

			assert(GROUP_API_KEY !== undefined);

			const { universes } = clients(GROUP_API_KEY);
			const created = await universes.create({ templatePlaceId: BASEPLATE_PLACE_ID });

			assert(created.success, "expected the group-owned key to create a universe");

			const universe = await universes.get({ universeId: created.data.universeId });

			assert(universe.success, "expected the new universe to be readable");

			const { id, kind } = universe.data.owner;
			await annotate(`universe ${created.data.universeId} owner: ${kind} ${id}`);

			expect(["group", "user"]).toContain(kind);
		},
	);
});
