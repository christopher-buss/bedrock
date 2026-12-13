import { PermissionError } from "@bedrock-rbx/ocale";

import { safeStringify } from "../core/error-chain.ts";
import type { DeployError } from "../shell/deploy.ts";
import {
	configErrorMessage,
	type ConfigFailure,
	isConfigFailure,
} from "./config-error-messages.ts";
import { permissionDetail } from "./failure-detail.ts";
import { unconfirmedCreatesDetail } from "./unconfirmed-paid-creates.ts";

/** A failure reported before any Operation. */
export type PreflightFailure =
	| ConfigFailure
	| Extract<
			DeployError,
			{
				kind:
					| "createKeyRejected"
					| "liveCheckFailed"
					| "outOfBandEdits"
					| "unconfirmedPaidCreates"
					| "universeOwnerMismatch";
			}
	  >;

/**
 * Classify errors reported before any operation.
 * @param err - Deployment failure.
 * @returns Whether the preflight renderer handles the failure.
 */
export function isPreflightFailure(err: DeployError): err is PreflightFailure {
	return (
		isConfigFailure(err) ||
		err.kind === "createKeyRejected" ||
		err.kind === "liveCheckFailed" ||
		err.kind === "outOfBandEdits" ||
		err.kind === "unconfirmedPaidCreates" ||
		err.kind === "universeOwnerMismatch"
	);
}

/**
 * Describe a preflight refusal, including every audited field and value.
 * @param err - The failure to describe.
 * @returns A diagnostic line.
 */
export function preflightErrorMessage(err: PreflightFailure): string {
	if (err.kind === "createKeyRejected") {
		return `the API key cannot create places; refusing before any operation: ${permissionDetail(err.cause)}`;
	}

	if (err.kind === "liveCheckFailed") {
		const { cause } = err;
		const detail = cause instanceof PermissionError ? permissionDetail(cause) : cause.message;
		return `live check failed for ${err.resourceKind}: ${detail}`;
	}

	if (err.kind === "outOfBandEdits") {
		return `out-of-band edits detected; refusing before any operation: ${err.edits
			.map((edit) => {
				return `${edit.kind}:${edit.key} (${edit.fields
					.map(({ current, field, live }) => {
						return `${field}: ${safeStringify(current)} -> ${safeStringify(live)}`;
					})
					.join(", ")})`;
			})
			.join("; ")}`;
	}

	if (err.kind === "unconfirmedPaidCreates") {
		return `deploy refused: ${unconfirmedCreatesDetail(err.creates)}`;
	}

	if (err.kind === "universeOwnerMismatch") {
		const { declaredGroupId, liveOwner, universeId } = err;
		return `universe ${universeId} is owned by ${liveOwner.kind} ${liveOwner.id}, but config declares groupId ${declaredGroupId}; refusing before any operation`;
	}

	return configErrorMessage(err);
}
