import { BadgeCostMismatchError, OpenCloudError } from "@bedrock-rbx/ocale";
import type { Result } from "@bedrock-rbx/ocale";

import { describe, it } from "vitest";

import { mutableFencedStateStore } from "#tests/helpers/concurrent-state-store";
import { BADGE_TRAP, outcomeByKey } from "#tests/helpers/drivers";
import {
	badgeDesired,
	developerProductCurrent,
	gamePassCurrent,
	gamePassDesired,
	placeCurrent,
	placeDesired,
	universeCurrent,
} from "#tests/helpers/resources";
import { resultsInOrder } from "#tests/helpers/sequence";
import type { Operation } from "../core/operations.ts";
import type { ResourceCurrentState } from "../core/resources.ts";
import type { BedrockState, StateError, StateVersion } from "../core/state.ts";
import type { ProgressEvent, ProgressPort } from "../ports/progress-port.ts";
import type {
	DriverRegistry,
	ResourceApplyContext,
	ResourceDriver,
} from "../ports/resource-driver.ts";
import type { StatePort } from "../ports/state-port.ts";
import { asResourceKey, asSha256Hex, type ResourceKey } from "../types/ids.ts";
import { applyAndPersistAsync } from "./reconcile-pass.ts";

const alpha = gamePassCurrent({
	key: asResourceKey("alpha-pass"),
	name: "Alpha Pass",
});
const vip = gamePassCurrent({ key: asResourceKey("vip-pass") });

function createGamePassOp(key: ResourceKey): Operation {
	return { key, desired: gamePassDesired({ key }), type: "create" };
}

const developerProductStub: ResourceDriver<"developerProduct"> = {
	async create() {
		throw new Error("developerProduct driver must not run for this fixture");
	},
	async retire() {
		throw new Error("Unexpected retirement in this fixture");
	},
};

const placeStub: ResourceDriver<"place"> = {
	async create() {
		throw new Error("place driver must not run for this fixture");
	},
	async retire() {
		throw new Error("Unexpected retirement in this fixture");
	},
};

const universeStub: ResourceDriver<"universe"> = {
	async create() {
		throw new Error("universe driver must not run for this fixture");
	},
	async retire() {
		throw new Error("Unexpected retirement in this fixture");
	},
};

function gamePassRegistry(byKey: Record<string, ResourceCurrentState<"gamePass">>): DriverRegistry {
	return {
		badge: BADGE_TRAP,
		developerProduct: developerProductStub,
		gamePass: {
			async create(desired) {
				const current = byKey[desired.key];
				if (current === undefined) {
					throw new Error(`no fixture for ${desired.key}`);
				}

				return { data: current, success: true };
			},
			async retire() {
				throw new Error("Unexpected retirement in this fixture");
			},
		},
		place: placeStub,
		universe: universeStub,
	};
}

function recordingProgress(): { calls: Array<ProgressEvent>; port: ProgressPort } {
	const calls: Array<ProgressEvent> = [];
	return {
		calls,
		port: {
			emit(event) {
				calls.push(event);
			},
		},
	};
}

function inMemoryStatePort(): {
	port: StatePort;
	writes: Array<ReadonlyArray<ResourceCurrentState>>;
} {
	const writes: Array<ReadonlyArray<ResourceCurrentState>> = [];
	return {
		port: {
			async read() {
				return { data: {}, success: true };
			},
			async write(state) {
				writes.push(state.resources);
				return { data: undefined, success: true };
			},
		},
		writes,
	};
}

