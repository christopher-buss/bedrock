import { OpenCloudError, PermissionError } from "@bedrock-rbx/ocale";

import { describe, it } from "vitest";

import { preflightErrorMessage } from "./preflight-error-messages.ts";

describe(preflightErrorMessage, () => {
	it("should name the missing scope and where to grant it when a live read is refused", ({
		expect,
	}) => {
		expect.assertions(1);

		const cause = new PermissionError("HTTP 403", {
			operationKey: "game-passes.list",
			requiredScopes: ["game-pass:read"],
			statusCode: 403,
		});

		expect(
			preflightErrorMessage({ cause, kind: "liveCheckFailed", resourceKind: "gamePass" }),
		).toBe(
			"live check failed for gamePass: HTTP 403 on game-passes.list: missing required scope 'game-pass:read'. Grant it on the API key at https://create.roblox.com/credentials",
		);
	});

	it("should keep the cause message of a live read that failed for another reason", ({
		expect,
	}) => {
		expect.assertions(1);

		const cause = new OpenCloudError("read refused");

		expect(
			preflightErrorMessage({ cause, kind: "liveCheckFailed", resourceKind: "badge" }),
		).toBe("live check failed for badge: read refused");
	});
});
