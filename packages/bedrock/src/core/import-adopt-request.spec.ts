import { describe, it } from "vitest";

import { asRobloxAssetId } from "../types/ids.ts";
import {
	adoptLabel,
	readSelections,
	redactedAdopts,
	splitAdopts,
	wantsUniverse,
} from "./import-adopt-request.ts";
import type { AdoptItem, ImportPlanInput } from "./import-plan-types.ts";

const UNIVERSE = asRobloxAssetId("1");
const ARENA = asRobloxAssetId("12");
const SHOP = asRobloxAssetId("13");

const INPUT: ImportPlanInput = {
	config: { environments: { dev: { places: { arena: { placeId: ARENA } } } } },
	environment: "dev",
	live: {},
};

function adoptItem(
	kind: AdoptItem["kind"],
	{ redacted, robloxId }: { readonly redacted?: true; readonly robloxId: string },
): AdoptItem {
	return {
		key: kind === "universe" ? "universe" : "arena",
		name: "",
		fields: [],
		icon: undefined,
		kind,
		...(redacted === undefined ? {} : { redacted }),
		robloxId: asRobloxAssetId(robloxId),
	};
}

describe(wantsUniverse, () => {
	it.for([
		["a picker runs", { picker: true }, true],
		["every resource is adopted", { adopt: "all", picker: false }, true],
		[
			"the universe is named",
			{ adopt: [{ kind: "universe", robloxId: UNIVERSE }], picker: false },
			true,
		],
		[
			"only a place is named",
			{ adopt: [{ kind: "place", robloxId: ARENA }], picker: false },
			false,
		],
		["nothing is adopted", { picker: false }, false],
	] as const)("should read the universe when %s: %s", ([, request, expected], { expect }) => {
		expect.assertions(1);

		expect(wantsUniverse(request)).toBe(expected);
	});
});

describe(readSelections, () => {
	it("should read the named items and the places an adopt names, not the universe", ({
		expect,
	}) => {
		expect.assertions(2);

		expect(
			readSelections({
				adopt: [
					{ kind: "universe", robloxId: UNIVERSE },
					{ kind: "place", robloxId: ARENA },
				],
				selections: [{ kind: "gamePass", robloxId: SHOP }],
			}),
		).toStrictEqual([
			{ kind: "gamePass", robloxId: SHOP },
			{ kind: "place", robloxId: ARENA },
		]);
		expect(readSelections({ adopt: "all" })).toBeEmpty();
	});
});

describe(splitAdopts, () => {
	it("should adopt a named place the Environment declares and import the others", ({
		expect,
	}) => {
		expect.assertions(1);

		expect(
			splitAdopts(
				{
					selections: [
						{ kind: "place", robloxId: ARENA },
						{ kind: "place", robloxId: SHOP },
						{ kind: "gamePass", robloxId: ARENA },
					],
				},
				{ adoptable: [], input: INPUT },
			),
		).toStrictEqual({
			adopt: [{ kind: "place", robloxId: ARENA }],
			selections: [
				{ kind: "place", robloxId: SHOP },
				{ kind: "gamePass", robloxId: ARENA },
			],
		});
	});

	it("should adopt every adoptable resource of the Kinds read for all", ({ expect }) => {
		expect.assertions(2);

		const adoptable = [
			adoptItem("universe", { robloxId: "1" }),
			adoptItem("place", { robloxId: "12" }),
		];

		expect(
			splitAdopts({ adopt: "all", kinds: ["place"] }, { adoptable, input: INPUT }).adopt,
		).toStrictEqual([{ kind: "place", robloxId: ARENA }]);
		expect(splitAdopts({ adopt: "all" }, { adoptable, input: INPUT }).adopt).toStrictEqual([
			{ kind: "universe", robloxId: UNIVERSE },
			{ kind: "place", robloxId: ARENA },
		]);
	});
});

describe(redactedAdopts, () => {
	it("should name each redacted adopted resource", ({ expect }) => {
		expect.assertions(1);

		expect(
			redactedAdopts([
				adoptItem("universe", { redacted: true, robloxId: "1" }),
				adoptItem("place", { redacted: true, robloxId: "12" }),
				adoptItem("place", { robloxId: "13" }),
			]),
		).toStrictEqual(["universe", "place:arena"]);
	});
});

describe(adoptLabel, () => {
	it("should label the universe by its Kind and a place by its Key", ({ expect }) => {
		expect.assertions(1);

		expect([
			adoptLabel({ key: "universe", kind: "universe" }),
			adoptLabel({ key: "arena", kind: "place" }),
		]).toStrictEqual(["universe", "place:arena"]);
	});
});