describe(applyAndPersistAsync, () => {
	it("should fence the write against the version the caller read", async ({ expect }) => {
		expect.assertions(2);

		const fenced: Array<StateVersion | undefined> = [];
		const port: StatePort = {
			async read() {
				return { data: {}, success: true };
			},
			async write(_state, expected) {
				fenced.push(expected);
				return { data: undefined, success: true };
			},
		};

		const pass = await applyAndPersistAsync({
			environment: "production",
			expectedVersion: { kind: "present", token: '"abc"' },
			ops: [],
			priorResources: [],
			progress: recordingProgress().port,
			registry: gamePassRegistry({}),
			statePort: port,
		});

		expect(pass.written.success).toBeTrue();
		expect(fenced).toStrictEqual([{ kind: "present", token: '"abc"' }]);
	});

	it("should write unconditionally when the caller read no version", async ({ expect }) => {
		expect.assertions(1);

		const fenced: Array<StateVersion | undefined> = [];
		const port: StatePort = {
			async read() {
				return { data: {}, success: true };
			},
			async write(_state, expected) {
				fenced.push(expected);
				return { data: undefined, success: true };
			},
		};

		await applyAndPersistAsync({
			environment: "production",
			ops: [],
			priorResources: [],
			progress: recordingProgress().port,
			registry: gamePassRegistry({}),
			statePort: port,
		});

		expect(fenced).toStrictEqual([undefined]);
	});

	it("should persist a partial snapshot then a cumulative snapshot across two passes", async ({
		expect,
	}) => {
		expect.assertions(4);

		const { port, writes } = inMemoryStatePort();
		const registry = gamePassRegistry({ "alpha-pass": alpha, "vip-pass": vip });
		const { calls, port: progress } = recordingProgress();

		const first = await applyAndPersistAsync({
			environment: "production",
			ops: [createGamePassOp(asResourceKey("alpha-pass"))],
			priorResources: [],
			progress,
			registry,
			statePort: port,
		});

		const second = await applyAndPersistAsync({
			environment: "production",
			ops: [createGamePassOp(asResourceKey("vip-pass"))],
			priorResources: first.merged.resources,
			progress,
			registry,
			statePort: port,
		});

		expect(writes[0]).toStrictEqual([alpha]);
		expect(writes[1]).toStrictEqual([alpha, vip]);
		expect(second.merged.resources).toStrictEqual([alpha, vip]);
		expect(calls.filter((event) => event.kind === "stateWritten")).toHaveLength(2);
	});

	it("should keep prior outputs of other kinds untouched while a pass updates one resource", async ({
		expect,
	}) => {
		expect.assertions(1);

		const priorProduct = developerProductCurrent();
		const priorPlace = placeCurrent();
		const priorUniverse = universeCurrent();
		const { port, writes } = inMemoryStatePort();
		const registry = gamePassRegistry({ "vip-pass": vip });
		const { port: progress } = recordingProgress();

		await applyAndPersistAsync({
			environment: "production",
			ops: [createGamePassOp(asResourceKey("vip-pass"))],
			priorResources: [priorProduct, priorPlace, priorUniverse],
			progress,
			registry,
			statePort: port,
		});

		expect(writes[0]).toStrictEqual([priorProduct, priorPlace, priorUniverse, vip]);
	});

	it("should carry the cumulative snapshot in the failing write of a later pass", async ({
		expect,
	}) => {
		expect.assertions(2);

		const stateError = { file: "state.json", kind: "stateError" as const, reason: "EACCES" };
		const port: StatePort = {
			async read() {
				return { data: {}, success: true };
			},
			write: resultsInOrder<Result<void, StateError>>([
				{ data: undefined, success: true },
				{ err: stateError, success: false },
			]),
		};
		const registry = gamePassRegistry({ "alpha-pass": alpha, "vip-pass": vip });
		const { port: progress } = recordingProgress();

		const first = await applyAndPersistAsync({
			environment: "production",
			ops: [createGamePassOp(asResourceKey("alpha-pass"))],
			priorResources: [],
			progress,
			registry,
			statePort: port,
		});

		const second = await applyAndPersistAsync({
			environment: "production",
			ops: [createGamePassOp(asResourceKey("vip-pass"))],
			priorResources: first.merged.resources,
			progress,
			registry,
			statePort: port,
		});

		expect(second.written).toStrictEqual({ err: stateError, success: false });
		expect(second.merged.resources).toStrictEqual([alpha, vip]);
	});

	it("should snapshot only the survivors when an op in the pass fails to apply", async ({
		expect,
	}) => {
		expect.assertions(2);

		const failure = new OpenCloudError("create vip-pass: 503");
		const registry: DriverRegistry = {
			badge: BADGE_TRAP,
			developerProduct: developerProductStub,
			gamePass: {
				create: outcomeByKey({ "alpha-pass": alpha, "vip-pass": failure }),
				async retire() {
					throw new Error("Unexpected retirement in this fixture");
				},
			},
			place: placeStub,
			universe: universeStub,
		};
		const { port, writes } = inMemoryStatePort();
		const { port: progress } = recordingProgress();

		const pass = await applyAndPersistAsync({
			environment: "production",
			ops: [
				createGamePassOp(asResourceKey("alpha-pass")),
				createGamePassOp(asResourceKey("vip-pass")),
			],
			priorResources: [],
			progress,
			registry,
			statePort: port,
		});

		expect(pass.applied.success).toBeFalse();
		expect(writes[0]).toStrictEqual([alpha]);
	});

	it("should keep a cost refusal as a failure when deferred creates are not allowed", async ({
		expect,
	}) => {
		expect.assertions(2);

		const { port: progress } = recordingProgress();
		const pass = await applyAndPersistAsync({
			environment: "production",
			ops: [{ key: asResourceKey("alpha"), desired: badgeDesired(), type: "create" }],
			priorResources: [],
			progress,
			registry: {
				...gamePassRegistry({}),
				badge: {
					...BADGE_TRAP,
					async create() {
						return {
							err: new BadgeCostMismatchError("Expected badge cost is different.", {
								code: "18",
								expectedCost: 0,
								statusCode: 403,
							}),
							success: false,
						};
					},
				},
			},
			statePort: inMemoryStatePort().port,
		});

		expect(pass.applied.success).toBeFalse();
		expect(pass.deferred).toBeEmpty();
	});

	it("should stamp the pendingRebuild marker on the persisted snapshot when supplied", async ({
		expect,
	}) => {
		expect.assertions(2);

		const states: Array<BedrockState> = [];
		const port: StatePort = {
			async read() {
				return { data: {}, success: true };
			},
			async write(state) {
				states.push(state);
				return { data: undefined, success: true };
			},
		};
		const marker = new Set([asResourceKey("start-place")]);

		const pass = await applyAndPersistAsync({
			environment: "production",
			ops: [createGamePassOp(asResourceKey("vip-pass"))],
			pendingRebuild: marker,
			priorResources: [],
			progress: recordingProgress().port,
			registry: gamePassRegistry({ "vip-pass": vip }),
			statePort: port,
		});

		expect(pass.merged.pendingRebuild).toStrictEqual(marker);
		expect(states[0]!.pendingRebuild).toStrictEqual(marker);
	});

	it("should resolve the pendingRebuild marker from the applied survivors when given a function", async ({
		expect,
	}) => {
		expect.assertions(2);

		let received: ReadonlyArray<ResourceCurrentState> | undefined;

		const pass = await applyAndPersistAsync({
			environment: "production",
			ops: [createGamePassOp(asResourceKey("vip-pass"))],
			pendingRebuild: (survivors) => {
				received = survivors;
				return new Set(survivors.map((resource) => asResourceKey(resource.key)));
			},
			priorResources: [],
			progress: recordingProgress().port,
			registry: gamePassRegistry({ "vip-pass": vip }),
			statePort: inMemoryStatePort().port,
		});

		expect(received).toStrictEqual([vip]);
		expect(pass.merged.pendingRebuild).toStrictEqual(new Set([asResourceKey("vip-pass")]));
	});

	it("should pass only the succeeding survivors to the pendingRebuild resolver when an op fails", async ({
		expect,
	}) => {
		expect.assertions(1);

		const failure = new OpenCloudError("create vip-pass: 503");
		const registry: DriverRegistry = {
			badge: BADGE_TRAP,
			developerProduct: developerProductStub,
			gamePass: {
				create: outcomeByKey({ "alpha-pass": alpha, "vip-pass": failure }),
				async retire() {
					throw new Error("Unexpected retirement in this fixture");
				},
			},
			place: placeStub,
			universe: universeStub,
		};
		let received: ReadonlyArray<ResourceCurrentState> | undefined;

		await applyAndPersistAsync({
			environment: "production",
			ops: [
				createGamePassOp(asResourceKey("alpha-pass")),
				createGamePassOp(asResourceKey("vip-pass")),
			],
			pendingRebuild: (survivors) => {
				received = survivors;
				return new Set();
			},
			priorResources: [],
			progress: recordingProgress().port,
			registry,
			statePort: inMemoryStatePort().port,
		});

		expect(received).toStrictEqual([alpha]);
	});

	it("should omit the pendingRebuild marker when the supplied set is empty", async ({
		expect,
	}) => {
		expect.assertions(1);

		const { port } = inMemoryStatePort();

		const pass = await applyAndPersistAsync({
			environment: "production",
			ops: [createGamePassOp(asResourceKey("vip-pass"))],
			pendingRebuild: new Set(),
			priorResources: [],
			progress: recordingProgress().port,
			registry: gamePassRegistry({ "vip-pass": vip }),
			statePort: port,
		});

		expect(pass.merged.pendingRebuild).toBeUndefined();
	});

	it("should stamp the codegen hash on the persisted snapshot when supplied", async ({
		expect,
	}) => {
		expect.assertions(2);

		const hash = asSha256Hex(
			"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
		);
		const states: Array<BedrockState> = [];
		const port: StatePort = {
			async read() {
				return { data: {}, success: true };
			},
			async write(state) {
				states.push(state);
				return { data: undefined, success: true };
			},
		};

		const pass = await applyAndPersistAsync({
			codegenHash: hash,
			environment: "production",
			ops: [createGamePassOp(asResourceKey("vip-pass"))],
			priorResources: [],
			progress: recordingProgress().port,
			registry: gamePassRegistry({ "vip-pass": vip }),
			statePort: port,
		});

		expect(pass.merged.codegenHash).toBe(hash);
		expect(states[0]!.codegenHash).toBe(hash);
	});

	it("should omit the codegen hash from the snapshot when not supplied", async ({ expect }) => {
		expect.assertions(1);

		const { port } = inMemoryStatePort();

		const pass = await applyAndPersistAsync({
			environment: "production",
			ops: [createGamePassOp(asResourceKey("vip-pass"))],
			priorResources: [],
			progress: recordingProgress().port,
			registry: gamePassRegistry({ "vip-pass": vip }),
			statePort: port,
		});

		expect(pass.merged.codegenHash).toBeUndefined();
	});

	it("should drop the codegen hash when an op in the pass fails to apply", async ({ expect }) => {
		expect.assertions(2);

		const hash = asSha256Hex(
			"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
		);
		const failure = new OpenCloudError("create vip-pass: 503");
		const registry: DriverRegistry = {
			badge: BADGE_TRAP,
			developerProduct: developerProductStub,
			gamePass: {
				create: outcomeByKey({ "alpha-pass": alpha, "vip-pass": failure }),
				async retire() {
					throw new Error("Unexpected retirement in this fixture");
				},
			},
			place: placeStub,
			universe: universeStub,
		};
		const { port } = inMemoryStatePort();

		const pass = await applyAndPersistAsync({
			codegenHash: hash,
			environment: "production",
			ops: [
				createGamePassOp(asResourceKey("alpha-pass")),
				createGamePassOp(asResourceKey("vip-pass")),
			],
			priorResources: [],
			progress: recordingProgress().port,
			registry,
			statePort: port,
		});

		expect(pass.applied.success).toBeFalse();
		expect(pass.merged.codegenHash).toBeUndefined();
	});

	it("should forward artifacts to the driver as apply context", async ({ expect }) => {
		expect.assertions(1);

		const desired = placeDesired();
		const artifact = new Uint8Array([7, 7, 7]);
		let received: ResourceApplyContext | undefined;
		const registry: DriverRegistry = {
			badge: BADGE_TRAP,
			developerProduct: developerProductStub,
			gamePass: gamePassRegistry({}).gamePass,
			place: {
				async create(_desired, context) {
					received = context;
					return { data: placeCurrent(), success: true };
				},
				async retire() {
					throw new Error("Unexpected retirement in this fixture");
				},
			},
			universe: universeStub,
		};

		await applyAndPersistAsync({
			artifacts: new Map([[desired.key, artifact]]),
			environment: "production",
			ops: [{ key: desired.key, desired, type: "create" }],
			priorResources: [],
			progress: recordingProgress().port,
			registry,
			statePort: inMemoryStatePort().port,
		});

		expect(received).toStrictEqual({ artifact });
	});
});

