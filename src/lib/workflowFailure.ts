/** Keep only the last committed stage. Never offer bytes from a failed worker. */
export class WorkflowFailure extends Error {
  constructor(
    message: string,
    readonly outputs: File[],
  ) {
    super(message);
  }
}
