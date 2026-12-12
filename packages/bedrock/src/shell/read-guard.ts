import { type OpenCloudError, RequestAbortedError, type Result } from "@bedrock-rbx/ocale";

import type { ResourceKind } from "../core/resources.ts";
import type {
	DriverRegistry,
	ResourceDriver,
	ResourceReadContext,
} from "../ports/resource-driver.ts";
import type { RunInterrupt } from "./run-interrupt.ts";

type Reply<T> = Promise<Result<T, OpenCloudError>>;

/**
 * Give each read and check of `driver` the run's request signal, and refuse
 * to send one once an **Interrupt** came before Apply. A method the Driver
 * lacks stays absent.
 *
 * @template K - Kind of the Driver.
 * @param driver - The Driver whose reads to wrap.
 * @param interrupt - The run's Interrupt watch; `undefined` keeps `driver`.
 * @returns The wrapped Driver.
 */
export function guardReads<K extends ResourceKind>(
	driver: ResourceDriver<K>,
	interrupt: RunInterrupt | undefined,
): ResourceDriver<K> {
	if (interrupt === undefined) {
		return driver;
	}

	return { ...driver, ...wrappedChecks(driver, interrupt), ...wrappedReads(driver, interrupt) };
}

/**
 * Wrap every Driver of `registry` with {@link guardReads}.
 *
 * @param registry - The Drivers of the run.
 * @param interrupt - The run's Interrupt watch.
 * @returns The wrapped Drivers.
 */
export function guardRegistry(
	registry: DriverRegistry,
	interrupt: RunInterrupt | undefined,
): DriverRegistry {
	return {
		badge: guardReads(registry.badge, interrupt),
		developerProduct: guardReads(registry.developerProduct, interrupt),
		gamePass: guardReads(registry.gamePass, interrupt),
		place: guardReads(registry.place, interrupt),
		universe: guardReads(registry.universe, interrupt),
	};
}

async function guardAsync<T>(interrupt: RunInterrupt, send: () => Reply<T>): Reply<T> {
	if (interrupt.stoppedBeforeApply()) {
		return {
			err: new RequestAbortedError("Interrupted before the request was sent"),
			success: false,
		};
	}

	return send();
}

function withoutArgument<T>(
	interrupt: RunInterrupt,
	method: (context?: ResourceReadContext) => Reply<T>,
): () => Reply<T> {
	return async () => guardAsync(interrupt, async () => method({ signal: interrupt.requests }));
}

function wrappedChecks<K extends ResourceKind>(
	driver: ResourceDriver<K>,
	interrupt: RunInterrupt,
): Pick<ResourceDriver<K>, "list" | "probeCreate" | "readCreateCapacity" | "readCreatePrice"> {
	return {
		...(driver.list === undefined
			? {}
			: { list: withoutArgument(interrupt, driver.list.bind(driver)) }),
		...(driver.probeCreate === undefined
			? {}
			: { probeCreate: withoutArgument(interrupt, driver.probeCreate.bind(driver)) }),
		...(driver.readCreateCapacity === undefined
			? {}
			: {
					readCreateCapacity: withoutArgument(
						interrupt,
						driver.readCreateCapacity.bind(driver),
					),
				}),
		...(driver.readCreatePrice === undefined
			? {}
			: { readCreatePrice: withoutArgument(interrupt, driver.readCreatePrice.bind(driver)) }),
	};
}

function withArgument<A, T>(
	interrupt: RunInterrupt,
	method: (argument: A, context?: ResourceReadContext) => Reply<T>,
): (argument: A) => Reply<T> {
	return async (argument) => {
		return guardAsync(interrupt, async () => method(argument, { signal: interrupt.requests }));
	};
}

function wrappedReads<K extends ResourceKind>(
	driver: ResourceDriver<K>,
	interrupt: RunInterrupt,
): Pick<ResourceDriver<K>, "read" | "readIcon" | "readOwner"> {
	return {
		...(driver.read === undefined
			? {}
			: { read: withArgument(interrupt, driver.read.bind(driver)) }),
		...(driver.readIcon === undefined
			? {}
			: { readIcon: withArgument(interrupt, driver.readIcon.bind(driver)) }),
		...(driver.readOwner === undefined
			? {}
			: { readOwner: withArgument(interrupt, driver.readOwner.bind(driver)) }),
	};
}
