import type { RequestOptions } from "@bedrock-rbx/ocale";

import type { ResourceApplyContext, ResourceReadContext } from "../ports/resource-driver.ts";

/**
 * Time limit of one create request. The SDK sets no default limit on a
 * multipart body, so a stalled create could otherwise wait until CI stops
 * the job. A create that runs out of time is an ambiguous result and goes to
 * create recovery.
 */
const CREATE_TIMEOUT_MS = 120_000;

/**
 * Build the request options for one non-create call of an apply, or for
 * one read. The SDK keeps its own time limit.
 *
 * @param context - The apply context of the Operation, or the read
 *   context of the read, if any.
 * @returns The Interrupt signal when present, otherwise `undefined`.
 */
export function applyRequestOptions(
	context: ResourceReadContext | undefined,
): RequestOptions | undefined {
	return context?.signal === undefined ? undefined : { signal: context.signal };
}

/**
 * Build the request options for one create call.
 *
 * @param context - The apply context of the create, if any.
 * @returns The create time limit, and the Interrupt signal when present.
 */
export function createRequestOptions(context: ResourceApplyContext | undefined): RequestOptions {
	return { timeout: CREATE_TIMEOUT_MS, ...applyRequestOptions(context) };
}
