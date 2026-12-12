import { assert, describe, it } from "vitest";

import { ValidationError } from "../../../errors/validation.ts";
import { buildCreatePlaceRequest, buildPublishRequest } from "./builders.ts";
import { RBXL_SIGNATURE, RBXLX_SIGNATURE } from "./signatures.ts";
import type { PublishParameters } from "./types.ts";

function makeParameters(overrides: Partial<PublishParameters> = {}): PublishParameters {
	return {
		body: new Uint8Array(RBXL_SIGNATURE),
		format: "rbxl",
		placeId: "456",
		universeId: "123",
		...overrides,
	};
}

describe(buildPublishRequest, () => {
	describe("validation", () => {
		it("should return ValidationError empty_body for a zero-byte body", ({ expect }) => {
			expect.assertions(3);

			const result = buildPublishRequest(
				makeParameters({ body: new Uint8Array(0) }),
				"Published",
			);

			assert(!result.success);

			expect(result.err).toBeInstanceOf(ValidationError);
			expect(result.err.code).toBe("empty_body");
			expect(result.err.message).toBe("Place body is empty");
		});

		it("should return ValidationError format_mismatch for rbxl declared with rbxlx bytes", ({
			expect,
		}) => {
			expect.assertions(3);

			const result = buildPublishRequest(
				makeParameters({ body: new Uint8Array(RBXLX_SIGNATURE), format: "rbxl" }),
				"Published",
			);

			assert(!result.success);

			expect(result.err).toBeInstanceOf(ValidationError);
			expect(result.err.code).toBe("format_mismatch");
			expect(result.err.message).toBe('Place body does not match the declared "rbxl" format');
		});

		it("should return ValidationError format_mismatch for rbxlx declared with rbxl bytes", ({
			expect,
		}) => {
			expect.assertions(1);

			const result = buildPublishRequest(
				makeParameters({ body: new Uint8Array(RBXL_SIGNATURE), format: "rbxlx" }),
				"Saved",
			);

			assert(!result.success);

			expect(result.err.code).toBe("format_mismatch");
		});

		it("should return ValidationError format_mismatch for unrecognized prefix bytes", ({
			expect,
		}) => {
			expect.assertions(1);

			const result = buildPublishRequest(
				makeParameters({
					body: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
					format: "rbxl",
				}),
				"Published",
			);

			assert(!result.success);

			expect(result.err.code).toBe("format_mismatch");
		});

		it("should reject empty bodies before checking the format signature", ({ expect }) => {
			expect.assertions(1);

			const result = buildPublishRequest(
				makeParameters({ body: new Uint8Array(0), format: "rbxlx" }),
				"Published",
			);

			assert(!result.success);

			expect(result.err.code).toBe("empty_body");
		});
	});

	describe("request shape", () => {
		it("should produce a POST request", ({ expect }) => {
			expect.assertions(1);

			const result = buildPublishRequest(makeParameters(), "Published");

			assert(result.success);

			expect(result.data.method).toBe("POST");
		});

		it("should pass the original Uint8Array body through unmodified", ({ expect }) => {
			expect.assertions(1);

			const body = new Uint8Array(RBXL_SIGNATURE);
			const result = buildPublishRequest(makeParameters({ body }), "Published");

			assert(result.success);

			expect(result.data.body).toBe(body);
		});

		it("should target /universes/{universeId}/places/{placeId}/versions with the Published query for publish", ({
			expect,
		}) => {
			expect.assertions(1);

			const result = buildPublishRequest(
				makeParameters({ placeId: "999", universeId: "111" }),
				"Published",
			);

			assert(result.success);

			expect(result.data.url).toBe(
				"/universes/v1/111/places/999/versions?versionType=Published",
			);
		});

		it("should switch the query string to Saved for save", ({ expect }) => {
			expect.assertions(1);

			const result = buildPublishRequest(makeParameters(), "Saved");

			assert(result.success);

			expect(result.data.url).toEndWith("?versionType=Saved");
		});

		it("should set Content-Type application/octet-stream for the rbxl format", ({ expect }) => {
			expect.assertions(1);

			const result = buildPublishRequest(
				makeParameters({ body: new Uint8Array(RBXL_SIGNATURE), format: "rbxl" }),
				"Published",
			);

			assert(result.success);

			expect(result.data.headers).toStrictEqual({
				"content-type": "application/octet-stream",
			});
		});

		it("should set Content-Type application/xml for the rbxlx format", ({ expect }) => {
			expect.assertions(1);

			const result = buildPublishRequest(
				makeParameters({ body: new Uint8Array(RBXLX_SIGNATURE), format: "rbxlx" }),
				"Published",
			);

			assert(result.success);

			expect(result.data.headers).toStrictEqual({
				"content-type": "application/xml",
			});
		});
	});
});

describe(buildCreatePlaceRequest, () => {
	it("should post the template place ID as a JSON integer to the universe's places", ({
		expect,
	}) => {
		expect.assertions(1);

		const result = buildCreatePlaceRequest({ templatePlaceId: "95206881", universeId: "123" });

		expect(result).toStrictEqual({
			data: {
				body: { templatePlaceId: 95206881 },
				headers: { "content-type": "application/json" },
				method: "POST",
				url: "/universes/v1/user/universes/123/places",
			},
			success: true,
		});
	});

	it("should send anyLatestVersion when the caller sets it", ({ expect }) => {
		expect.assertions(1);

		const result = buildCreatePlaceRequest({
			anyLatestVersion: false,
			templatePlaceId: "456",
			universeId: "123",
		});

		assert(result.success);

		expect(result.data.body).toStrictEqual({ anyLatestVersion: false, templatePlaceId: 456 });
	});

	it("should send an empty body when no template place ID is given", ({ expect }) => {
		expect.assertions(1);

		const result = buildCreatePlaceRequest({ universeId: "123" });

		assert(result.success);

		expect(result.data.body).toStrictEqual({});
	});

	it("should reject a template place ID that is not a positive integer", ({ expect }) => {
		expect.assertions(3);

		const result = buildCreatePlaceRequest({ templatePlaceId: "abc", universeId: "123" });

		assert(!result.success);

		expect(result.err).toBeInstanceOf(ValidationError);
		expect(result.err.code).toBe("invalid_place_id");
		expect(result.err.message).toContain('templatePlaceId entry "abc"');
	});
});
