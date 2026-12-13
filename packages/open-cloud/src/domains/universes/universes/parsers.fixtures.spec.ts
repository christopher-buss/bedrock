import { assert, describe, it } from "vitest";

import { loadFixture } from "#tests/conformance/_helpers";
import { parseCreateUniverseResponse } from "./parsers.ts";

// Captured 2026-12-11 from POST /universes/v1/universes/create at
// apis.roblox.com with Roblox's Baseplate (95206881) as the template and no
// groupId. The universe ID is scrubbed to 123 and the root place ID to 4711;
// field names, field order, integer types and JSON shape are verbatim. The
// probe did not record the Content-Type, so both the JSON and the text/plain
// string forms are parsed.
describe(parseCreateUniverseResponse, () => {
	it.for([
		{ contentType: "application/json; charset=utf-8", encode: (body: JSONValue) => body },
		{ contentType: "text/plain", encode: (body: JSONValue) => JSON.stringify(body) },
	])(
		"should parse the captured create 200 as $contentType into string IDs",
		({ contentType, encode }, { expect }) => {
			expect.assertions(2);

			const captured = loadFixture("universes", "create-response.json");

			expect(captured).toStrictEqual({ rootPlaceId: 4711, universeId: 123 });

			const result = parseCreateUniverseResponse({
				body: encode(captured),
				headers: { "content-type": contentType },
				status: 200,
			});

			assert(result.success);

			expect(result.data).toStrictEqual({ rootPlaceId: "4711", universeId: "123" });
		},
	);
});
