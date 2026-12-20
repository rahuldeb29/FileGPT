/** The one set of states every operation goes through, whichever tool or speed started it. */
export const PHASES = {
  understanding: "Understanding request",
  preparing: "Preparing files",
  processing: "Processing",
  validating: "Validating output",
  completed: "Completed",
  attention: "Needs attention",
  cancelled: "Cancelled",
  failed: "Failed",
} as const;
export type Phase = keyof typeof PHASES;
export const running = (phase: Phase) =>
  ["understanding", "preparing", "processing", "validating"].includes(phase);

export interface Job {
  readonly phase: Phase;
  readonly request: string;
  /** From the validated plan. `done` is set only after the step's files exist. */
  readonly steps: readonly {
    readonly label: string;
    readonly done: boolean;
    /** It ran and produced a file, but not within the limit that was asked for. */
    readonly missed?: boolean;
  }[];
  /** What the engine reports right now. */
  readonly detail?: string;
  readonly notes?: readonly string[];
}
export const started = (request: string): Job => ({
  phase: "understanding",
  request,
  steps: [],
});
