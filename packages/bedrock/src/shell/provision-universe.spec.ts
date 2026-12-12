import {
	ApiError,
	OpenCloudError,
	PermissionError,
	RequestAbortedError,
	type Result,
} from "@bedrock-rbx/ocale";
import { fromAny } from "@total-typescript/shoehorn";

import { assert, describe, it, vi } from "vitest";

import { gamePassCurrent, placeCurrent, universeCurrent } from "#tests/helpers/resources";
import { fakeStateStore } from "#tests/helpers/state-store";
import { type ResourceCurrentState, UNIVERSE_SINGLETON_KEY } from "../core/resources.ts";
import type { ResolvedConfig } from "../core/schema.ts";
import type { BedrockState, UnconfirmedPaidCreate } from "../core/state.ts";
import type { ProgressEvent, ProgressPort } from "../ports/progress-port.ts";
import type {
	ProvisionedUniverse,
	ResourceApplyContext,
	ResourceDriver,
	UniverseCreateInput,
} from "../ports/resource-driver.ts";
import { asResourceKey, asRobloxAssetId } from "../types/ids.ts";
import { provisionUniverseAsync } from "./provision-universe.ts";

const ENVIRONMENT = "production";
const SILENT: ProgressPort = { emit() {} };
const SENT_AT = "2026-12-12T10:00:00.000Z";
const UNIVERSE_HOLD: UnconfirmedPaidCreate = {
	key: UNIVERSE_SINGLETON_KEY,
	name: UNIVERSE_SINGLETON_KEY,
	kind: "universe",
	sentAt: SENT_AT,
};

/**
 * Stop the clock at {@link SENT_AT} until the test ends.
 *
 * @param onTestFinished - Registers the clock's restore.
 */
function freezeClock(onTestFinished: (restore: () => void) => void): void {
	vi.useFakeTimers({ now: new Date(SENT_AT), toFake: ["Date"] });
	onTestFinished(() => {
		vi.useRealTimers();
	});
}

const CREATED: ProvisionedUniverse = {
	rootPlaceId: asRobloxAssetId("901"),
	universeId: asRobloxAssetId("900"),
};

interface CreateCall {
	readonly context: ResourceApplyContext | undefined;
	readonly input: UniverseCreateInput;
}

function fakeDriver(outcome?: Result<ProvisionedUniverse, OpenCloudError>) {
	const result = outcome ?? { data: CREATED, success: true };
	const calls: Array<CreateCall> = [];
	const driver: ResourceDriver<"universe"> = {
		create() {
			throw new Error("Unexpected create");
		},
		async createUniverse(input, context) {
			calls.push({ context, input });
			return result;
		},
		retire() {
			throw new Error("Unexpected retire");
		},
	};
	return { calls, driver };
}

function provisionConfig(overrides: Partial<ResolvedConfig> = {}): ResolvedConfig {
	return {
		environments: { production: {} },
		places: { start: { displayName: "Start" } },
		universe: { startPlace: "start" },
		...overrides,
	};
}

function withoutUniverse(): ResolvedConfig {
	const { universe: _universe, ...config } = provisionConfig();
	return config;
}

function stateWith(...resources: BedrockState["resources"]): BedrockState {
	return { environment: ENVIRONMENT, resources, version: 1 };
}

function universeStub(): ResourceCurrentState<"universe"> {
	return {
		key: UNIVERSE_SINGLETON_KEY,
		consoleEnabled: undefined,
		desktopEnabled: undefined,
		displayName: undefined,
		kind: "universe",
		mobileEnabled: undefined,
		outputs: CREATED,
		tabletEnabled: undefined,
		voiceChatEnabled: undefined,
		vrEnabled: undefined,
	};
}

function startPlaceStub(): ResourceCurrentState<"place"> {
	return {
		key: asResourceKey("start"),
		description: undefined,
		displayName: undefined,
		fileHash: undefined,
		filePath: undefined,
		kind: "place",
		outputs: { placeId: CREATED.rootPlaceId, versionNumber: undefined },
		serverSize: undefined,
	};
}

