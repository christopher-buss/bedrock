import { watchInterrupt } from "./interrupt.ts";

/**
 * The **Interrupt** watch of one run, from the moment it takes the lock.
 */
export interface RunInterrupt {
	/** Marks the start of Apply: from then on, Apply handles the Interrupt. */
	readonly beginApply: () => void;
	/** Stops the watch's timer and listeners. */
	readonly dispose: () => void;
	/** Aborts when the grace period ends; reads pass it to requests. */
	readonly requests: AbortSignal;
	/** Whether the Interrupt came before Apply started. */
	readonly stoppedBeforeApply: () => boolean;
}

/**
 * Watch `signal` for an **Interrupt** from the moment a run takes the lock.
 *
 * @param signal - Aborts to start the Interrupt; `undefined` for a run that
 *   cannot be interrupted.
 * @param graceEnd - Aborts to end the grace period at once.
 * @returns The run's watch, or `undefined` without a signal.
 */
export function watchRunInterrupt(
	signal: AbortSignal | undefined,
	graceEnd: AbortSignal | undefined,
): RunInterrupt | undefined {
	if (signal === undefined) {
		return undefined;
	}

	const watch = watchInterrupt(signal, graceEnd);
	let isApplying = false;
	return {
		beginApply: () => {
			isApplying = true;
		},
		dispose: watch.dispose,
		requests: watch.requests,
		stoppedBeforeApply: () => signal.aborted && !isApplying,
	};
}
