import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, FileText, Loader2, Lock, Pencil, Plus, Printer, Trash2 } from 'lucide-react';
import BrandedNotice from './BrandedNotice';
import { orgBrand, orgLogoUrl, orgTimeZone, setOrg } from '@/src/lib/org';
import { formatUAETime } from '@/src/lib/utils';
import { getDeliveryNote, markNotePrinted, saveNoteItems, type NoteError } from '@/src/lib/deliveryNote';
import {
  MAX_ITEMS, NotePages, notePageCount, printNote,
  type NoteBody, type NoteData, type NoteItem,
} from '@/src/lib/deliveryNoteRender';

/**
 * /:token/note: the Delivery Note & Acknowledgement of Receipt.
 * Sender, booker and pickup-stop links only (get_delivery_note). Shows a
 * scaled preview, prints exact A4 pages, and lets the client list the
 * documents until pickup.
 */

const ERRORS: Record<NoteError, { title: string; message: string }> = {
  not_found: { title: 'Delivery note not available', message: 'This link doesn’t open a delivery note. Use the link the sender received, or ask dispatch.' },
  off: { title: 'No delivery note for this job', message: 'This delivery doesn’t use a printed delivery note. Ask dispatch if you need one.' },
  cancelled: { title: 'Job cancelled', message: 'This delivery was cancelled, so its delivery note can’t be printed.' },
  returned: { title: 'Job returned', message: 'This delivery was returned to the sender, so its delivery note can’t be printed.' },
  expired: { title: 'Delivery note closed', message: 'Delivery notes close 30 days after delivery. The chain-of-custody certificate stays available.' },
};

const A4_PX = 793.7; // 210 mm at 96 dpi

type Draft = { items: (NoteItem & { key: number })[]; envelope_no: string; sealed: boolean; matter_ref: string; notes: string };

let keySeq = 1;
const toDraft = (n: NoteBody): Draft => ({
  items: (n.items || []).map((i) => ({ ...i, key: keySeq++ })),
  envelope_no: n.envelope_no || '',
  sealed: !!n.sealed,
  matter_ref: n.matter_ref || '',
  notes: n.notes || '',
});

