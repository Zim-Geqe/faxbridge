import { useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ApiError, api, useApi } from '../api';
import TransmissionReport from '../components/TransmissionReport';
import { Skeleton } from '../components/ui';

interface Verified {
  sha256: string; size: number; deliveredAt: string; attempts: number; simulated: boolean; transport: string;
  receiverReceiptId: string | null; receiverSignature: string | null; notice: string;
  match?: boolean; checkedSha256?: string;
}

function describe(e: ApiError, what: string) {
  if (e.status === 404) return 'Code not recognised. Check the link or code and try again.';
  if (e.status === 429) return 'Too many checks from this connection. Wait a minute, then retry.';
  if (e.status === 0) return 'Network unavailable. Check your connection and retry.';
  return `${what}: ${e.message}`;
}

export default function Verify() {
  const { code = '' } = useParams();
  const { data, error, loading, reload } = useApi(() => api<Verified>(`/verify/${encodeURIComponent(code)}`), [code]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Verified | null>(null);
  const [checkErr, setCheckErr] = useState<ApiError | null>(null);

  const check = async () => {
    if (!file) return;
    setBusy(true);
    setCheckErr(null);
    setResult(null);
    const form = new FormData();
    form.append('file', file);
    try {
      setResult(await api<Verified>(`/verify/${encodeURIComponent(code)}`, { method: 'POST', body: form }));
    } catch (e) {
      setCheckErr(e instanceof ApiError ? e : new ApiError(0, 'Unexpected error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="verify-page">
      <h1>Verify a delivery</h1>
      {loading && !data && <Skeleton rows={5} />}
      {error && !data && (
        <div role="alert" className="alert alert-bad">
          <p>{describe(error, 'Could not load the report')}</p>
          {error.status !== 404 && <button className="btn" onClick={reload}>Retry</button>}
        </div>
      )}
      {data && (
        <>
          <TransmissionReport
            showActions={false}
            report={{
              simulated: data.simulated, transport: data.transport, notice: data.notice, verifyCode: code, sha256: data.sha256,
              size: data.size, attempts: data.attempts, deliveredAt: data.deliveredAt,
              receiptId: data.receiverReceiptId, signature: data.receiverSignature,
            }}
          />
          <section className="card no-print" aria-labelledby="chk-h">
            <h2 id="chk-h">Check a file against this report</h2>
            <p className="small muted">
              The check runs on the server. Only the file's SHA-256 hash is compared with the delivered document's hash. The server does not
              save the file: it is read into memory, hashed and discarded.
            </p>
            <label htmlFor="verify-file">Choose the file to check</label>
            <input
              id="verify-file" ref={fileRef} type="file"
              onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null); setCheckErr(null); }}
            />
            <div className="actions">
              <button className="btn btn-primary" onClick={check} disabled={!file || busy}>{busy ? 'Checking…' : 'Check file'}</button>
            </div>
            <div aria-live="polite">
              {checkErr && (
                <div role="alert" className="alert alert-bad">
                  <p>{describe(checkErr, 'Check failed')}</p>
                  {checkErr.status !== 404 && <button className="btn" onClick={check} disabled={busy}>Retry</button>}
                </div>
              )}
              {result && typeof result.match === 'boolean' && (
                <div className={`verify-result ${result.match ? 'alert-ok' : 'alert-bad'}`} role="status">
                  <p className="verify-big">
                    <span aria-hidden="true">{result.match ? '✔' : '✖'}</span>{' '}
                    {result.match
                      ? 'Match: this file is identical to the delivered document'
                      : 'No match: this file differs from the delivered document'}
                  </p>
                  <p className="mono small">Checked file SHA-256 {result.checkedSha256}</p>
                  <p className="mono small">Delivered SHA-256 {result.sha256}</p>
                </div>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

