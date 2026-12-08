import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Clock, FileCheck2, Loader2, Search, ShieldCheck, XCircle } from 'lucide-react';
import { orgBrand, orgDispatchNumber, orgLogoUrl, setOrg } from '@/src/lib/org';
import { formatUAETime } from '@/src/lib/utils';
import { normNoteCode, verifyNote, type NoteCheck } from '@/src/lib/deliveryNote';
import { formatNoteCode } from '@/src/lib/deliveryNoteRender';

/**
 * /v/:code and /v: the public check page behind the QR on a printed delivery
 * note. Proves the paper is genuine and shows where the delivery is, without
 * names, addresses or what the documents are (verify_delivery_note).
 */

const STATUS: Record<string, { label: string; tone: 'ok' | 'live' | 'bad' }> = {
  pending: { label: 'Booked', tone: 'live' },
  client_pickup: { label: 'Handed to driver', tone: 'live' },
  driver_pickup: { label: 'With the driver', tone: 'live' },
  driver_delivery: { label: 'At the receiver', tone: 'live' },
  completed: { label: 'Delivered', tone: 'ok' },
  cancelled: { label: 'Cancelled', tone: 'bad' },
  returned: { label: 'Returned to sender', tone: 'bad' },
};

const TONE = {
  ok: 'bg-nokael-success/10 text-nokael-success',
  live: 'bg-sky-100 text-sky-800',
  bad: 'bg-red-100 text-red-700',
};

export default function VerifyNotePage() {
  const { code } = useParams<{ code?: string }>();
  const [search] = useSearchParams();
  const [check, setCheck] = useState<NoteCheck | null | undefined>(code ? undefined : null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!code) return;
    setCheck(undefined);
    setFailed(false);
    verifyNote(code)
      .then((c) => {
        if (c?.org) setOrg(c.org);
        setCheck(c);
        document.title = c ? `${orgBrand()} delivery note ${c.job_ref ?? ''}`.trim() : 'Delivery note check';
      })
      .catch(() => setFailed(true));
  }, [code, search]);

  const brand = orgBrand();
  return (
    <div className="min-h-[100dvh] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <header className="border-b border-nokael-border bg-white">
        <div className="max-w-xl mx-auto px-4 h-14 flex items-center gap-2">
          <img src={orgLogoUrl() || '/nokael-logo.jpg'} alt="" className="w-7 h-7 rounded-lg object-cover" />
          <span className="font-extrabold tracking-tight text-nokael-primary">{brand.toUpperCase()}</span>
        </div>
      </header>
      <main className="max-w-xl mx-auto px-4 pt-6 space-y-4">
        {!code ? <CodeForm /> : failed ? (
          <section className="nokael-card space-y-3">
            <p className="font-semibold text-nokael-primary">We couldn’t check this code right now.</p>
            <p className="text-[13px] text-nokael-text-muted">Check your connection and reload the page.</p>
          </section>
        ) : check === undefined ? (
          <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-nokael-primary" /></div>
        ) : check === null ? (
          <>
            <section className="nokael-card space-y-3">
              <div className="flex items-start gap-3">
                <span className="w-11 h-11 rounded-xl bg-red-100 flex items-center justify-center shrink-0"><XCircle className="w-6 h-6 text-red-600" /></span>
                <div>
                  <h1 className="text-lg font-bold text-nokael-primary">No delivery note with this code</h1>
                  <p className="text-[13px] text-nokael-text-muted">
                    Code {formatNoteCode(normNoteCode(code))}. Check the letters against the paper, or contact {brand}
                    {orgDispatchNumber() ? ` on +${orgDispatchNumber()}` : ''}.
                  </p>
                </div>
              </div>
            </section>
            <CodeForm />
          </>
        ) : <Result c={check} code={normNoteCode(code)} />}
      </main>
    </div>
  );
}