function neverDriver(): never {
	throw new Error("The universe Driver must not be built");
}

describe(provisionUniverseAsync, () => {
	it.for([
		["no universe entry", withoutUniverse()],
		[
			"a universe entry that names its universeId",
			provisionConfig({ universe: { universeId: "1" } }),
		],
	] as const)(
		"should pass the config through without reading State for %s",
		async ([, config], { expect }) => {
			expect.assertions(1);

			const store = fakeStateStore({
				refuseRead: { [ENVIRONMENT]: { file: "f", kind: "stateError", reason: "x" } },
			});

			const result = await provisionUniverseAsync({
				config,
				driver: neverDriver,
				environment: ENVIRONMENT,
				progress: SILENT,
				statePort: store.port,
			});

			expect(result).toStrictEqual({ data: config, success: true });
		},
	);

	it("should take the universe ID State records without creating a universe", async ({
		expect,
	}) => {
		expect.assertions(2);

		const { universeId: _universeId, ...tracked } = universeCurrent({ outputs: CREATED });
		const store = fakeStateStore({
			initial: { [ENVIRONMENT]: stateWith(gamePassCurrent(), startPlaceStub(), tracked) },
		});

		const result = await provisionUniverseAsync({
			config: provisionConfig(),
			driver: neverDriver,
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});
		assert(result.success);

		expect(result.data.universe).toStrictEqual({ startPlace: "start", universeId: "900" });
		expect(store.writes).toBeEmpty();
	});

	it("should move the ID of an adopted universe into Outputs in State once the config names none", async ({
		expect,
	}) => {
		expect.assertions(3);

		const adopted = universeCurrent({
			outputs: { rootPlaceId: CREATED.rootPlaceId },
			universeId: CREATED.universeId,
		});
		const { universeId: _universeId, ...moved } = adopted;
		const pass = gamePassCurrent();
		const store = fakeStateStore({
			initial: { [ENVIRONMENT]: stateWith(pass, startPlaceStub(), adopted) },
		});

		const result = await provisionUniverseAsync({
			config: provisionConfig(),
			driver: neverDriver,
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});
		assert(result.success);

		expect(result.data.universe).toStrictEqual({ startPlace: "start", universeId: "900" });
		expect(store.states.get(ENVIRONMENT)).toStrictEqual(
			stateWith(pass, startPlaceStub(), { ...moved, outputs: CREATED }),
		);
		expect(store.writes[0]!.expected).toStrictEqual(
			expect.objectContaining({ kind: "present" }),
		);
	});

	it("should move the adopted universe ID and bind the start place in one State write", async ({
		expect,
	}) => {
		expect.assertions(2);

		const adopted = universeCurrent({
			outputs: { rootPlaceId: CREATED.rootPlaceId },
			universeId: CREATED.universeId,
		});
		const { universeId: _universeId, ...moved } = adopted;
		const store = fakeStateStore({ initial: { [ENVIRONMENT]: stateWith(adopted) } });

		await provisionUniverseAsync({
			config: provisionConfig(),
			driver: neverDriver,
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});

		expect(store.writes).toHaveLength(1);
		expect(store.states.get(ENVIRONMENT)).toStrictEqual(
			stateWith(startPlaceStub(), { ...moved, outputs: CREATED }),
		);
	});

	it("should write no State for a provisioned universe whose current state repeats its ID", async ({
		expect,
	}) => {
		expect.assertions(2);

		const deployed = universeCurrent({ outputs: CREATED, universeId: CREATED.universeId });
		const store = fakeStateStore({
			initial: { [ENVIRONMENT]: stateWith(startPlaceStub(), deployed) },
		});

		const result = await provisionUniverseAsync({
			config: provisionConfig(),
			driver: neverDriver,
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});
		assert(result.success);

		expect(result.data.universe).toStrictEqual({ startPlace: "start", universeId: "900" });
		expect(store.writes).toBeEmpty();
	});

	it("should name the unsaved move when State cannot record it", async ({ expect }) => {
		expect.assertions(1);

		const adopted = universeCurrent({
			outputs: { rootPlaceId: CREATED.rootPlaceId },
			universeId: CREATED.universeId,
		});
		const { universeId: _universeId, ...moved } = adopted;
		const refusal = { file: "f", kind: "stateConflict", reason: "moved" } as const;
		const store = fakeStateStore({
			initial: { [ENVIRONMENT]: stateWith(startPlaceStub(), adopted) },
			refuseWrite: { [ENVIRONMENT]: refusal },
		});

		const result = await provisionUniverseAsync({
			config: provisionConfig(),
			driver: neverDriver,
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});

		expect(result).toStrictEqual({
			err: {
				cause: refusal,
				kind: "stateWriteFailed",
				unrecorded: [],
				unsavedState: stateWith(startPlaceStub(), { ...moved, outputs: CREATED }),
			},
			success: false,
		});
	});

	it("should stop when State cannot be read", async ({ expect }) => {
		expect.assertions(1);

		const refusal = { file: "f", kind: "stateError", reason: "bad json" } as const;
		const store = fakeStateStore({ refuseRead: { [ENVIRONMENT]: refusal } });

		const result = await provisionUniverseAsync({
			config: provisionConfig(),
			driver: neverDriver,
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});

		expect(result).toStrictEqual({
			err: { cause: refusal, kind: "stateReadFailed" },
			success: false,
		});
	});

	it("should stop when the universe Driver cannot be built", async ({ expect }) => {
		expect.assertions(1);

		const missing = {
			kind: "missingCredential",
			purpose: "registry",
			variable: "BEDROCK_API_KEY",
		} as const;

		const result = await provisionUniverseAsync({
			config: provisionConfig(),
			driver: () => ({ err: missing, success: false }),
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: fakeStateStore().port,
		});

		expect(result).toStrictEqual({ err: missing, success: false });
	});

	it("should refuse a universe Driver that cannot create universes", async ({ expect }) => {
		expect.assertions(2);

		const { createUniverse: _createUniverse, ...driver } = fakeDriver().driver;
		const store = fakeStateStore();

		const result = await provisionUniverseAsync({
			config: provisionConfig(),
			driver: () => ({ data: driver, success: true }),
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});
		assert(!result.success);
		assert(result.err.kind === "universeProvisionFailed");

		expect(result.err.cause.message).toBe("The universe Driver cannot create universes");
		expect(store.writes).toBeEmpty();
	});

	it("should stop and write no State when the create fails", async ({ expect }) => {
		expect.assertions(2);

		const cause = new OpenCloudError("refused");
		const { driver } = fakeDriver({ err: cause, success: false });
		const store = fakeStateStore();

		const result = await provisionUniverseAsync({
			config: provisionConfig(),
			driver: () => ({ data: driver, success: true }),
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});

		expect(result).toStrictEqual({
			err: { cause, kind: "universeProvisionFailed" },
			success: false,
		});
		expect(store.writes).toBeEmpty();
	});

	it("should refuse before the universe create when Roblox refuses the key check", async ({
		expect,
	}) => {
		expect.assertions(3);

		const refusal = new PermissionError("HTTP 403", {
			operationKey: "universes.create",
			requiredScopes: ["universe:write"],
			statusCode: 403,
		});
		const { calls, driver } = fakeDriver();
		const store = fakeStateStore();

		const result = await provisionUniverseAsync({
			config: provisionConfig(),
			driver: () => {
				return {
					data: {
						...driver,
						probeCreate: async () => ({ err: refusal, success: false }),
					},
					success: true,
				};
			},
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});

		expect(result).toStrictEqual({
			err: { cause: refusal, kind: "createKeyRejected", resourceKind: "universe" },
			success: false,
		});
		expect(calls).toBeEmpty();
		expect(store.writes).toBeEmpty();
	});

	it("should warn and create the universe when the key check gets another reply", async ({
		expect,
	}) => {
		expect.assertions(2);

		const cause = new ApiError("HTTP 500", { statusCode: 500 });
		const { calls, driver } = fakeDriver();
		const events: Array<ProgressEvent> = [];

		await provisionUniverseAsync({
			config: provisionConfig(),
			driver: () => {
				return {
					data: { ...driver, probeCreate: async () => ({ err: cause, success: false }) },
					success: true,
				};
			},
			environment: ENVIRONMENT,
			progress: {
				emit(event) {
					events.push(event);
				},
			},
			statePort: fakeStateStore().port,
		});

		expect(events).toStrictEqual([
			{
				cause,
				environment: ENVIRONMENT,
				kind: "createKeyCheckInconclusive",
				resourceKind: "universe",
			},
		]);
		expect(calls).toHaveLength(1);
	});

	it.for([
		["a server error", new ApiError("HTTP 500", { statusCode: 500 })],
		["an abort", new RequestAbortedError("aborted")],
	] as const)(
		"should hold the universe in State and stop with Import guidance when the create ends with %s",
		async ([, cause], { expect, onTestFinished }) => {
			expect.assertions(2);

			freezeClock(onTestFinished);
			const { driver } = fakeDriver({ err: cause, success: false });
			const pass = gamePassCurrent();
			const store = fakeStateStore({ initial: { [ENVIRONMENT]: stateWith(pass) } });

			const result = await provisionUniverseAsync({
				config: provisionConfig(),
				driver: () => ({ data: driver, success: true }),
				environment: ENVIRONMENT,
				progress: SILENT,
				statePort: store.port,
			});

			expect(result).toStrictEqual({
				err: { creates: [UNIVERSE_HOLD], kind: "unconfirmedPaidCreates" },
				success: false,
			});
			expect(store.states.get(ENVIRONMENT)).toStrictEqual({
				...stateWith(pass),
				unconfirmedPaidCreates: [UNIVERSE_HOLD],
			});
		},
	);

	it("should stop without building the Driver while State holds the universe", async ({
		expect,
	}) => {
		expect.assertions(2);

		const store = fakeStateStore({
			initial: { [ENVIRONMENT]: { ...stateWith(), unconfirmedPaidCreates: [UNIVERSE_HOLD] } },
		});

		const result = await provisionUniverseAsync({
			config: provisionConfig(),
			driver: neverDriver,
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});

		expect(result).toStrictEqual({
			err: { creates: [UNIVERSE_HOLD], kind: "unconfirmedPaidCreates" },
			success: false,
		});
		expect(store.writes).toBeEmpty();
	});

	it("should name the unsaved hold when State cannot record it", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		freezeClock(onTestFinished);
		const { driver } = fakeDriver({
			err: new ApiError("HTTP 503", { statusCode: 503 }),
			success: false,
		});
		const refusal = { file: "f", kind: "stateConflict", reason: "moved" } as const;
		const store = fakeStateStore({ refuseWrite: { [ENVIRONMENT]: refusal } });

		const result = await provisionUniverseAsync({
			config: provisionConfig(),
			driver: () => ({ data: driver, success: true }),
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});

		expect(result).toStrictEqual({
			err: {
				cause: refusal,
				kind: "stateWriteFailed",
				unrecorded: [],
				unsavedState: {
					...stateWith(),
					unconfirmedPaidCreates: [UNIVERSE_HOLD],
				},
			},
			success: false,
		});
	});

	it("should create the universe for the group from the start place's template and pass the signal", async ({
		expect,
	}) => {
		expect.assertions(1);

		const { calls, driver } = fakeDriver();
		const { signal } = new AbortController();

		await provisionUniverseAsync({
			config: provisionConfig({
				places: { start: { templatePlaceId: "4711" } },
				universe: { groupId: "55", startPlace: "start" },
			}),
			driver: () => ({ data: driver, success: true }),
			environment: ENVIRONMENT,
			progress: SILENT,
			signal,
			statePort: fakeStateStore().port,
		});

		expect(calls).toStrictEqual([
			{ context: { signal }, input: { groupId: "55", templatePlaceId: "4711" } },
		]);
	});

	it("should send no universe create and write no State once the Interrupt stopped the run", async ({
		expect,
	}) => {
		expect.assertions(3);

		const { calls, driver } = fakeDriver();
		const store = fakeStateStore();

		const result = await provisionUniverseAsync({
			config: provisionConfig(),
			driver: () => ({ data: driver, success: true }),
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
			stop: AbortSignal.abort(),
		});

		expect(result).toStrictEqual({
			err: {
				cause: new RequestAbortedError("Interrupted before the universe create was sent"),
				kind: "universeProvisionFailed",
			},
			success: false,
		});
		expect(calls).toStrictEqual([]);
		expect(store.writes).toStrictEqual([]);
	});

	it("should send the universe create while the Interrupt has not stopped the run", async ({
		expect,
	}) => {
		expect.assertions(1);

		const { calls, driver } = fakeDriver();
		const running = new AbortController();

		await provisionUniverseAsync({
			config: provisionConfig(),
			driver: () => ({ data: driver, success: true }),
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: fakeStateStore().port,
			stop: running.signal,
		});

		expect(calls).toHaveLength(1);
	});

	it("should create the universe from Baseplate for the API key owner when the config names no group or template", async ({
		expect,
	}) => {
		expect.assertions(1);

		const { calls, driver } = fakeDriver();

		await provisionUniverseAsync({
			config: provisionConfig(),
			driver: () => ({ data: driver, success: true }),
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: fakeStateStore().port,
		});

		expect(calls).toStrictEqual([{ context: {}, input: { templatePlaceId: "95206881" } }]);
	});

	it("should record the universe and give the start place its root place in State, fenced to the read", async ({
		expect,
	}) => {
		expect.assertions(3);

		const { driver } = fakeDriver();
		const pass = gamePassCurrent();
		const store = fakeStateStore({ initial: { [ENVIRONMENT]: stateWith(pass) } });

		const result = await provisionUniverseAsync({
			config: provisionConfig(),
			driver: () => ({ data: driver, success: true }),
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});
		assert(result.success);

		expect(result.data.universe).toStrictEqual({ startPlace: "start", universeId: "900" });
		expect(store.states.get(ENVIRONMENT)).toStrictEqual(
			stateWith(universeStub(), startPlaceStub(), pass),
		);
		expect(store.writes[0]!.expected).toStrictEqual(
			expect.objectContaining({ kind: "present" }),
		);
	});

	it("should start a State for the Environment when none exists", async ({ expect }) => {
		expect.assertions(1);

		const { driver } = fakeDriver();
		const store = fakeStateStore();

		await provisionUniverseAsync({
			config: provisionConfig(),
			driver: () => ({ data: driver, success: true }),
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});

		expect(store.states.get(ENVIRONMENT)).toStrictEqual(
			stateWith(universeStub(), startPlaceStub()),
		);
	});

	it("should refuse to create a universe while State tracks places but no universe", async ({
		expect,
	}) => {
		expect.assertions(4);

		const { calls, driver } = fakeDriver();
		const start = placeCurrent({ key: asResourceKey("start") });
		const lobby = placeCurrent({ key: asResourceKey("lobby") });
		const store = fakeStateStore({ initial: { [ENVIRONMENT]: stateWith(start, lobby) } });

		const result = await provisionUniverseAsync({
			config: provisionConfig(),
			driver: () => ({ data: driver, success: true }),
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});
		assert(!result.success);
		assert(result.err.kind === "universeProvisionFailed");

		expect(result.err.cause).toBeInstanceOf(OpenCloudError);
		expect(result.err.cause.message).toBe(
			'State tracks places (start, lobby) but no universe, so bedrock will not create a universe for them. Untrack those places (retired: "untrack"), or import their universe by naming its universeId, then deploy again.',
		);
		expect(calls).toStrictEqual([]);
		expect(store.writes).toStrictEqual([]);
	});

	it("should still give the start place its root place when State tracks only a pass of that key", async ({
		expect,
	}) => {
		expect.assertions(1);

		const { driver } = fakeDriver();
		const pass = gamePassCurrent({ key: asResourceKey("start") });
		const store = fakeStateStore({ initial: { [ENVIRONMENT]: stateWith(pass) } });

		await provisionUniverseAsync({
			config: provisionConfig(),
			driver: () => ({ data: driver, success: true }),
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});

		expect(store.states.get(ENVIRONMENT)!.resources).toStrictEqual([
			universeStub(),
			startPlaceStub(),
			pass,
		]);
	});

	it("should record only the universe when the config names no start place", async ({
		expect,
	}) => {
		expect.assertions(1);

		const { driver } = fakeDriver();
		const store = fakeStateStore();

		await provisionUniverseAsync({
			config: provisionConfig({ universe: {} }),
			driver: () => ({ data: driver, success: true }),
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});

		expect(store.states.get(ENVIRONMENT)!.resources).toStrictEqual([universeStub()]);
	});

	it("should name the new universe and start place when the State write fails", async ({
		expect,
	}) => {
		expect.assertions(1);

		const { driver } = fakeDriver();
		const refusal = { file: "f", kind: "stateConflict", reason: "moved" } as const;
		const store = fakeStateStore({ refuseWrite: { [ENVIRONMENT]: refusal } });

		const result = await provisionUniverseAsync({
			config: provisionConfig(),
			driver: () => ({ data: driver, success: true }),
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});

		expect(result).toStrictEqual({
			err: {
				cause: refusal,
				kind: "stateWriteFailed",
				unrecorded: [universeStub(), startPlaceStub()],
				unsavedState: stateWith(universeStub(), startPlaceStub()),
			},
			success: false,
		});
	});
});

