import { formatBytes } from "@/core/limits";

/** All measurements are from the original file and the validated output. */
export function SizeComparison({
  original,
  output,
  target,
  onRetry,
  sizeId = "result-size",
}: {
  original: number;
  output: number;
  target?: number;
  onRetry?: () => void;
  sizeId?: string;
}) {
  const largest = Math.max(1, original, output);
  const change = original
    ? Math.round(((original - output) / original) * 1000) / 10
    : 0;
  const missed = target !== undefined && output > target;
  return (
    <section
      className="space-y-3 rounded-xl bg-paper p-4 text-sm tabular-nums"
      data-testid="compression-summary"
      data-original-bytes={original}
      data-output-bytes={output}
      aria-label="Size comparison"
    >
      {[original, output].map((bytes, index) => (
        <div key={index}>
          <div className="mb-1 flex items-center justify-between gap-2">
            <span className="text-muted">{index ? "Result" : "Original"}</span>
            <strong
              data-testid={index ? sizeId : undefined}
              title={bytes + " bytes"}
            >
              {formatBytes(bytes)}
            </strong>
          </div>
          <div
            className="h-1.5 overflow-hidden rounded-full bg-paper-deep"
            aria-hidden
          >
            <div
              className={
                index
                  ? "h-full rounded-full bg-ember"
                  : "h-full rounded-full bg-muted/60"
              }
              style={{ width: (100 * bytes) / largest + "%" }}
            />
          </div>
        </div>
      ))}
      <div className="flex flex-wrap justify-between gap-2">
        <span className={change > 0 ? "font-semibold text-ok" : "text-muted"}>
          {output === original
            ? "Same size"
            : (change ? Math.abs(change) + "%" : "Under 0.1%") +
              (output < original ? " smaller" : " larger")}
        </span>
        {target !== undefined && <span>Target {formatBytes(target)}</span>}
      </div>
      {missed && (
        <div
          role="status"
          className="rounded-lg bg-warn-soft p-3 text-warn"
          data-testid="target-miss"
          data-over-bytes={output - target}
        >
          <p>
            <strong>
              {(output - target).toLocaleString()} bytes above target.
            </strong>{" "}
            The smallest valid file from this run is {formatBytes(output)}. Your
            original is safe.
          </p>
          <p className="mt-1">
            Download it below or try a limit of at least{" "}
            {Math.ceil(output / 1024)} KB.
          </p>
          {onRetry && (
            <button
              className="mt-1 min-h-10 font-semibold underline underline-offset-4"
              type="button"
              data-testid="retry-compression"
              onClick={onRetry}
            >
              Retry with different settings
            </button>
          )}
        </div>
      )}
    </section>
  );
}
