import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import TransmissionReport, { type ReportData } from './TransmissionReport';
import { fmt } from './ui';

const LIVE = new Set(['queued', 'sending', 'retry', 'accepted']);

/** Turns a provider error string into plain words. Unknown errors are shown as received. */
export function plainError(raw?: string | null): string {
  if (!raw) return '';
  const e = raw.toLowerCase();
  if (/busy|503|unavailable/.test(e)) return 'Line busy, retrying';
  if (/timeout|timed out|etimedout|no answer/.test(e)) return 'No answer in time, retrying';
  if (/econnrefused|enotfound|network|unreachable/.test(e)) return 'Could not reach the receiver, retrying';
  return raw;
}

function outcomeText(outcome?: string | null, error?: string | null) {
  if (!outcome) return 'In progress';
  if (error) return `${outcome}: ${plainError(error)}`;
  return outcome;
}

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

function fmtRemaining(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(s / 60);
  return m > 0 ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`;
}

/** Coarse text for screen readers: changes at most once per minute, so it is not announced every second. */
function coarse(ms: number) {
  const s = Math.ceil(ms / 1000);
  if (s <= 0) return 'now';
  if (s <= 60) return 'in under a minute';
  return `in about ${Math.ceil(s / 60)} minutes`;
}

export default function DeliveryPanel({ id, delivery, canRetry, online, onDone }: any) {
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<ReportData | null>(null);
  const [loadingReceipt, setLoadingReceipt] = useState(false);
  const [err, setErr] = useState('');
  const live = LIVE.has(delivery.status);
  const now = useNow(live && !!delivery.nextAttemptAt);

  const act = async (what: 'retry' | 'cancel') => {
    setBusy(true);
    setErr('');
    try { await api(`/documents/${id}/delivery/${what}`, { method: 'POST' }); onDone(); } catch (e) { setErr(e instanceof ApiError ? e.message : 'Failed'); } finally { setBusy(false); }
  };
  const loadReceipt = async () => {
    setLoadingReceipt(true);
    setErr('');
    try {
      const r = await api<any>(`/documents/${id}/receipt`);
      setReceipt({
        simulated: r.simulated, transport: r.transport, notice: r.notice, verifyCode: r.verifyCode, sha256: r.sha256,
        filename: r.filename, recipientName: r.recipientName, recipientAddress: r.recipientAddress, attempts: r.attempts,
        deliveredAt: r.deliveredAt, receiptId: r.ack?.receiptId ?? null, signature: r.ack?.signature ?? null,
      });
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not load the report');
    } finally {
      setLoadingReceipt(false);
    }
  };

  const nextMs = delivery.nextAttemptAt ? new Date(delivery.nextAttemptAt).getTime() - now : null;
  const showCountdown = live && nextMs !== null;
  const lastErr = plainError(delivery.lastError);
  const announce = `Delivery ${delivery.status}. Attempt ${delivery.attempts} of ${delivery.maxAttempts}.${lastErr ? ` ${lastErr}.` : ''}${
    showCountdown ? ` Next attempt ${coarse(nextMs!)}.` : ''
  }`;

  return (
    <section className="card" aria-labelledby="del-h">
      <h2 id="del-h">Delivery {delivery.simulated && <span className="badge tone-sim">Simulated</span>}</h2>
      {delivery.simulated
        ? <p className="muted small">Simulated delivery. No document was transmitted to any external party.</p>
        : <p className="muted small">Real delivery over HTTP to a FaxBridge receiving station. This is not a telephone fax carrier.</p>}
      <p>Status: <strong>{delivery.status}</strong> · Attempts {delivery.attempts}/{delivery.maxAttempts}</p>
      {live && <p className="sr-only" aria-live="polite" role="status">{announce}</p>}
      {showCountdown && (
        <p className="countdown" aria-hidden="true">
          <span className="pulse" /> {nextMs! > 0 ? `Next attempt in ${fmtRemaining(nextMs!)}` : 'Attempting now…'}
        </p>
      )}
      {lastErr && <p className="error">Last error: {lastErr}</p>}
      {delivery.attemptLog.length > 0 ? (
        <ol className="attempts" aria-label="Delivery attempts">
          {delivery.attemptLog.map((a: any) => (
            <li key={a.attempt} className={a.outcome ? '' : 'current'}>
              <strong>Attempt {a.attempt}</strong> <span className="muted small">{fmt(a.startedAt)}</span>
              <span className="block">{outcomeText(a.outcome, a.error)}</span>
            </li>
          ))}
        </ol>
      ) : live ? <p className="muted small">No attempts yet. Waiting in the queue.</p> : null}
      {err && <p role="alert" className="error">{err}</p>}
      <div className="actions">
        {canRetry && <button className="btn btn-primary" disabled={busy || !online} onClick={() => act('retry')}>Retry delivery</button>}
        {canRetry && <button className="btn btn-danger" disabled={busy || !online} onClick={() => act('cancel')}>Cancel</button>}
        {delivery.status === 'delivered' && !receipt && (
          <button className="btn" onClick={loadReceipt} disabled={loadingReceipt}>{loadingReceipt ? 'Loading…' : 'View transmission report'}</button>
        )}
      </div>
      {receipt && <TransmissionReport report={receipt} />}
    </section>
  );
}
