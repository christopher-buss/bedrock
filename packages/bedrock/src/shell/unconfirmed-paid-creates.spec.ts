import { fromPartial } from "@total-typescript/shoehorn";

import { describe, it } from "vitest";

import type { ResolvedConfig } from "../core/schema.ts";
import type { DriverRegistry } from "../ports/resource-driver.ts";
import { asResourceKey, asRobloxAssetId } from "../types/ids.ts";
import { adoptionsAsync } from "./unconfirmed-paid-creates.ts";

describe(adoptionsAsync, () => {
	it("should adopt no live badge for a held place, even one with the place's Key as its name", async ({
		expect,
	}) => {
		expect.assertions(1);

		const registry = fromPartial<Partial<DriverRegistry>>({
			badge: {
				list: async () => {
					return {
						data: new Map([[asRobloxAssetId("5"), { name: "lobby" }]]),
						success: true,
					};
				},
			},
		});

		await expect(
			adoptionsAsync(
				{
					config: fromPartial<ResolvedConfig>({ places: { lobby: {} } }),
					environment: "production",
					registry,
				},
				{
					declared: [],
					state: {
						unconfirmedPaidCreates: [
							{
								key: asResourceKey("lobby"),
								name: "lobby",
								kind: "place",
								sentAt: "2026-12-12T10:00:00.000Z",
							},
						],
					},
				},
			),
		).resolves.toStrictEqual([]);
	});
});