/**
 * A State port where another writer adds a resource right after the first
 * successful write.
 *
 * @param store - The fenced store both writers share.
 * @param other - The resource the other writer adds.
 * @returns The port the pass writes through.
 */
function intrudedAfterFirstWrite(
	store: ReturnType<typeof mutableFencedStateStore>,
	other: ResourceCurrentState,
): StatePort {
	let isIntruded = false;
	return {
		read: store.port.read,
		async write(state, expected) {
			const written = await store.port.write(state, expected);
			if (!isIntruded && written.success) {
				isIntruded = true;
				store.replace({ ...store.state, resources: [...store.state.resources, other] });
			}

			return written;
		},
	};
}

describe("applyAndPersistAsync retiring a universe", () => {
	const universe = universeCurrent();

	function retiringRegistry(): DriverRegistry {
		return {
			...gamePassRegistry({}),
			gamePass: {
				async create() {
					throw new Error("Unexpected create in this fixture");
				},
				async retire() {
					return { err: new OpenCloudError("retire vip-pass: 403"), success: false };
				},
			},
			universe: {
				async create() {
					throw new Error("Unexpected create in this fixture");
				},
				async retire() {
					return { data: undefined, success: true };
				},
			},
		};
	}

	it("should drop the retired universe when only a retirement of another Kind fails", async ({
		expect,
	}) => {
		expect.assertions(1);

		const pass = await applyAndPersistAsync({
			environment: "production",
			ops: [
				{ key: universe.key, current: universe, type: "retire" },
				{ key: vip.key, current: vip, type: "retire" },
			],
			priorResources: [vip, universe],
			progress: recordingProgress().port,
			registry: retiringRegistry(),
			statePort: inMemoryStatePort().port,
		});

		expect(pass.merged.resources).toStrictEqual([vip]);
	});
});

