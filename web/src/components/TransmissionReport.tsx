import { useState } from 'react';
import { fmt } from './ui';

export interface ReportData {
  simulated: boolean;
  transport: string;
  notice: string;
  verifyCode: string;
  sha256: string;
  attempts: number;
  deliveredAt?: string | null;
  filename?: string;
  size?: number;
  recipientName?: string;
  recipientAddress?: string;
  receiptId?: string | null;
  signature?: string | null;
}

export const verifyUrl = (code: string) => `${window.location.origin}/verify/${encodeURIComponent(code)}`;

export default function TransmissionReport({ report, showActions = true }: { report: ReportData; showActions?: boolean }) {
  const [copied, setCopied] = useState('');
  const url = verifyUrl(report.verifyCode);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied('Verify link copied.');
    } catch {
      setCopied('Could not copy. Select the link text and copy it manually.');
    }
  };
  const row = (label: string, value: string | number | null | undefined) => (
    <div className="tr-row">
      <dt>{label}</dt>
      <dd>{value === '' || value == null ? 'n/a' : value}</dd>
    </div>
  );
  return (
    <div className="tr-wrap">
      <article className="tr-sheet" aria-labelledby="tr-title">
        <h3 id="tr-title" className="tr-title">TRANSMISSION REPORT</h3>
        {report.simulated ? (
          <p className="tr-banner tr-banner-sim" role="note"><strong>SIMULATED DELIVERY</strong> <span>{report.notice}</span></p>
        ) : (
          <p className="tr-banner" role="note">{report.notice}</p>
        )}
        <dl className="tr-list">
          {report.filename !== undefined && row('Document', report.filename)}
          {report.size !== undefined && row('Size (bytes)', report.size)}
          {row('SHA-256', report.sha256)}
          {report.recipientName !== undefined && row('Recipient', `${report.recipientName}${report.recipientAddress ? ` (${report.recipientAddress})` : ''}`)}
          {row('Attempts', report.attempts)}
          {row('Delivered', fmt(report.deliveredAt))}
          {row('Transport', report.simulated ? 'Simulated' : report.transport)}
          {report.receiptId && row('Receiver acknowledgement id', report.receiptId)}
          {report.receiptId && row('Receiver signature', report.signature)}
          {row('Verify code', report.verifyCode)}
          {row('Verify at', url)}
        </dl>
        <p className="tr-foot">FaxBridge is not a telephone fax carrier.</p>
      </article>
      {showActions && (
        <div className="actions no-print">
          <button type="button" className="btn" onClick={() => window.print()}>Print report</button>
          <button type="button" className="btn" onClick={copy}>Copy verify link</button>
          <a className="btn" href={`/verify/${encodeURIComponent(report.verifyCode)}`} target="_blank" rel="noreferrer">Open verify page</a>
        </div>
      )}
      <p role="status" className="small muted no-print">{copied}</p>
    </div>
  );
}
