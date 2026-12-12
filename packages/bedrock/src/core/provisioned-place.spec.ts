import { describe, it } from "vitest";

import { gamePassCurrent, gamePassDesired } from "#tests/helpers/resources";
import { asResourceKey, asRobloxAssetId } from "../types/ids.ts";
import type { GamePassDesiredInput, PlaceDesiredInput } from "./flatten.ts";
import {
	isProvisionedBuildablePlace,
	withoutProvisionedFiles,
	withoutTrackedProvisions,
} from "./provisioned-place.ts";
import type { ResourceCurrentState, ResourceDesiredState } from "./resources.ts";

const LOBBY: PlaceDesiredInput = {
	key: asResourceKey("lobby"),
	description: undefined,
	displayName: undefined,
	filePath: "places/lobby.rbxl",
	kind: "place",
	serverSize: undefined,
};

const PASS: GamePassDesiredInput = {
	key: asResourceKey("lobby"),
	name: "VIP Pass",
	description: "Grants VIP perks.",
	kind: "gamePass",
	price: 500,
};

const LOBBY_DESIRED: ResourceDesiredState = { ...LOBBY, fileHash: undefined, filePath: undefined };

const TRACKED_LOBBY: ResourceCurrentState = {
	...LOBBY_DESIRED,
	outputs: { placeId: asRobloxAssetId("777"), versionNumber: undefined },
};

describe(isProvisionedBuildablePlace, () => {
	it("should return true for a place with a filePath that names no placeId", ({ expect }) => {
		expect.assertions(1);

		expect(isProvisionedBuildablePlace(LOBBY)).toBeTrue();
	});

	it("should return false for an adopted place", ({ expect }) => {
		expect.assertions(1);

		expect(
			isProvisionedBuildablePlace({ ...LOBBY, placeId: asRobloxAssetId("4711") }),
		).toBeFalse();
	});

	it("should return false for a config-only place", ({ expect }) => {
		expect.assertions(1);

		expect(isProvisionedBuildablePlace({ ...LOBBY, filePath: undefined })).toBeFalse();
	});

	it("should return false for a retired place", ({ expect }) => {
		expect.assertions(1);

		expect(
			isProvisionedBuildablePlace({ key: LOBBY.key, kind: "place", retired: true }),
		).toBeFalse();
	});

	it("should return false for a game pass", ({ expect }) => {
		expect.assertions(1);

		expect(isProvisionedBuildablePlace(PASS)).toBeFalse();
	});
});

describe(withoutProvisionedFiles, () => {
	it("should strip the file of a provisioned place and keep every other input", ({ expect }) => {
		expect.assertions(1);

		const adopted = { ...LOBBY, key: asResourceKey("arena"), placeId: asRobloxAssetId("4711") };

		expect(withoutProvisionedFiles([LOBBY, adopted, PASS])).toStrictEqual([
			{ ...LOBBY, filePath: undefined },
			adopted,
			PASS,
		]);
	});
});

describe(withoutTrackedProvisions, () => {
	it("should drop a provisioned place with a file that State tracks", ({ expect }) => {
		expect.assertions(1);

		expect(
			withoutTrackedProvisions([LOBBY_DESIRED], {
				prior: [TRACKED_LOBBY],
				resources: [LOBBY],
			}),
		).toBeEmpty();
	});

	it("should keep a provisioned place that State does not track yet", ({ expect }) => {
		expect.assertions(1);

		expect(
			withoutTrackedProvisions([LOBBY_DESIRED], { prior: [], resources: [LOBBY] }),
		).toStrictEqual([LOBBY_DESIRED]);
	});

	it("should drop a provisioned place with a file whose movedFrom Key State tracks", ({
		expect,
	}) => {
		expect.assertions(1);

		const hub = { ...LOBBY, key: asResourceKey("hub"), movedFrom: "lobby" };

		expect(
			withoutTrackedProvisions([{ ...LOBBY_DESIRED, key: hub.key, movedFrom: "lobby" }], {
				prior: [TRACKED_LOBBY],
				resources: [hub],
			}),
		).toBeEmpty();
	});

	it("should keep a provisioned place whose movedFrom Key State does not track", ({ expect }) => {
		expect.assertions(1);

		const hub = { ...LOBBY, key: asResourceKey("hub"), movedFrom: "arena" };
		const hubDesired = { ...LOBBY_DESIRED, key: hub.key, movedFrom: "arena" };

		expect(
			withoutTrackedProvisions([hubDesired], { prior: [TRACKED_LOBBY], resources: [hub] }),
		).toStrictEqual([hubDesired]);
	});

	it("should keep a tracked place that is not provisioned with a file", ({ expect }) => {
		expect.assertions(1);

		const configOnly = { ...LOBBY, filePath: undefined };

		expect(
			withoutTrackedProvisions([LOBBY_DESIRED], {
				prior: [TRACKED_LOBBY],
				resources: [configOnly],
			}),
		).toStrictEqual([LOBBY_DESIRED]);
	});

	it("should keep another Kind's resource under the key of a tracked provisioned place", ({
		expect,
	}) => {
		expect.assertions(1);

		const passDesired = gamePassDesired({ key: LOBBY.key });

		expect(
			withoutTrackedProvisions([passDesired, LOBBY_DESIRED], {
				prior: [gamePassCurrent({ key: LOBBY.key }), TRACKED_LOBBY],
				resources: [LOBBY],
			}),
		).toStrictEqual([passDesired]);
	});

	it("should not count another Kind in State as tracking the place", ({ expect }) => {
		expect.assertions(1);

		expect(
			withoutTrackedProvisions([LOBBY_DESIRED], {
				prior: [gamePassCurrent({ key: LOBBY.key })],
				resources: [LOBBY],
			}),
		).toStrictEqual([LOBBY_DESIRED]);
	});
});
