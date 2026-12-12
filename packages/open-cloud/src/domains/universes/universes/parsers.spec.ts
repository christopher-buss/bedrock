import { assert, describe, it } from "vitest";

import { UnexpectedResponseError } from "../../../errors/unexpected-response.ts";
import { parseCreateUniverseResponse } from "./parsers.ts";

describe(parseCreateUniverseResponse, () => {
	it("should return the new universe and root place IDs as strings", ({ expect }) => {
		expect.assertions(1);

		const result = parseCreateUniverseResponse({
			body: { rootPlaceId: 90219523807005, universeId: 10785157049 },
			headers: { "content-type": "application/json" },
			status: 200,
		});

		expect(result).toStrictEqual({
			data: { rootPlaceId: "90219523807005", universeId: "10785157049" },
			success: true,
		});
	});

	it("should accept a stringified JSON body served under text/plain", ({ expect }) => {
		expect.assertions(1);

		const result = parseCreateUniverseResponse({
			body: '{"universeId":1,"rootPlaceId":2}',
			headers: { "content-type": "text/plain" },
			status: 200,
		});

		expect(result).toStrictEqual({
			data: { rootPlaceId: "2", universeId: "1" },
			success: true,
		});
	});

	it.for([
		["a missing universeId", { rootPlaceId: 2 }],
		["a missing rootPlaceId", { universeId: 1 }],
		["a string universeId", { rootPlaceId: 2, universeId: "1" }],
		["a fractional rootPlaceId", { rootPlaceId: 1.5, universeId: 1 }],
		["a non-object body", 7],
	] as const)("should return an UnexpectedResponseError for %s", ([, body], { expect }) => {
		expect.assertions(3);

		const result = parseCreateUniverseResponse({ body, headers: {}, status: 200 });

		assert(!result.success);

		expect(result.err).toBeInstanceOf(UnexpectedResponseError);
		expect(result.err.message).toBe("Malformed create universe response");
		expect(result.err.statusCode).toBe(200);
	});

	it("should name the create universe route when the string body is not valid JSON", ({
		expect,
	}) => {
		expect.assertions(2);

		const result = parseCreateUniverseResponse({ body: "nope", headers: {}, status: 200 });

		assert(!result.success);

		expect(result.err.message).toBe("Malformed create universe response");
		expect(result.err.details).toBe("nope");
	});
});