export default function DeliveryNotePage() {
  const { token } = useParams<{ token: string }>();
  const [search] = useSearchParams();
  const [data, setData] = useState<NoteData | null>(null);
  const [error, setError] = useState<{ title: string; message: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [printedAt, setPrintedAt] = useState(() => new Date());

  useEffect(() => {
    if (!token) return;
    getDeliveryNote(token)
      .then((r) => {
        if (r.org) setOrg(r.org);
        if (r.ok === false) { setError(ERRORS[r.error] || ERRORS.not_found); return; }
        setData(r.data);
        document.title = `${orgBrand()} delivery note ${r.data.job.job_ref ?? ''}`.trim();
        if (search.get('edit') === '1' && r.data.editable) setEditing(true);
      })
      .catch(() => setError({ title: 'Couldn’t load the delivery note', message: 'Check your connection and try again.' }));
  }, [token, search]);

  // Scale the A4 preview to the screen width.
  const previewRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = previewRef.current;
    if (!el) return;
    const fit = () => el.style.setProperty('--dn-zoom', String(Math.min(1, (el.clientWidth - 2) / A4_PX)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [data]);

  if (error) return <BrandedNotice title={error.title} message={error.message} waText={`Hi ${orgBrand()}, I need help with a delivery note.`} />;
  if (!data) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-nokael-primary" />
      </div>
    );
  }

  const pages = notePageCount(data);
  const items = data.note?.items || [];
  const fromBooking = items.length === 1 && !!items[0].default;
  const receiver = data.party === 'receiver';
  const print = async () => {
    setPrinting(true);
    setPrintedAt(new Date());
    if (token && search.get('staff') !== '1') markNotePrinted(token);
    try { await printNote(); } finally { setPrinting(false); }
    setData((d) => d && { ...d, printed_at: new Date().toISOString(), printed_by: d.party });
  };

  return (
    <div className="min-h-[100dvh] bg-[#eef0ee]">
      <div className="dn-noprint">
        <header className="border-b border-nokael-border bg-white">
          <div className="max-w-3xl mx-auto px-4 h-14 flex items-center gap-2">
            <img src={orgLogoUrl() || '/nokael-logo.jpg'} alt="" className="w-7 h-7 rounded-lg object-cover" />
            <span className="font-extrabold tracking-tight text-nokael-primary">{orgBrand().toUpperCase()}</span>
          </div>
        </header>

        <main className="max-w-3xl mx-auto px-4 pt-5 pb-4 space-y-4">
          <section className="nokael-card space-y-4">
            <div className="flex items-start gap-3">
              <span className="w-11 h-11 rounded-xl bg-nokael-primary/10 flex items-center justify-center shrink-0">
                <FileText className="w-6 h-6 text-nokael-primary" />
              </span>
              <div className="min-w-0">
                <p className="info-label">Delivery note &amp; acknowledgement of receipt</p>
                <h1 className="text-xl font-bold text-nokael-primary">Job {data.job.job_ref}</h1>
                <p className="text-[13px] text-nokael-text-muted">
                  {fromBooking ? (data.editable ? 'Documents as described at booking. List each document to replace this line' : 'Documents as described at booking') : items.length ? `${items.length} document${items.length === 1 ? '' : 's'} listed` : 'No documents listed: the note prints blank lines to fill in by hand'}
                  {data.printed_at ? ` · Printed ${formatUAETime(data.printed_at)}` : ' · Not printed yet'}
                </p>
              </div>
            </div>

            {receiver ? (
              <p className="text-[14px] text-nokael-primary">
                Print on A4 and check the documents against the list. Keep the <b>Receiver&rsquo;s copy</b>. Sign and stamp
                the <b>Return copy</b> and hand it to the driver, or send a photo of it to whoever sent the documents.
              </p>
            ) : (
              <p className="text-[14px] text-nokael-primary">
                Print on A4 and hand <b>both copies</b> to the driver with the documents. The receiver keeps one and signs and stamps
                the <b>Return copy</b>, which comes back to you.
              </p>
            )}

            <div className="flex flex-col sm:flex-row gap-2">
              <button onClick={print} disabled={printing || editing} className="nokael-button gap-2 disabled:opacity-60">
                {printing ? <Loader2 className="w-5 h-5 animate-spin" /> : <Printer className="w-5 h-5" />} Print / Save PDF
              </button>
              {data.editable && !editing ? (
                <button onClick={() => setEditing(true)}
                  className="w-full h-12 rounded-xl border border-nokael-border bg-white font-semibold text-nokael-primary flex items-center justify-center gap-2">
                  <Pencil className="w-4 h-4" /> {items.length && !fromBooking ? 'Edit documents list' : 'List the documents'}
                </button>
              ) : null}
            </div>
            <p className="text-[12px] text-nokael-text-muted">
              {pages} A4 page{pages === 1 ? '' : 's'}. In the print window choose A4, scale 100%, and turn off headers and footers if offered.
            </p>
            {!data.editable && !receiver ? (
              <p className="text-[13px] text-nokael-text-muted flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" /> The documents list is locked after pickup. Call dispatch to change it.
              </p>
            ) : null}
          </section>

          {editing && token ? (
            <NoteEditor
              data={data}
              token={token}
              onCancel={() => setEditing(false)}
              onSaved={(note) => { setData({ ...data, note }); setEditing(false); }}
            />
          ) : null}

          <p className="info-label px-1">Preview</p>
        </main>
      </div>

      <div ref={previewRef} className="max-w-3xl mx-auto px-4 pb-[max(2rem,env(safe-area-inset-bottom))] dn-preview">
        <NotePages
          data={data}
          ctx={{ brand: orgBrand(), logoUrl: orgLogoUrl(), timeZone: orgTimeZone(), verifyBase: window.location.origin, printedAt }}
        />
      </div>
    </div>
  );
}

