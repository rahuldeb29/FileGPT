import type { Outcome } from "./assistant";

/** Keep only the last committed stage. Never offer bytes from a failed worker. */
export class WorkflowFailure extends Error {
  constructor(
    message: string,
    readonly outputs: File[],
    /** The whole workspace after that stage, so the person can continue from it. */
    readonly outcome?: Outcome,
    /** The work succeeded but a limit the person set was not met. */
    readonly missed?: { readonly targetKB: number; readonly bytes: number },
  ) {
    super(message);
  }
}
