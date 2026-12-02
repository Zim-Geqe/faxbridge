import { Link } from 'react-router-dom';
import { api, useApi } from '../api';
import { Empty, ErrorBox, Skeleton, StatusBadge, fmt } from '../components/ui';

const LABEL: Record<string, string> = { approval_request: 'Approval requested', delivery_failed: 'Delivery failed, action required' };

export default function Inbox() {
  const { data, error, loading, reload } = useApi(() => api<{ items: any[]; serverTime: string }>('/inbox'), [], 5000);
  return (
    <>
      <h1>Inbox</h1>
      <p className="muted">Items that need your action.</p>
      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data && <Skeleton />}
      {data && data.items.length === 0 && <Empty title="Nothing needs your attention">Documents you send are under <Link to="/documents">Documents</Link>.</Empty>}
      {data && data.items.length > 0 && (
        <ul className="list">
          {data.items.map((i) => (
            <li key={i.id}>
              <Link to={`/documents/${i.document_id}`} className="row-link">
                <span className="grow row-link__body">
                  <strong className="row-link__title">{LABEL[i.type] ?? i.type}</strong>

                  <span className="row-link__sub inline-arrow">
                    <span className="row-link__file">{i.filename}</span>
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
                    <span className="row-link__to">{i.recipient_name}</span>
                  </span>

                  <span className="row-link__time">{fmt(i.created_at)}</span>
                </span>
                <StatusBadge status={i.document_status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
