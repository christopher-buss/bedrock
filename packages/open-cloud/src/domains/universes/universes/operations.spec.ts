import { describe, it } from "vitest";

import { CREATE_OPERATION_LIMIT, CREATE_REQUIRED_SCOPES } from "./operations.ts";

describe("universes create operation", () => {
	it("should pace universe creates at 300 per minute under their own key", ({ expect }) => {
		expect.assertions(1);

		expect(CREATE_OPERATION_LIMIT).toStrictEqual({
			maxPerSecond: 300 / 60,
			operationKey: "universes.create",
		});
	});

	it("should require the universe:write scope", ({ expect }) => {
		expect.assertions(1);

		expect(CREATE_REQUIRED_SCOPES).toStrictEqual(["universe:write"]);
	});
});
