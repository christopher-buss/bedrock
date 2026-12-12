import { describe, it } from "vitest";

import { collectStartPlaceIssues } from "./validate-start-place.ts";

const LOBBY = { lobby: { displayName: "Lobby" } };

describe(collectStartPlaceIssues, () => {
	it("should accept a provisioned universe whose startPlace names a root place entry", ({
		expect,
	}) => {
		expect.assertions(1);

		const issues = collectStartPlaceIssues({
			environments: { production: {} },
			places: LOBBY,
			universe: { startPlace: "lobby" },
		});

		expect(issues).toStrictEqual([]);
	});

	it("should accept a startPlace that names a place entry only the environment declares", ({
		expect,
	}) => {
		expect.assertions(1);

		const issues = collectStartPlaceIssues({
			environments: { production: { places: LOBBY, universe: { startPlace: "lobby" } } },
		});

		expect(issues).toStrictEqual([]);
	});

	it("should ignore an environment that deploys no universe", ({ expect }) => {
		expect.assertions(1);

		const issues = collectStartPlaceIssues({ environments: { production: {} } });

		expect(issues).toStrictEqual([]);
	});

	it("should not require startPlace on an adopted universe", ({ expect }) => {
		expect.assertions(1);

		const issues = collectStartPlaceIssues({
			environments: { production: { universe: { universeId: "1" } } },
			universe: { displayName: "Game" },
		});

		expect(issues).toStrictEqual([]);
	});

	it("should leave an Environment that inherits a root universe with no ID to selection when another Environment names an ID", ({
		expect,
	}) => {
		expect.assertions(1);

		const issues = collectStartPlaceIssues({
			environments: { production: { universe: { universeId: "1" } }, staging: {} },
			universe: { displayName: "Game" },
		});

		expect(issues).toStrictEqual([]);
	});

	it("should require startPlace on the environment overlay that provisions a universe", ({
		expect,
	}) => {
		expect.assertions(1);

		const issues = collectStartPlaceIssues({
			environments: { production: { universe: { displayName: "Game" } } },
		});

		expect(issues).toStrictEqual([
			{
				message:
					'Environment "production" provisions a new universe, so universe.startPlace must name the place entry that becomes its root place.',
				path: ["environments", "production", "universe", "startPlace"],
			},
		]);
	});

	it("should report a root-level missing startPlace once for every environment it affects", ({
		expect,
	}) => {
		expect.assertions(1);

		const issues = collectStartPlaceIssues({
			environments: { production: {}, staging: {} },
			universe: { displayName: "Game" },
		});

		expect(issues.map(({ path }) => path)).toStrictEqual([
			["universe", "startPlace"],
			["universe", "startPlace"],
		]);
	});

	it("should reject a startPlace that names no place entry in the environment", ({ expect }) => {
		expect.assertions(1);

		const issues = collectStartPlaceIssues({
			environments: { production: {} },
			places: LOBBY,
			universe: { startPlace: "arena" },
		});

		expect(issues).toStrictEqual([
			{
				message:
					'universe.startPlace "arena" names no place entry in environment "production".',
				path: ["universe", "startPlace"],
			},
		]);
	});

	it.for([
		["retired at the root", { lobby: { retired: true } }, {}],
		["retired in the environment", LOBBY, { lobby: { retired: true } }],
	] as const)(
		"should reject a startPlace naming a place entry %s",
		([, rootPlaces, environmentPlaces], { expect }) => {
			expect.assertions(1);

			const issues = collectStartPlaceIssues({
				environments: {
					production: { places: environmentPlaces, universe: { startPlace: "lobby" } },
				},
				places: rootPlaces,
			});

			expect(issues).toStrictEqual([
				{
					message:
						'universe.startPlace "lobby" names no place entry in environment "production".',
					path: ["environments", "production", "universe", "startPlace"],
				},
			]);
		},
	);

	it("should check a startPlace on an adopted universe as well", ({ expect }) => {
		expect.assertions(1);

		const issues = collectStartPlaceIssues({
			environments: { production: {} },
			universe: { startPlace: "arena", universeId: "1" },
		});

		expect(issues.map(({ path }) => path)).toStrictEqual([["universe", "startPlace"]]);
	});

	it("should reject a placeId on the start place of a provisioned universe", ({ expect }) => {
		expect.assertions(1);

		const issues = collectStartPlaceIssues({
			environments: { production: { places: { lobby: { placeId: "9" } } } },
			places: LOBBY,
			universe: { startPlace: "lobby" },
		});

		expect(issues).toStrictEqual([
			{
				message:
					"places.lobby is the start place of a universe bedrock provisions, so it takes the new universe's root place and cannot declare placeId.",
				path: ["environments", "production", "places", "lobby", "placeId"],
			},
		]);
	});

	it("should accept a placeId on the start place of an adopted universe", ({ expect }) => {
		expect.assertions(1);

		const issues = collectStartPlaceIssues({
			environments: {
				production: { places: { lobby: { placeId: "9" } }, universe: { universeId: "1" } },
			},
			places: LOBBY,
			universe: { startPlace: "lobby" },
		});

		expect(issues).toStrictEqual([]);
	});
});
