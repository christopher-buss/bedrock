import { OpenCloudError, PermissionError } from "@bedrock-rbx/ocale";

import { describe, it } from "vitest";

import { isPreflightFailure, preflightErrorMessage } from "./preflight-error-messages.ts";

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

	it.for([
		[{ id: "7", kind: "group" }, "group 7"],
		[{ id: "7777", kind: "user" }, "user 7777"],
	] as const)(
		"should name the declared group and the live owner %o of a mismatched universe",
		([liveOwner, owner], { expect }) => {
			expect.assertions(1);

			expect(
				preflightErrorMessage({
					declaredGroupId: "42",
					kind: "universeOwnerMismatch",
					liveOwner,
					universeId: "1234567890",
				}),
			).toBe(
				`universe 1234567890 is owned by ${owner}, but config declares groupId 42; refusing before any operation`,
			);
		},
	);

	it("should say the API key may not create places and name the scope to grant", ({ expect }) => {
		expect.assertions(1);

		const cause = new PermissionError("HTTP 403", {
			operationKey: "places.create",
			requiredScopes: ["universe.place:write"],
			statusCode: 403,
		});

		expect(
			preflightErrorMessage({ cause, kind: "createKeyRejected", resourceKind: "place" }),
		).toBe(
			"the API key cannot create places; refusing before any operation: HTTP 403 on places.create: missing required scope 'universe.place:write'. Grant it on the API key at https://create.roblox.com/credentials",
		);
	});

	it("should say the API key may not create universes and that its universe:write grant must cover all experiences", ({
		expect,
	}) => {
		expect.assertions(1);

		const cause = new PermissionError("HTTP 403", {
			operationKey: "universes.create",
			requiredScopes: ["universe:write"],
			statusCode: 403,
		});

		expect(
			preflightErrorMessage({ cause, kind: "createKeyRejected", resourceKind: "universe" }),
		).toBe(
			"the API key cannot create universes: its universe:write grant must cover all experiences, not chosen ones; refusing before any operation: HTTP 403 on universes.create: missing required scope 'universe:write'. Grant it on the API key at https://create.roblox.com/credentials",
		);
	});

	it.for([
		[
			new PermissionError("HTTP 403", {
				operationKey: "universes.create",
				requiredScopes: ["universe:write"],
				statusCode: 403,
			}),
			"HTTP 403 on universes.create: missing required scope 'universe:write'. Grant it on the API key at https://create.roblox.com/credentials",
		],
		[new OpenCloudError("create refused"), "create refused"],
	] as const)(
		"should say the universe create failed before any operation: %s",
		([cause, detail], { expect }) => {
			expect.assertions(1);

			expect(preflightErrorMessage({ cause, kind: "universeProvisionFailed" })).toBe(
				`universe create failed; refusing before any operation: ${detail}`,
			);
		},
	);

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

describe(isPreflightFailure, () => {
	it("should classify a rejected API key as a failure before any operation", ({ expect }) => {
		expect.assertions(1);

		const cause = new PermissionError("HTTP 403", {
			operationKey: "places.create",
			requiredScopes: ["universe.place:write"],
			statusCode: 403,
		});

		expect(
			isPreflightFailure({ cause, kind: "createKeyRejected", resourceKind: "place" }),
		).toBeTrue();
	});

	it("should classify a failed universe create as a failure before any operation", ({
		expect,
	}) => {
		expect.assertions(1);

		expect(
			isPreflightFailure({ cause: new OpenCloudError("x"), kind: "universeProvisionFailed" }),
		).toBeTrue();
	});

	it("should classify a universe owner mismatch as a failure before any operation", ({
		expect,
	}) => {
		expect.assertions(1);

		expect(
			isPreflightFailure({
				declaredGroupId: "42",
				kind: "universeOwnerMismatch",
				liveOwner: { id: "7", kind: "group" },
				universeId: "1234567890",
			}),
		).toBeTrue();
	});
});
