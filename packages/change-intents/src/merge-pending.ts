import type { ReconcileState } from "./reconcile.ts";

/** GitHub is still computing the candidate for the observed PR refs. */
export class MergePendingError extends Error {}

/**
 * Accept a test merge only when it joins the expected base and the PR head.
 * The PR's own `base.sha` only moves when the PR is pushed, while GitHub
 * rebuilds the test merge on the base branch tip, so callers pass the live tip.
 * A caller pinned to a merge it already checked out passes no base and accepts
 * that merge's own first parent.
 * @param parents - Parents of the test merge commit.
 * @param refs - Expected base (omit to accept the merge's own) and PR head.
 * @returns The verified base and head parents.
 * @throws {MergePendingError} When the merge was built from other refs.
 */
export function freshMergeParents(
	parents: Array<string>,
	refs: { base: string | undefined; head: string },
): [string, string] {
	const [base, head] = parents;
	if (
		base === undefined ||
		head !== refs.head ||
		parents.length !== 2 ||
		(refs.base !== undefined && base !== refs.base)
	) {
		throw new MergePendingError("GitHub test merge is stale");
	}

	return [base, head];
}

/**
 * Poll only transient test-merge readiness, preserving every fatal failure.
 * @param read - Reader that recaptures PR refs on each attempt.
 * @returns A ready immutable PR snapshot.
 * @rejects When readiness stays pending or any fatal read fails.
 */
export async function readReadyMergeAsync(
	read: () => Promise<ReconcileState>,
): Promise<ReconcileState> {
	for (let attempt = 0; ; attempt += 1) {
		try {
			return await read();
		} catch (err) {
			if (!(err instanceof MergePendingError) || attempt >= 2) {
				throw err;
			}

			await new Promise<void>((resolve) => {
				setTimeout(resolve, 1000);
			});
		}
	}
}