describe("binding the start place to the root place", () => {
	function adoptedConfig(start?: Record<string, unknown>) {
		return provisionConfig({
			places: { start: start ?? { displayName: "Start" } },
			universe: { startPlace: "start", universeId: CREATED.universeId },
		});
	}

	function readingDriver(
		outcome: Awaited<ReturnType<NonNullable<ResourceDriver<"universe">["read"]>>>,
	) {
		const reads: Array<string> = [];
		const driver: ResourceDriver<"universe"> = {
			...fakeDriver().driver,
			async read(id) {
				reads.push(id);
				return outcome;
			},
		};
		return { driver, reads };
	}

	function liveUniverse() {
		return {
			data: { outputs: { rootPlaceId: CREATED.rootPlaceId, universeId: CREATED.universeId } },
			success: true,
		} as const;
	}

	it("should bind the start place of an adopted universe to its live root place", async ({
		expect,
	}) => {
		expect.assertions(3);

		const { driver, reads } = readingDriver(fromAny(liveUniverse()));
		const lobby = placeCurrent({ key: asResourceKey("lobby") });
		const store = fakeStateStore({ initial: { [ENVIRONMENT]: stateWith(lobby) } });
		const config = adoptedConfig();

		const result = await provisionUniverseAsync({
			config,
			driver: () => ({ data: driver, success: true }),
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});

		expect(result).toStrictEqual({ data: config, success: true });
		expect(reads).toStrictEqual([CREATED.universeId]);
		expect(store.states.get(ENVIRONMENT)!.resources).toStrictEqual([startPlaceStub(), lobby]);
	});

	it("should bind the start place to the root place of the universe State tracks", async ({
		expect,
	}) => {
		expect.assertions(1);

		const { universeId: _universeId, ...tracked } = universeCurrent({ outputs: CREATED });
		const store = fakeStateStore({ initial: { [ENVIRONMENT]: stateWith(tracked) } });

		await provisionUniverseAsync({
			config: provisionConfig(),
			driver: neverDriver,
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});

		expect(store.states.get(ENVIRONMENT)!.resources).toStrictEqual([startPlaceStub(), tracked]);
	});

	it("should read nothing and write nothing when State already tracks the start place", async ({
		expect,
	}) => {
		expect.assertions(1);

		const start = placeCurrent({ key: asResourceKey("start") });
		const store = fakeStateStore({ initial: { [ENVIRONMENT]: stateWith(start) } });

		await provisionUniverseAsync({
			config: adoptedConfig(),
			driver: neverDriver,
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});

		expect(store.writes).toStrictEqual([]);
	});

	it("should pass through without reading State when the start place names its placeId", async ({
		expect,
	}) => {
		expect.assertions(1);

		const store = fakeStateStore({
			refuseRead: { [ENVIRONMENT]: { file: "f", kind: "stateError", reason: "x" } },
		});
		const config = adoptedConfig({ placeId: "4711" });

		await expect(
			provisionUniverseAsync({
				config,
				driver: neverDriver,
				environment: ENVIRONMENT,
				progress: SILENT,
				statePort: store.port,
			}),
		).resolves.toStrictEqual({ data: config, success: true });
	});

	it.for([
		["the Driver cannot read", fakeDriver().driver],
		["the live universe is gone", readingDriver({ data: undefined, success: true }).driver],
	] as const)("should bind nothing when %s", async ([, driver], { expect }) => {
		expect.assertions(1);

		const store = fakeStateStore();

		await provisionUniverseAsync({
			config: adoptedConfig(),
			driver: () => ({ data: driver, success: true }),
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});

		expect(store.writes).toStrictEqual([]);
	});

	it("should stop when the live universe cannot be read", async ({ expect }) => {
		expect.assertions(1);

		const cause = new OpenCloudError("down");
		const { driver } = readingDriver({ err: cause, success: false });

		const result = await provisionUniverseAsync({
			config: adoptedConfig(),
			driver: () => ({ data: driver, success: true }),
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: fakeStateStore().port,
		});

		expect(result).toStrictEqual({
			err: { cause, kind: "liveCheckFailed", resourceKind: "universe" },
			success: false,
		});
	});

	it("should stop when the universe Driver cannot be built for the read", async ({ expect }) => {
		expect.assertions(1);

		const missing = {
			kind: "missingCredential",
			purpose: "registry",
			variable: "BEDROCK_API_KEY",
		} as const;

		const result = await provisionUniverseAsync({
			config: adoptedConfig(),
			driver: () => ({ err: missing, success: false }),
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: fakeStateStore().port,
		});

		expect(result).toStrictEqual({ err: missing, success: false });
	});

	it("should name the bound start place when the State write fails", async ({ expect }) => {
		expect.assertions(1);

		const { driver } = readingDriver(fromAny(liveUniverse()));
		const refusal = { file: "f", kind: "stateConflict", reason: "moved" } as const;
		const store = fakeStateStore({ refuseWrite: { [ENVIRONMENT]: refusal } });

		const result = await provisionUniverseAsync({
			config: adoptedConfig(),
			driver: () => ({ data: driver, success: true }),
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});

		expect(result).toMatchObject({
			err: { cause: refusal, kind: "stateWriteFailed", unrecorded: [startPlaceStub()] },
			success: false,
		});
	});

	it("should keep the universe ID the config names when State tracks another universe", async ({
		expect,
	}) => {
		expect.assertions(1);

		const tracked = universeCurrent({ outputs: CREATED, universeId: asRobloxAssetId("1") });
		const store = fakeStateStore({ initial: { [ENVIRONMENT]: stateWith(tracked) } });
		const config = adoptedConfig();

		await expect(
			provisionUniverseAsync({
				config,
				driver: neverDriver,
				environment: ENVIRONMENT,
				progress: SILENT,
				statePort: store.port,
			}),
		).resolves.toStrictEqual({ data: config, success: true });
	});

	it("should still bind the start place when State tracks only a pass of that Key", async ({
		expect,
	}) => {
		expect.assertions(1);

		const { driver } = readingDriver(fromAny(liveUniverse()));
		const pass = gamePassCurrent({ key: asResourceKey("start") });
		const store = fakeStateStore({ initial: { [ENVIRONMENT]: stateWith(pass) } });

		await provisionUniverseAsync({
			config: adoptedConfig(),
			driver: () => ({ data: driver, success: true }),
			environment: ENVIRONMENT,
			progress: SILENT,
			statePort: store.port,
		});

		expect(store.states.get(ENVIRONMENT)!.resources).toStrictEqual([startPlaceStub(), pass]);
	});
});