const STATE_ERROR = { file: "state.json", kind: "stateError" as const, reason: "EACCES" };
const READ_VERSION: StateVersion = { kind: "present", token: "read" };

describe("applyAndPersistAsync recording creates", () => {
	const { placeId: _placeId, ...provisioned } = placeDesired({
		key: asResourceKey("lobby"),
		displayName: "Lobby",
	});
	const created = placeCurrent({ key: asResourceKey("lobby"), displayName: undefined });

	function recordingPort({
		refuseRead = false,
		refuseWrites = 0,
	}: { readonly refuseRead?: boolean; readonly refuseWrites?: number } = {}): {
		readonly fenced: Array<StateVersion | undefined>;
		readonly port: StatePort;
		readonly written: Array<BedrockState>;
	} {
		const fenced: Array<StateVersion | undefined> = [];
		const written: Array<BedrockState> = [];
		return {
			fenced,
			port: {
				async read() {
					const [state] = written.slice(-1);
					return refuseRead || state === undefined
						? { err: STATE_ERROR, success: false }
						: {
								data: {
									state,
									version: { kind: "present", token: `after-${written.length}` },
								},
								success: true,
							};
				},
				async write(state, expected) {
					fenced.push(expected);
					written.push(state);
					return written.length <= refuseWrites
						? { err: STATE_ERROR, success: false }
						: { data: undefined, success: true };
				},
			},
			written,
		};
	}

	function recordingRegistry(outcome: "fails" | "succeeds"): DriverRegistry {
		return {
			...gamePassRegistry({}),
			place: {
				async create(_desired, context) {
					await context?.onCreated?.(created);
					return outcome === "succeeds"
						? { data: placeCurrent({ key: asResourceKey("lobby") }), success: true }
						: { err: new OpenCloudError("later step failed"), success: false };
				},
				async retire() {
					throw new Error("Unexpected retirement in this fixture");
				},
			},
		};
	}

	async function passAsync(
		port: StatePort,
		{
			outcome = "succeeds",
			...inputs
		}: Partial<Parameters<typeof applyAndPersistAsync>[0]> & {
			readonly outcome?: "fails" | "succeeds";
		} = {},
	): ReturnType<typeof applyAndPersistAsync> {
		return applyAndPersistAsync({
			environment: "production",
			expectedVersion: READ_VERSION,
			ops: [{ key: provisioned.key, desired: provisioned, type: "create" }],
			priorResources: [vip],
			progress: recordingProgress().port,
			registry: recordingRegistry(outcome),
			statePort: port,
			...inputs,
		});
	}

	it("should write the created place over the prior resources before the pass ends, claiming no codegen fingerprint", async ({
		expect,
	}) => {
		expect.assertions(2);

		const { port, written } = recordingPort();

		await passAsync(port, {
			codegenHash: asSha256Hex("a".repeat(64)),
			pendingRebuild: () => new Set([asResourceKey("lobby")]),
		});

		expect(written).toHaveLength(2);
		expect(written[0]).toStrictEqual({
			environment: "production",
			pendingRebuild: new Set(["lobby"]),
			resources: [vip, created],
			version: 1,
		});
	});

	it("should fence the pass's write against the version read after the create's write", async ({
		expect,
	}) => {
		expect.assertions(1);

		const { fenced, port } = recordingPort();

		await passAsync(port);

		expect(fenced).toStrictEqual([READ_VERSION, { kind: "present", token: "after-1" }]);
	});

	it("should keep the version the pass read when another writer changed State after the create's write", async ({
		expect,
	}) => {
		expect.assertions(3);

		const other = gamePassCurrent({ key: asResourceKey("other-writer") });
		const store = mutableFencedStateStore({
			environment: "production",
			resources: [vip],
			version: 1,
		});
		const port = intrudedAfterFirstWrite(store, other);

		const pass = await passAsync(port, { expectedVersion: { kind: "present", token: "1" } });

		expect(pass.written).toMatchObject({ err: { kind: "stateConflict" }, success: false });
		expect(store.state.resources).toContain(other);
		expect(store.state.resources).toContainEqual(created);
	});

	it.for([
		["the create's write fails", { refuseWrites: 1 }],
		["the read after it fails", { refuseRead: true }],
	] as const)(
		"should keep the version the pass read when %s",
		async ([, options], { expect }) => {
			expect.assertions(1);

			const { fenced, port } = recordingPort(options);

			await passAsync(port);

			expect(fenced[1]).toStrictEqual(READ_VERSION);
		},
	);

	it("should keep the created place in the pass's write when a later step of the create fails", async ({
		expect,
	}) => {
		expect.assertions(2);

		const { port, written } = recordingPort();

		const pass = await passAsync(port, { outcome: "fails" });

		expect(pass.applied.success).toBeFalse();
		expect(written[1]!.resources).toStrictEqual([vip, created]);
	});

	it("should give no create hook to a place create that names its placeId", async ({
		expect,
	}) => {
		expect.assertions(1);

		const contexts: Array<ResourceApplyContext | undefined> = [];
		const adopted = placeDesired();

		await passAsync(recordingPort().port, {
			ops: [
				{ key: adopted.key, desired: adopted, type: "create" },
				{
					key: created.key,
					changedFields: ["displayName"],
					current: created,
					desired: provisioned,
					type: "update",
				},
			],
			registry: {
				...gamePassRegistry({}),
				place: {
					async create(desired, context) {
						contexts.push(context);
						return { data: placeCurrent({ key: desired.key }), success: true };
					},
					async retire() {
						throw new Error("Unexpected retirement in this fixture");
					},
					// eslint-disable-next-line better-max-params/better-max-params -- signature is fixed by the ResourceDriver.update port contract (current, desired, context).
					async update(_current, desired, context) {
						contexts.push(context);
						return { data: placeCurrent({ key: desired.key }), success: true };
					},
				},
			},
		});

		expect(contexts).toStrictEqual([undefined, undefined]);
	});
});