function Result({ c, code }: { c: NoteCheck; code: string }) {
  const s = STATUS[c.status] || { label: c.status, tone: 'live' as const };
  const h = c.handovers;
  const steps: { label: string; at: string | null }[] = c.job_kind !== 'one_way' && c.stops?.length
    ? c.stops.map((st) => ({
        label: `${st.kind === 'pickup' ? 'Collected' : 'Delivered'}${st.emirate ? `, ${st.emirate}` : ''}${st.skipped ? ' (skipped)' : ''}`,
        at: st.handed_at,
      }))
    : [
        { label: `Collected${c.pickup_emirate ? `, ${c.pickup_emirate}` : ''}`, at: h.driver_pickup_at || h.client_pickup_at },
        { label: `Delivered${c.delivery_emirate ? `, ${c.delivery_emirate}` : ''}`, at: h.client_delivery_at || h.driver_delivery_at },
      ];
  return (
    <section className="nokael-card space-y-5">
      <div className="flex items-start gap-3">
        <span className="w-11 h-11 rounded-xl bg-nokael-success/10 flex items-center justify-center shrink-0"><ShieldCheck className="w-6 h-6 text-nokael-success" /></span>
        <div className="min-w-0">
          <p className="info-label">Genuine {orgBrand()} delivery note</p>
          <h1 className="text-xl font-bold text-nokael-primary">Job {c.job_ref}</h1>
          <p className="text-[13px] text-nokael-text-muted font-mono">{formatNoteCode(code)}</p>
        </div>
        <span className={`ml-auto shrink-0 rounded-full px-3 py-1 text-[12px] font-bold ${TONE[s.tone]}`}>{s.label}</span>
      </div>

      {s.tone === 'bad' ? (
        <p className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-[13px] text-red-800 flex gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          This delivery was {c.status === 'cancelled' ? 'cancelled' : 'returned to the sender'}. Don’t accept documents against this note.
        </p>
      ) : null}

      <ol className="space-y-2">
        <li className="flex items-start gap-2 text-[14px]">
          <CheckCircle2 className="w-4 h-4 mt-0.5 text-nokael-success" />
          <span className="flex-1 min-w-0">
            <span className="block text-nokael-primary">Booked</span>
            <span className="block text-nokael-text-muted text-[12px]">{c.booked_at ? formatUAETime(c.booked_at) : ''}</span>
          </span>
        </li>
        {steps.map((st, i) => (
          <li key={i} className="flex items-center gap-2 text-[14px]">
            {st.at ? <CheckCircle2 className="w-4 h-4 mt-0.5 text-nokael-success" /> : <Clock className="w-4 h-4 mt-0.5 text-nokael-text-muted" />}
            <span className="flex-1 min-w-0">
              <span className={`block ${st.at ? 'text-nokael-primary' : 'text-nokael-text-muted'}`}>{st.label}</span>
              <span className="block text-nokael-text-muted text-[12px]">{st.at ? `${formatUAETime(st.at)} · code-verified` : 'Not yet'}</span>
            </span>
          </li>
        ))}
      </ol>

      <div className="rounded-xl border border-nokael-border px-4 py-3 space-y-1">
        <p className="info-label">Check these match your paper</p>
        {c.item_count > 0 ? (
          <p className="text-[15px] font-semibold text-nokael-primary">
            {c.item_count} document{c.item_count === 1 ? '' : 's'}
            {c.total_pages > 0 ? ` · ${c.total_pages} pages in total` : ''}
            {c.envelope_no ? ` · envelope ${c.envelope_no}` : ''}
            {c.sealed ? ' · sealed' : ''}
          </p>
        ) : (
          <p className="text-[14px] text-nokael-primary">No documents were listed online: the list on the paper was filled in by hand.</p>
        )}
        {c.list_updated_at ? <p className="text-[12px] text-nokael-text-muted">List last changed {formatUAETime(c.list_updated_at)}</p> : null}
        <p className="text-[12px] text-nokael-text-muted">If the paper lists more documents than this, contact {orgBrand()} before signing.</p>
      </div>

      {c.certificate ? (
        <a href={`/${code}/certificate`} className="nokael-button gap-2 !bg-nokael-success">
          <FileCheck2 className="w-5 h-5" /> Open chain-of-custody certificate
        </a>
      ) : null}
    </section>
  );
}

function CodeForm() {
  const nav = useNavigate();
  const [value, setValue] = useState('');
  const clean = normNoteCode(value);
  const submit = (e: FormEvent) => { e.preventDefault(); if (clean.length === 10) nav(`/v/${clean}`); };
  return (
    <form onSubmit={submit} className="nokael-card space-y-3">
      <label className="block">
        <span className="info-label">Check a delivery note</span>
        <span className="block text-[13px] text-nokael-text-muted mb-2">Type the 10-character code printed under the QR code.</span>
        <input
          value={value} onChange={(e) => setValue(e.target.value)} autoCapitalize="characters" autoComplete="off" spellCheck={false}
          placeholder="ABCD-EFGH-JK" maxLength={14}
          className="w-full h-12 rounded-xl border border-nokael-border px-4 text-lg font-mono tracking-widest text-nokael-primary uppercase"
        />
      </label>
      <button type="submit" disabled={clean.length !== 10} className="nokael-button gap-2 disabled:opacity-50">
        <Search className="w-5 h-5" /> Check
      </button>
    </form>
  );
}
