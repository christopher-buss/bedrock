import {
	ApiError,
	type OpenCloudError,
	RequestAbortedError,
	type Result,
} from "@bedrock-rbx/ocale";

import { assert, describe, it, type TestContext, vi } from "vitest";

import { environmentFrom } from "#tests/helpers/environment";
import { fakeStateLock } from "#tests/helpers/state-lock";
import type { ResourceKind } from "../core/resources.ts";
import type { Config } from "../core/schema.ts";
import type { BedrockState } from "../core/state.ts";
import type {
	DriverRegistry,
	ResourceDriver,
	ResourceReadContext,
} from "../ports/resource-driver.ts";
import type { StatePort } from "../ports/state-port.ts";
import { deploy, type DeployOptions } from "./deploy.ts";
import { INTERRUPT_GRACE_MS } from "./interrupt.ts";

const UNIVERSE_ID = "1234567890";

/**
 * A read that waits until its request signal aborts, then fails as an
 * aborted request would.
 */
interface WaitingRead {
	/** Sends the read with the run's read context. */
	readonly send: (context?: ResourceReadContext) => Promise<Result<never, OpenCloudError>>;
	/** Resolves with the request signal once the read started. */
	readonly started: Promise<AbortSignal>;
}

interface InterruptedRun {
	/** Whether the read's request signal aborted when the grace ended. */
	readonly abortedAtGraceEnd: boolean;
	/** Whether the read's request signal aborted before the grace ended. */
	readonly abortedEarly: boolean;
	readonly released: ReadonlyArray<string>;
	readonly result: Awaited<ReturnType<typeof deploy>>;
	readonly writes: ReadonlyArray<BedrockState>;
}

function trap<K extends ResourceKind>(sent: Array<string>, kind: K): ResourceDriver<K> {
	return {
		async create() {
			sent.push(`${kind}.create`);
			throw new Error(`Unexpected ${kind} create`);
		},
		async retire() {
			throw new Error(`Unexpected ${kind} retire`);
		},
	};
}

function trapRegistry(sent: Array<string>): DriverRegistry {
	return {
		badge: trap(sent, "badge"),
		developerProduct: trap(sent, "developerProduct"),
		gamePass: trap(sent, "gamePass"),
		place: trap(sent, "place"),
		universe: trap(sent, "universe"),
	};
}

function waitingRead(): WaitingRead {
	const started = Promise.withResolvers<AbortSignal>();
	return {
		send: async (context) => {
			const signal = context!.signal!;
			started.resolve(signal);
			const aborted = Promise.withResolvers<void>();
			signal.addEventListener("abort", () => {
				aborted.resolve();
			});
			await aborted.promise;
			return { err: new RequestAbortedError("aborted"), success: false };
		},
		started: started.promise,
	};
}

function recordingStatePort(writes: Array<BedrockState>, refuseWrite: boolean): StatePort {
	return {
		async read() {
			return { data: {}, success: true };
		},
		async write(state) {
			writes.push(state);
			return refuseWrite
				? {
						err: {
							file: "state/production.json",
							kind: "stateAccessDenied",
							reason: "the credential was refused",
						},
						success: false,
					}
				: { data: undefined, success: true };
		},
	};
}

function useFakeTimers(onTestFinished: TestContext["onTestFinished"]): void {
	vi.useFakeTimers();
	onTestFinished(() => {
		vi.useRealTimers();
	});
}

/**
 * Deploy until `read` starts, start an Interrupt, and let the grace run
 * out.
 *
 * @param options - The deploy's config and Drivers.
 * @param read - The read the Interrupt comes during.
 * @returns What the read saw, the deploy result, and what the run wrote and
 *   released.
 */
async function interruptDuringAsync(
	{
		refuseWrite = false,
		...deployOptions
	}: Pick<DeployOptions, "config" | "registry"> & {
		readonly refuseWrite?: boolean;
	},
	read: WaitingRead,
): Promise<InterruptedRun> {
	const controller = new AbortController();
	const lock = fakeStateLock();
	const writes: Array<BedrockState> = [];
	const run = deploy({
		...deployOptions,
		environment: "production",
		getEnv: environmentFrom({}),
		progress: { emit: () => {} },
		readFile: async () => new Uint8Array(),
		signal: controller.signal,
		stateLockPort: lock.port,
		statePort: recordingStatePort(writes, refuseWrite),
	});
	const signal = await read.started;
	controller.abort();
	await vi.advanceTimersByTimeAsync(INTERRUPT_GRACE_MS - 1);
	const abortedEarly = signal.aborted;
	await vi.advanceTimersByTimeAsync(1);
	const result = await run;
	return {
		abortedAtGraceEnd: signal.aborted,
		abortedEarly,
		released: lock.released,
		result,
		writes,
	};
}

const INTERRUPTED = { err: { kind: "interrupted" }, success: false };

