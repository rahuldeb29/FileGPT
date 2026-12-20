import { PHASES, running, type Job } from "@/core/lifecycle";
import { formatBytes } from "@/core/limits";
import { download } from "@/lib/download";
import { DownloadIcon } from "./icons";

export interface ResultFile {
  readonly id: string;
  readonly file: File;
  /** Size of the version this one replaced. */
  readonly before?: number;
}

/**
 * The current request and what it produced. Steps come from the validated plan, details from the
 * engine, and sizes from the finished files.
 */
export function JobCard({
  job,
  results = [],
  actions,
}: {
  job?: Job;
  results?: readonly ResultFile[];
  actions?: React.ReactNode;
}) {
  const busy = !!job && running(job.phase);
  const current = busy ? job.steps.findIndex((s) => !s.done) : -1;
  return (
    <section
      className="job-card"
      data-phase={job?.phase ?? "completed"}
      data-testid="job"
      aria-label="Current request"
    >
      {job && (
        <header>
          <i aria-hidden />
          <strong role="status">{PHASES[job.phase]}</strong>
          <span title={job.request}>{job.request}</span>
        </header>
      )}
      {!!job?.steps.length && (
        <ol>
          {job.steps.map((step, i) => (
            <li
              key={i}
              data-done={step.done}
              data-missed={step.missed}
              aria-current={i === current ? "step" : undefined}
            >
              {step.label}
              {i === current && job.detail && <small>{job.detail}</small>}
            </li>
          ))}
        </ol>
      )}
      {/* No percentage: engines report what they are doing, not how much is left. */}
      {busy && (
        <div className="job-progress" data-testid="progress">
          <progress aria-label={PHASES[job.phase]} />
        </div>
      )}
      {!busy && !!job?.notes?.length && (
        <ul className="job-notes">
          {job.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      {!busy && results.length > 0 && (
        <div className="job-results">
          {results.map(({ id, file, before }) => (
            <button
              type="button"
              key={id}
              data-testid="assistant-download"
              aria-label={`Download ${file.name}, ${formatBytes(file.size)}`}
              onClick={() => download(file)}
            >
              <DownloadIcon size={17} />
              <span>Download {file.name}</span>
              <small>
                {before !== undefined && before !== file.size && (
                  <>
                    <s>{formatBytes(before)}</s>{" "}
                  </>
                )}
                {formatBytes(file.size)}
              </small>
            </button>
          ))}
        </div>
      )}
      {!busy && actions && <footer>{actions}</footer>}
    </section>
  );
}
