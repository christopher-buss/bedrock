import type { ResourceCurrentState } from "../core/resources.ts";
import type { BedrockState, StateVersion } from "../core/state.ts";
import type { StatePort } from "../ports/state-port.ts";

/** What {@link recordCreates} hands the pass. */
export interface CreateRecorder {
	/** The apply hook each create calls once the item exists on Roblox. */
	readonly onCreated: (created: ResourceCurrentState) => Promise<void>;
	/** Every create recorded so far, in the order the creates finished. */
	readonly recorded: ReadonlyArray<ResourceCurrentState>;
	/** The version the pass's next write is fenced against. */
	readonly version: () => StateVersion | undefined;
}

/**
 * Write **State** after each create, one write at a time, so a new Roblox ID
 * survives a later failure in the same Driver call, an Interrupt, or a crash
 * before the pass's own write. Each write is fenced against the version the
 * previous one left, which a read after the write supplies. A write that
 * fails leaves the version as it was; the pass's own write then carries the
 * create.
 *
 * @param inputs - The Environment, the version the pass read, the snapshot
 *   to write for the creates recorded so far, and the State port.
 * @returns The apply hook, the recorded creates, and the next version.
 */
export function recordCreates({
	environment,
	expectedVersion,
	snapshot,
	statePort,
}: {
	readonly environment: string;
	readonly expectedVersion: StateVersion | undefined;
	readonly snapshot: (recorded: ReadonlyArray<ResourceCurrentState>) => BedrockState;
	readonly statePort: StatePort;
}): CreateRecorder {
	const recorded: Array<ResourceCurrentState> = [];
	let version = expectedVersion;
	let queue = Promise.resolve();
	async function writeAsync(): Promise<void> {
		const written = await statePort.write(snapshot([...recorded]), version);
		if (!written.success) {
			return;
		}

		const reread = await statePort.read(environment);
		if (reread.success) {
			({ version } = reread.data);
		}
	}

	return {
		onCreated: async (created) => {
			recorded.push(created);
			queue = queue.then(writeAsync);
			await queue;
		},
		recorded,
		version: () => version,
	};
}
