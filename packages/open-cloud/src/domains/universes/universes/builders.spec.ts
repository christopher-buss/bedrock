import { assert, describe, it } from "vitest";

import { ValidationError } from "../../../errors/validation.ts";
import { buildCreateUniverseRequest } from "./builders.ts";

describe(buildCreateUniverseRequest, () => {
	it("should post the template place ID as a JSON integer with no group query", ({ expect }) => {
		expect.assertions(1);

		const result = buildCreateUniverseRequest({ templatePlaceId: "95206881" });

		expect(result).toStrictEqual({
			data: {
				body: { templatePlaceId: 95206881 },
				headers: { "content-type": "application/json" },
				method: "POST",
				url: "/universes/v1/universes/create",
			},
			success: true,
		});
	});

	it("should send the group ID as a query parameter when the caller sets it", ({ expect }) => {
		expect.assertions(1);

		const result = buildCreateUniverseRequest({ groupId: "456", templatePlaceId: "95206881" });

		assert(result.success);

		expect(result.data.url).toBe("/universes/v1/universes/create?groupId=456");
	});

	it("should send isPublish when the caller sets it", ({ expect }) => {
		expect.assertions(1);

		const result = buildCreateUniverseRequest({ isPublish: false, templatePlaceId: "7" });

		assert(result.success);

		expect(result.data.body).toStrictEqual({ isPublish: false, templatePlaceId: 7 });
	});

	it("should send an empty body when no template place ID is given", ({ expect }) => {
		expect.assertions(1);

		const result = buildCreateUniverseRequest({});

		assert(result.success);

		expect(result.data.body).toStrictEqual({});
	});

	it("should reject a template place ID that is not a positive integer", ({ expect }) => {
		expect.assertions(3);

		const result = buildCreateUniverseRequest({ templatePlaceId: "abc" });

		assert(!result.success);

		expect(result.err).toBeInstanceOf(ValidationError);
		expect(result.err.code).toBe("invalid_place_id");
		expect(result.err.message).toContain('templatePlaceId entry "abc"');
	});
});
