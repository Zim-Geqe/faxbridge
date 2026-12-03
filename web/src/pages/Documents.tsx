import { Link } from 'react-router-dom';
import { api, useApi } from '../api';
import { Empty, ErrorBox, Skeleton, StatusBadge, fmt } from '../components/ui';
import { useSession } from '../App';

export default function Documents() {
  const { session } = useSession();
  const { data, error, loading, reload } = useApi(
    () => api<{ documents: any[] }>('/documents'),
    [],
    4000,
  );

  return (
    <>
      <div className="head">
        <div>
          <h1 style={{ marginBottom: '.25rem' }}>Documents</h1>
          <p className="muted small" style={{ margin: 0 }}>
            {data ? `${data.documents.length} document${data.documents.length === 1 ? '' : 's'}` : 'Loading…'}
          </p>
        </div>
        {session.user.role !== 'approver' && (
          <Link className="btn btn-primary" to="/new">Send a document</Link>
        )}
      </div>

      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data && <Skeleton />}

      {data && data.documents.length === 0 && (
        <Empty title="No documents yet">
          {session.user.role !== 'approver' ? (
            <Link className="btn btn-primary" to="/new">Send your first document</Link>
          ) : (
            <p>Documents assigned to you will appear here.</p>
          )}
        </Empty>
      )}

      {data && data.documents.length > 0 && (
        <ul className="doc-grid">
          {data.documents.map((d) => (
            <li key={d.id}>
              <Link to={`/documents/${d.id}`} className="doc-card">
                <div className="doc-card__top">
                  <span className="doc-card__type">
                    {d.documentType?.replace(/_/g, ' ') ?? 'document'}
                  </span>
                  <StatusBadge status={d.status} />
                </div>

                <h3 className="doc-card__name" title={d.filename}>{d.filename}</h3>

                <dl className="doc-card__meta">
                  <div>
                    <dt>To</dt>
                    <dd>{d.recipientName}</dd>
                  </div>
                  <div>
                    <dt>Received</dt>
                    <dd>{fmt(d.createdAt)}</dd>
                  </div>
                </dl>

                <span className="doc-card__cta">
                  Open
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.25"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <line x1="5" y1="12" x2="19" y2="12" />
                    <polyline points="12 5 19 12 12 19" />
                  </svg>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}