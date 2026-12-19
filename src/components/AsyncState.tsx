interface AsyncStateProps {
  loading?: boolean;
  loadingText?: string;
  error?: string | null;
  onRetry?: () => void;
  empty?: boolean;
  emptyTitle?: string;
  emptyText?: string;
  offline?: boolean;
}

export function AsyncState({
  loading,
  loadingText = 'Loading…',
  error,
  onRetry,
  empty,
  emptyTitle = 'Nothing to show yet',
  emptyText,
  offline,
}: AsyncStateProps) {
  if (loading) {
    return (
      <div className="notice-strip" role="status" aria-live="polite">
        {loadingText}
      </div>
    );
  }
  if (error) {
    return (
      <div className="notice-strip notice-error" role="alert">
        <span>{error}</span>
        {onRetry && (
          <button type="button" className="btn btn-sm btn-secondary" onClick={onRetry}>
            Retry
          </button>
        )}
      </div>
    );
  }
  if (offline) {
    return (
      <div className="notice-strip notice-offline" role="status">
        Offline — cached or unavailable data may be shown.
      </div>
    );
  }
  if (empty) {
    return (
      <div className="panel" role="status">
        <h3 className="section-title">{emptyTitle}</h3>
        {emptyText && <p className="muted" style={{ marginTop: 8 }}>{emptyText}</p>}
      </div>
    );
  }
  return null;
}
