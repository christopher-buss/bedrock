import type { OpenCloudError, Result } from "@bedrock-rbx/ocale";

import { describe, expectTypeOf, it } from "vitest";

import type { GamePassDesiredState, ResourceCurrentState } from "../core/resources.ts";
import type {
	DriverRegistry,
	ResourceApplyContext,
	ResourceDriver,
	ResourceReadContext,
} from "./resource-driver.ts";

describe("ResourceDriver", () => {
	it("should accept the matching desired state for its kind", () => {
		expectTypeOf<
			Parameters<ResourceDriver<"gamePass">["create"]>[0]
		>().toEqualTypeOf<GamePassDesiredState>();
	});

	it("should accept an optional apply context as the create's second parameter", () => {
		expectTypeOf<Parameters<ResourceDriver<"gamePass">["create"]>[1]>().toEqualTypeOf<
			ResourceApplyContext | undefined
		>();
	});

	it("should accept an optional apply context as the update's third parameter", () => {
		type UpdateFunc = NonNullable<ResourceDriver<"gamePass">["update"]>;

		expectTypeOf<Parameters<UpdateFunc>[2]>().toEqualTypeOf<ResourceApplyContext | undefined>();
	});

	it("should accept an optional read context as the last parameter of each read", () => {
		type Badge = Required<ResourceDriver<"badge">>;
		type Universe = Required<ResourceDriver<"universe">>;
		type Context = ResourceReadContext | undefined;

		expectTypeOf<Parameters<Badge["list"]>[0]>().toEqualTypeOf<Context>();
		expectTypeOf<Parameters<Badge["read"]>[1]>().toEqualTypeOf<Context>();
		expectTypeOf<Parameters<Badge["readIcon"]>[1]>().toEqualTypeOf<Context>();
		expectTypeOf<Parameters<Badge["readCreateCapacity"]>[0]>().toEqualTypeOf<Context>();
		expectTypeOf<Parameters<Badge["readCreatePrice"]>[0]>().toEqualTypeOf<Context>();
		expectTypeOf<Parameters<Universe["probeCreate"]>[0]>().toEqualTypeOf<Context>();
		expectTypeOf<Parameters<Universe["readOwner"]>[1]>().toEqualTypeOf<Context>();
	});

	it("should keep a read that takes no context a valid Driver read", () => {
		expectTypeOf<{
			list: () => Promise<Result<ReadonlyMap<never, never>, OpenCloudError>>;
		}>().toExtend<Pick<ResourceDriver<"badge">, "list">>();
	});

	it("should return a Promise<Result<current-for-kind, OpenCloudError>>", () => {
		expectTypeOf<ReturnType<ResourceDriver<"gamePass">["create"]>>().toEqualTypeOf<
			Promise<Result<Extract<ResourceCurrentState, { kind: "gamePass" }>, OpenCloudError>>
		>();
	});
});

describe("DriverRegistry", () => {
	it("should bind each kind to its matching ResourceDriver", () => {
		expectTypeOf<DriverRegistry["gamePass"]>().toEqualTypeOf<ResourceDriver<"gamePass">>();
	});

	it("should reject a registry missing a required kind at compile time", () => {
		// @ts-expect-error an empty object is missing the required `gamePass`
		// entry.
		const registry: DriverRegistry = {};

		expectTypeOf(registry).toEqualTypeOf<DriverRegistry>();
	});
});

describe("retirement contract", () => {
	it("should require retirement with current state and return a payload-free result", () => {
		expectTypeOf<Parameters<ResourceDriver<"gamePass">["retire"]>[0]>().toEqualTypeOf<
			ResourceCurrentState<"gamePass">
		>();
		expectTypeOf<ReturnType<ResourceDriver<"gamePass">["retire"]>>().toEqualTypeOf<
			Promise<Result<undefined, OpenCloudError>>
		>();
		expectTypeOf<object>().not.toExtend<Pick<ResourceDriver<"gamePass">, "retire">>();
	});
});
