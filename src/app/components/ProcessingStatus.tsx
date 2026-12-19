/** Supply a fraction only for measurable work. A missing value keeps progress indeterminate. */
export function ProcessingStatus({
  label,
  onCancel,
  fraction,
}: {
  label: string;
  onCancel?: () => void;
  fraction?: number;
}) {
  const value =
    fraction !== undefined && Number.isFinite(fraction)
      ? Math.max(0, Math.min(1, fraction))
      : undefined;
  return (
    <div className="job-progress" data-testid="progress">
      <div className="flex items-center gap-3">
        <span
          className="min-w-0 flex-1 wrap-anywhere font-medium"
          role="status"
        >
          {label}
        </span>
        {value !== undefined && (
          <span className="text-muted tabular-nums">
            {Math.round(value * 100)}%
          </span>
        )}
        {onCancel && (
          <button
            type="button"
            className="mac-btn min-h-10 px-3"
            data-testid="cancel"
            onClick={onCancel}
          >
            Cancel
          </button>
        )}
      </div>
      <progress aria-label={label} max={1} value={value} />
    </div>
  );
}
