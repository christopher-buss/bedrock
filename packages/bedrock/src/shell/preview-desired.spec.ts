import { OpenCloudError } from "@bedrock-rbx/ocale";

import { describe, it } from "vitest";

import { buildPreviewDesiredAsync } from "./preview-desired.ts";

describe(buildPreviewDesiredAsync, () => {
	it("should return the universe read failure without building the Desired state", async ({
		expect,
	}) => {
		expect.assertions(1);

		const cause = new OpenCloudError("read refused");
		const result = await buildPreviewDesiredAsync({
			config: {
				environments: { production: {} },
				places: { start: { displayName: "Lobby", placeId: "2" } },
				universe: { displayName: "My Experience", universeId: "1" },
			},
			environment: "production",
			readFile: async () => {
				throw new Error("readFile should not run");
			},
			universe: {
				async create() {
					throw new Error("Unexpected create");
				},
				read: async () => ({ err: cause, success: false }),
				async retire() {
					throw new Error("Unexpected retire");
				},
			},
		});

		expect(result).toStrictEqual({
			err: { cause, kind: "liveCheckFailed", resourceKind: "universe" },
			success: false,
		});
	});
});
