import { describe, it } from "vitest";

import {
	CREATE_PLACE_OPERATION_LIMIT,
	CREATE_PLACE_REQUIRED_SCOPES,
	PUBLISH_OPERATION_LIMIT,
} from "./operations.ts";

describe("places publish operation limit", () => {
	it("should cap the publish/save endpoint at 0.5 requests per second (30/min)", ({ expect }) => {
		expect.assertions(1);

		expect(PUBLISH_OPERATION_LIMIT).toStrictEqual({
			burstCapacity: 30,
			maxPerSecond: 30 / 60,
			operationKey: "places.publishVersion",
		});
	});
});

describe("places create operation", () => {
	it("should pace place creates at 300 per minute under their own key", ({ expect }) => {
		expect.assertions(1);

		expect(CREATE_PLACE_OPERATION_LIMIT).toStrictEqual({
			maxPerSecond: 300 / 60,
			operationKey: "places.create",
		});
	});

	it("should require the universe.place:write scope", ({ expect }) => {
		expect.assertions(1);

		expect(CREATE_PLACE_REQUIRED_SCOPES).toStrictEqual(["universe.place:write"]);
	});
});
