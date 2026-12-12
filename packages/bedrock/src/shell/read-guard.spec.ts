import { OpenCloudError, RequestAbortedError } from "@bedrock-rbx/ocale";

import { describe, it } from "vitest";

import type { ResourceKind } from "../core/resources.ts";
import type { ResourceDriver, ResourceReadContext } from "../ports/resource-driver.ts";
import { asRobloxAssetId } from "../types/ids.ts";
import { guardReads, guardRegistry } from "./read-guard.ts";
import { watchRunInterrupt } from "./run-interrupt.ts";

const ID = asRobloxAssetId("11");
const LIVE = { kind: "badge", outputs: { badgeId: ID } } as const;

function base<K extends ResourceKind>(): ResourceDriver<K> {
	return {
		async create() {
			throw new Error("Unexpected create");
		},
		async retire() {
			throw new Error("Unexpected retire");
		},
	};
}

function describeContext(name: string, context: ResourceReadContext | undefined): string {
	return `${name}:${String(context?.signal?.aborted)}`;
}

function listing<K extends ResourceKind>(seen: Array<string>): ResourceDriver<K> {
	return {
		...base<K>(),
		async list(context) {
			seen.push(describeContext("list", context));
			return { data: new Map(), success: true };
		},
	};
}

function recordingDriver(seen: Array<string>): ResourceDriver<"badge"> {
	return {
		...listing<"badge">(seen),
		async probeCreate(context) {
			seen.push(describeContext("probeCreate", context));
			return { data: undefined, success: true };
		},
		async read(id, context) {
			seen.push(describeContext(`read ${id}`, context));
			return { data: undefined, success: true };
		},
		async readCreateCapacity(context) {
			seen.push(describeContext("readCreateCapacity", context));
			return { data: 1, success: true };
		},
		async readCreatePrice(context) {
			seen.push(describeContext("readCreatePrice", context));
			return { data: 2, success: true };
		},
		async readIcon(live, context) {
			seen.push(describeContext(`readIcon ${live.outputs.badgeId}`, context));
			return { data: undefined, success: true };
		},
		async readOwner(universeId, context) {
			seen.push(describeContext(`readOwner ${universeId}`, context));
			return { data: { id: "42", kind: "group" }, success: true };
		},
	};
}

async function sendAllAsync(driver: ResourceDriver<"badge">): Promise<ReadonlyArray<unknown>> {
	return Promise.all([
		driver.list!(),
		driver.probeCreate!(),
		driver.read!(ID),
		driver.readCreateCapacity!(),
		driver.readCreatePrice!(),
		driver.readIcon!(LIVE),
		driver.readOwner!("7"),
	]);
}

describe(guardReads, () => {
	it("should keep the Driver as it is for a run without a signal", ({ expect }) => {
		expect.assertions(1);

		const driver = base<"badge">();

		expect(guardReads(driver, watchRunInterrupt(undefined, undefined))).toBe(driver);
	});

	it("should give each read and check the run's request signal", async ({ expect }) => {
		expect.assertions(2);

		const seen: Array<string> = [];
		const controller = new AbortController();
		const graceEnd = new AbortController();
		const interrupt = watchRunInterrupt(controller.signal, graceEnd.signal);
		const driver = guardReads(recordingDriver(seen), interrupt);

		const replies = await sendAllAsync(driver);
		controller.abort();
		graceEnd.abort();

		expect(replies).toStrictEqual([
			{ data: new Map(), success: true },
			{ data: undefined, success: true },
			{ data: undefined, success: true },
			{ data: 1, success: true },
			{ data: 2, success: true },
			{ data: undefined, success: true },
			{ data: { id: "42", kind: "group" }, success: true },
		]);
		expect(seen).toStrictEqual([
			"list:false",
			"probeCreate:false",
			"read 11:false",
			"readCreateCapacity:false",
			"readCreatePrice:false",
			"readIcon 11:false",
			"readOwner 7:false",
		]);
	});

	it("should send no read or check once the Interrupt came before Apply", async ({ expect }) => {
		expect.assertions(2);

		const seen: Array<string> = [];
		const interrupt = watchRunInterrupt(AbortSignal.abort(), undefined);
		const driver = guardReads(recordingDriver(seen), interrupt);

		const replies = await sendAllAsync(driver);
		interrupt!.dispose();

		expect(seen).toStrictEqual([]);
		expect(replies).toStrictEqual(
			Array.from({ length: 7 }, () => {
				return {
					err: new RequestAbortedError("Interrupted before the request was sent"),
					success: false,
				};
			}),
		);
	});

	it("should still send reads after an Interrupt once Apply started", async ({ expect }) => {
		expect.assertions(1);

		const seen: Array<string> = [];
		const interrupt = watchRunInterrupt(AbortSignal.abort(), AbortSignal.abort());
		interrupt!.beginApply();
		const driver = guardReads(recordingDriver(seen), interrupt);

		await driver.list!();
		interrupt!.dispose();

		expect(seen).toStrictEqual(["list:true"]);
	});

	it("should leave the reads a Driver lacks absent", ({ expect }) => {
		expect.assertions(1);

		const { signal } = new AbortController();
		const driver = guardReads(base<"badge">(), watchRunInterrupt(signal, undefined));

		expect(Object.keys(driver).toSorted()).toStrictEqual(["create", "retire"]);
	});

	it("should pass a refusal from the Driver through", async ({ expect }) => {
		expect.assertions(1);

		const refusal = new OpenCloudError("refused");
		const { signal } = new AbortController();
		const driver = guardReads(
			{ ...base<"badge">(), list: async () => ({ err: refusal, success: false }) },
			watchRunInterrupt(signal, undefined),
		);

		await expect(driver.list!()).resolves.toStrictEqual({ err: refusal, success: false });
	});
});

describe(guardRegistry, () => {
	it("should guard the Driver of every Kind", async ({ expect }) => {
		expect.assertions(1);

		const seen: Array<string> = [];
		const { signal } = new AbortController();
		const registry = guardRegistry(
			{
				badge: listing(seen),
				developerProduct: listing(seen),
				gamePass: listing(seen),
				place: listing(seen),
				universe: listing(seen),
			},
			watchRunInterrupt(signal, undefined),
		);

		await Promise.all([
			registry.badge.list!(),
			registry.developerProduct.list!(),
			registry.gamePass.list!(),
			registry.place.list!(),
			registry.universe.list!(),
		]);

		expect(seen).toStrictEqual(Array.from({ length: 5 }).fill("list:false"));
	});
});