describe("an Interrupt before Apply", () => {
	it("should abort a live check read at the end of the grace and start no other read", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(5);

		useFakeTimers(onTestFinished);
		const sent: Array<string> = [];
		const read = waitingRead();
		const registry = trapRegistry(sent);
		const config: Config = {
			environments: { production: {} },
			passes: { vip: { name: "VIP", description: "", price: 100 } },
		};

		const run = await interruptDuringAsync(
			{
				config,
				registry: {
					...registry,
					developerProduct: {
						...registry.developerProduct,
						async list() {
							sent.push("developerProduct.list");
							return { data: new Map(), success: true };
						},
					},
					gamePass: { ...registry.gamePass, list: read.send },
				},
			},
			read,
		);

		expect([run.abortedEarly, run.abortedAtGraceEnd]).toStrictEqual([false, true]);
		expect(run.result).toStrictEqual(INTERRUPTED);
		expect(sent).toStrictEqual([]);
		expect(run.writes).toStrictEqual([]);
		expect(run.released).toStrictEqual(["production"]);
	});

	it("should abort the universe owner read at the end of the grace and start no other read", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(5);

		useFakeTimers(onTestFinished);
		const sent: Array<string> = [];
		const read = waitingRead();
		const registry = trapRegistry(sent);
		const config: Config = {
			environments: { production: {} },
			universe: { groupId: "42", universeId: UNIVERSE_ID },
		};

		const run = await interruptDuringAsync(
			{
				config,
				registry: {
					...registry,
					universe: {
						...registry.universe,
						async read() {
							sent.push("universe.read");
							return { data: undefined, success: true };
						},
						readOwner: async (_universeId, context) => read.send(context),
					},
				},
			},
			read,
		);

		expect([run.abortedEarly, run.abortedAtGraceEnd]).toStrictEqual([false, true]);
		expect(run.result).toStrictEqual(INTERRUPTED);
		expect(sent).toStrictEqual([]);
		expect(run.writes).toStrictEqual([]);
		expect(run.released).toStrictEqual(["production"]);
	});

	it("should abort the place key probe at the end of the grace and create no place", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(5);

		useFakeTimers(onTestFinished);
		const sent: Array<string> = [];
		const read = waitingRead();
		const registry = trapRegistry(sent);
		const config: Config = {
			environments: { production: {} },
			places: { lobby: { displayName: "Lobby" } },
		};

		const run = await interruptDuringAsync(
			{
				config,
				registry: { ...registry, place: { ...registry.place, probeCreate: read.send } },
			},
			read,
		);

		expect([run.abortedEarly, run.abortedAtGraceEnd]).toStrictEqual([false, true]);
		expect(run.result).toStrictEqual(INTERRUPTED);
		expect(sent).toStrictEqual([]);
		expect(run.writes).toStrictEqual([]);
		expect(run.released).toStrictEqual(["production"]);
	});

	it("should abort the universe key probe at the end of the grace and create no universe", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(5);

		useFakeTimers(onTestFinished);
		const sent: Array<string> = [];
		const read = waitingRead();
		const registry = trapRegistry(sent);
		const config: Config = {
			environments: { production: {} },
			places: { start: { displayName: "Start" } },
			universe: { startPlace: "start" },
		};

		const run = await interruptDuringAsync(
			{
				config,
				registry: {
					...registry,
					universe: {
						...registry.universe,
						async createUniverse() {
							sent.push("universe.createUniverse");
							throw new Error("Unexpected universe create");
						},
						probeCreate: read.send,
					},
				},
			},
			read,
		);

		expect([run.abortedEarly, run.abortedAtGraceEnd]).toStrictEqual([false, true]);
		expect(run.result).toStrictEqual(INTERRUPTED);
		expect(sent).toStrictEqual([]);
		expect(run.writes).toStrictEqual([]);
		expect(run.released).toStrictEqual(["production"]);
	});

	describe("during the universe create", () => {
		function provisioning(read: WaitingRead): Pick<DeployOptions, "config" | "registry"> {
			const registry = trapRegistry([]);
			return {
				config: {
					environments: { production: {} },
					places: { start: { displayName: "Start" } },
					universe: { startPlace: "start" },
				},
				registry: {
					...registry,
					universe: {
						...registry.universe,
						createUniverse: async (_input, context) => read.send(context),
						probeCreate: async () => {
							return {
								err: new ApiError("Invalid Template Place Id", { statusCode: 400 }),
								success: false,
							};
						},
					},
				},
			};
		}

		it("should give the create the grace and hold the universe it may have made", async ({
			expect,
			onTestFinished,
		}) => {
			expect.assertions(4);

			useFakeTimers(onTestFinished);
			const read = waitingRead();

			const run = await interruptDuringAsync(provisioning(read), read);

			assert(!run.result.success);

			expect([run.abortedEarly, run.abortedAtGraceEnd]).toStrictEqual([false, true]);
			expect(run.result.err.kind).toBe("unconfirmedPaidCreates");
			expect(run.writes.map((state) => state.unconfirmedPaidCreates!.length)).toStrictEqual([
				1,
			]);
			expect(run.released).toStrictEqual(["production"]);
		});

		it("should keep the failed State write of the held universe", async ({
			expect,
			onTestFinished,
		}) => {
			expect.assertions(2);

			useFakeTimers(onTestFinished);
			const read = waitingRead();

			const run = await interruptDuringAsync(
				{ ...provisioning(read), refuseWrite: true },
				read,
			);

			assert(!run.result.success);

			expect(run.result.err.kind).toBe("stateWriteFailed");
			expect(run.released).toStrictEqual(["production"]);
		});
	});
});