// ---------- documents list editor ----------
function NoteEditor({ data, token, onCancel, onSaved }: {
  data: NoteData; token: string; onCancel: () => void; onSaved: (n: NoteBody) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(data.note || { items: [] }));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const drops = data.job.job_kind !== 'one_way' ? (data.stops || []).filter((s) => s.kind === 'drop' && !s.skipped) : [];

  const setItem = (key: number, patch: Partial<NoteItem>) =>
    setDraft((d) => ({ ...d, items: d.items.map((i) => (i.key === key ? { ...i, ...patch } : i)) }));
  const move = (idx: number, by: number) => setDraft((d) => {
    const items = [...d.items];
    const [x] = items.splice(idx, 1);
    items.splice(idx + by, 0, x);
    return { ...d, items };
  });

  const save = async () => {
    setErr(null);
    const items = draft.items.filter((i) => i.description.trim() !== '');
    if (items.some((i) => i.description.trim().length > 200)) { setErr('Each description can be at most 200 characters.'); return; }
    setSaving(true);
    try {
      const note = await saveNoteItems(token, {
        items: items.map(({ key: _k, ...i }) => ({ ...i, description: i.description.trim() })),
        envelope_no: draft.envelope_no, sealed: draft.sealed, matter_ref: draft.matter_ref, notes: draft.notes,
      });
      onSaved(note);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  const input = 'w-full h-11 rounded-lg border border-nokael-border bg-white px-3 text-[15px] text-nokael-primary';
  return (
    <section className="nokael-card space-y-4">
      <div>
        <p className="info-label">Documents being sent</p>
        <p className="text-[13px] text-nokael-text-muted">One row per document. The receiver checks this list when they sign.</p>
      </div>

      <ol className="space-y-3">
        {draft.items.map((it, idx) => (
          <li key={it.key} className="rounded-xl border border-nokael-border p-3 space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-[13px] font-bold text-nokael-text-muted w-5">{idx + 1}</span>
              <input
                className={input} dir="auto" maxLength={200} value={it.description} autoFocus={!it.description && idx === draft.items.length - 1}
                placeholder="e.g. Signed share purchase agreement" aria-label={`Document ${idx + 1} description`}
                onChange={(e) => setItem(it.key, { description: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2 pl-7">
              <label className="text-[12px] text-nokael-text-muted">Type
                <select className={`${input} px-2`} value={it.original ? 'o' : 'c'} onChange={(e) => setItem(it.key, { original: e.target.value === 'o' })}>
                  <option value="o">Original</option><option value="c">Copy</option>
                </select>
              </label>
              <label className="text-[12px] text-nokael-text-muted">Copies
                <input className={input} type="number" inputMode="numeric" min={1} max={99} value={it.copies}
                  onChange={(e) => setItem(it.key, { copies: Math.max(1, Math.min(99, Math.floor(Number(e.target.value) || 1))) })} />
              </label>
              <label className="text-[12px] text-nokael-text-muted">Pages
                <input className={input} type="number" inputMode="numeric" min={0} max={9999} value={it.pages || ''} placeholder="—"
                  onChange={(e) => setItem(it.key, { pages: Math.max(0, Math.min(9999, Math.floor(Number(e.target.value) || 0))) })} />
              </label>
            </div>
            {drops.length > 1 ? (
              <label className="block text-[12px] text-nokael-text-muted pl-7">For drop-off
                <select className={input} value={it.stop_seq ?? ''} onChange={(e) => setItem(it.key, { stop_seq: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">Every drop-off</option>
                  {drops.map((s, i) => <option key={s.seq} value={s.seq}>{i + 1}. {s.contact_name || s.company || s.address}</option>)}
                </select>
              </label>
            ) : null}
            <div className="flex justify-end gap-1 pl-7">
              <IconBtn label="Move up" disabled={idx === 0} onClick={() => move(idx, -1)}><ArrowUp className="w-4 h-4" /></IconBtn>
              <IconBtn label="Move down" disabled={idx === draft.items.length - 1} onClick={() => move(idx, 1)}><ArrowDown className="w-4 h-4" /></IconBtn>
              <IconBtn label="Remove" onClick={() => setDraft((d) => ({ ...d, items: d.items.filter((x) => x.key !== it.key) }))}><Trash2 className="w-4 h-4" /></IconBtn>
            </div>
          </li>
        ))}
      </ol>

      <button
        type="button" disabled={draft.items.length >= MAX_ITEMS}
        onClick={() => setDraft((d) => ({ ...d, items: [...d.items, { key: keySeq++, description: '', original: true, copies: 1, pages: 0, stop_seq: null }] }))}
        className="w-full h-11 rounded-xl border border-dashed border-nokael-border font-semibold text-nokael-primary flex items-center justify-center gap-2 disabled:opacity-50">
        <Plus className="w-4 h-4" /> {draft.items.length >= MAX_ITEMS ? `At most ${MAX_ITEMS} documents` : 'Add a document'}
      </button>

      <div className="grid sm:grid-cols-2 gap-3">
        <label className="text-[12px] text-nokael-text-muted">Matter / case no. (optional)
          <input className={input} dir="auto" maxLength={60} value={draft.matter_ref} onChange={(e) => setDraft({ ...draft, matter_ref: e.target.value })} />
        </label>
        <label className="text-[12px] text-nokael-text-muted">Envelope / seal no. (optional)
          <input className={input} dir="auto" maxLength={40} value={draft.envelope_no} onChange={(e) => setDraft({ ...draft, envelope_no: e.target.value })} />
        </label>
      </div>
      <label className="flex items-center gap-2 text-[14px] text-nokael-primary">
        <input type="checkbox" className="w-5 h-5" checked={draft.sealed} onChange={(e) => setDraft({ ...draft, sealed: e.target.checked })} />
        The envelope is sealed
      </label>
      <label className="block text-[12px] text-nokael-text-muted">Note for the receiver (optional)
        <textarea className={`${input} h-20 py-2`} dir="auto" maxLength={300} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
      </label>

      {err ? <p role="alert" className="text-[13px] font-semibold text-red-600">{err}</p> : null}
      <div className="flex gap-2">
        <button onClick={save} disabled={saving} className="nokael-button gap-2 disabled:opacity-60">
          {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : null} Save list
        </button>
        <button onClick={onCancel} disabled={saving} className="w-full h-12 rounded-xl border border-nokael-border bg-white font-semibold text-nokael-primary">
          Cancel
        </button>
      </div>
      <p className="text-[12px] text-nokael-text-muted">Empty rows are left out. The list locks once the driver collects the documents.</p>
    </section>
  );
}

function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick}
      className="w-9 h-9 rounded-lg border border-nokael-border bg-white text-nokael-primary flex items-center justify-center disabled:opacity-30">
      {children}
    </button>
  );
}
