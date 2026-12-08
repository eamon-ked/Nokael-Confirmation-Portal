/**
 * Delivery Note & Acknowledgement of Receipt: the printed pages.
 *
 * SHARED FILE: an identical copy lives in nokael-concierge-V2/src/lib/
 * deliveryNoteRender.tsx (dashboard print) and in Nokael-Confirmation-Portal/
 * src/lib/deliveryNoteRender.tsx (client links). Change both; `npm run
 * test:delivery-note` fails when they differ. Imports only react and qrcode.react.
 *
 * Every page is a fixed 210 × 297 mm box laid out here: the browser's own page
 * breaking is never relied on, so Chrome, Safari and iPhone print the same.
 * Each copy (receiver's, return) is its own set of pages; multi-stop jobs get a
 * pair per drop-off. Labels are English with Arabic under them (the browser
 * joins Arabic letters, which jsPDF can't).
 */
import { useEffect, type ReactNode } from 'react';
import { QRCodeSVG } from 'qrcode.react';

// ---------- data (get_delivery_note / staff_delivery_note) ----------
export interface NoteItem {
  description: string;
  original: boolean;
  copies: number;
  pages: number;
  stop_seq: number | null;
  /** Number in the full list, when the server sent only part of it (receiver links). */
  no?: number;
  /** Not saved: the one row a Documents job prints while nobody has listed anything (the booking's words). */
  default?: boolean;
}

export interface NoteBody {
  items: NoteItem[];
  envelope_no?: string | null;
  sealed?: boolean;
  matter_ref?: string | null;
  notes?: string | null;
  updated_at?: string | null;
  updated_by?: string | null;
}

export interface NoteStop {
  seq: number;
  kind: 'pickup' | 'drop';
  contact_name?: string | null;
  company?: string | null;
  building?: string | null;
  address?: string | null;
  emirate?: string | null;
  skipped?: boolean;
}

export interface NoteData {
  party: 'sender' | 'booker' | 'stop' | 'staff' | 'receiver';
  editable: boolean;
  note_code: string;
  note: NoteBody;
  printed_at?: string | null;
  printed_by?: string | null;
  job: {
    id: string;
    job_ref: string | null;
    status: string;
    job_kind: string;
    created_at?: string | null;
    client_reference?: string | null;
    sender_name: string;
    pickup_company?: string | null;
    pickup_building?: string | null;
    pickup_location: string;
    pickup_emirate?: string | null;
    recipient_name: string;
    delivery_company?: string | null;
    delivery_building?: string | null;
    delivery_location: string;
    delivery_emirate?: string | null;
    pickup_window_start?: string | null;
    pickup_window_end?: string | null;
    scheduled_pickup_at?: string | null;
  };
  stops?: NoteStop[] | null;
  driver?: { full_name: string | null; vehicle_plate: string | null } | null;
  /** The company's public profile; settings.delivery_note is the template (Settings → Documents). */
  org?: { name?: string; branding?: { display_name?: string; logo_url?: string } | null; settings?: { timezone?: string; delivery_note?: unknown } | null } | null;
}

// ---------- template (organizations.settings.delivery_note) ----------
/** Parts of the note a company can switch off. Missing = on. */
export interface NoteTemplate {
  /** Arabic under the English labels. */
  arabic: boolean;
  /** Your reference / Matter no. / Envelope no. / Sealed line. */
  references: boolean;
  /** Original / Copy, Copies and Pages columns. */
  copy_columns: boolean;
  /** Empty numbered lines for writing documents in by hand. */
  blank_lines: boolean;
  /** Assigned driver's name and plate under the parties. */
  driver_name: boolean;
  /** "Released by sender" signature box. */
  sender_sign: boolean;
  /** Receiver's job title line. */
  job_title: boolean;
  /** Received intact / with remarks / refused tick boxes. */
  outcome_ticks: boolean;
  /** Company stamp box. */
  stamp: boolean;
}

export const DEFAULT_NOTE_TEMPLATE: NoteTemplate = {
  arabic: true, references: true, copy_columns: true, blank_lines: true, driver_name: true,
  sender_sign: true, job_title: true, outcome_ticks: true, stamp: true,
};

export const NOTE_TEMPLATE_KEYS = Object.keys(DEFAULT_NOTE_TEMPLATE) as (keyof NoteTemplate)[];

/** Saved template (any shape, possibly partial) → complete. */
export function normalizeNoteTemplate(raw: unknown): NoteTemplate {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_NOTE_TEMPLATE };
  for (const k of NOTE_TEMPLATE_KEYS) if (typeof r[k] === 'boolean') out[k] = r[k] as boolean;
  return out;
}

export interface NoteContext {
  brand: string;
  logoUrl: string | null;
  timeZone: string;
  /** Where the QR / code check page lives, e.g. https://coc.nokael.com */
  verifyBase: string;
  printedAt: Date;
}

// ---------- layout rules ----------
export const FIRST_PAGE_ROWS = 10;
export const NEXT_PAGE_ROWS = 32;
export const BLANK_ROWS = 8;
/** Handwriting lines under the booking's one default row. */
export const DEFAULT_ROW_BLANKS = 4;

/** Empty lines to print: 8 for an empty list, 4 under the booking's default row, else none. */
export const blankRows = (items: { item: NoteItem }[], t: NoteTemplate = DEFAULT_NOTE_TEMPLATE) =>
  !t.blank_lines && items.length > 0 ? 0 : items.length === 0 ? BLANK_ROWS : items.length === 1 && items[0].item.default ? DEFAULT_ROW_BLANKS : 0;
export const MAX_ITEMS = 30;

/** "ABCDEFGHJK" → "ABCD-EFGH-JK" */
export const formatNoteCode = (code: string) =>
  code.length === 10 ? `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}` : code;

/** Rows per page of one copy: first page up to 10, then up to 32 each. Empty list → one page with blank rows. */
export function paginate<T>(items: T[]): T[][] {
  if (items.length <= FIRST_PAGE_ROWS) return [items];
  const pages: T[][] = [items.slice(0, FIRST_PAGE_ROWS)];
  for (let i = FIRST_PAGE_ROWS; i < items.length; i += NEXT_PAGE_ROWS) pages.push(items.slice(i, i + NEXT_PAGE_ROWS));
  return pages;
}

export interface NoteParty { name: string; company?: string | null; building?: string | null; address: string; emirate?: string | null }

export interface NoteCopy {
  kind: 'receiver' | 'return';
  /** Drop-off number on multi-stop jobs (1-based among drop-offs), else null. */
  dropNo: number | null;
  dropCount: number;
  to: NoteParty;
  /** Items with their number in the full list. */
  items: { no: number; item: NoteItem }[];
}

/** One receiver + return copy per delivery point. */
export function noteCopies(d: NoteData): NoteCopy[] {
  const all = (d.note?.items || []).map((item, i) => ({ no: item.no ?? i + 1, item }));
  const drops = d.job.job_kind !== 'one_way'
    ? (d.stops || []).filter((s) => s.kind === 'drop' && !s.skipped)
    : [];
  const targets: { to: NoteParty; seq: number | null }[] = drops.length
    ? drops.map((s) => ({
        seq: s.seq,
        to: { name: s.contact_name || '', company: s.company, building: s.building, address: s.address || '', emirate: s.emirate },
      }))
    : [{
        seq: null,
        to: { name: d.job.recipient_name, company: d.job.delivery_company, building: d.job.delivery_building,
              address: d.job.delivery_location, emirate: d.job.delivery_emirate },
      }];
  const out: NoteCopy[] = [];
  targets.forEach((t, i) => {
    const items = t.seq == null ? all : all.filter((x) => x.item.stop_seq == null || x.item.stop_seq === t.seq);
    const dropNo = drops.length > 1 ? i + 1 : null;
    out.push({ kind: 'receiver', dropNo, dropCount: drops.length, to: t.to, items });
    out.push({ kind: 'return', dropNo, dropCount: drops.length, to: t.to, items });
  });
  return out;
}

/** Number of printed A4 sheets for this note (for tests and the on-screen hint). */
export const notePageCount = (d: NoteData) =>
  noteCopies(d).reduce((n, c) => n + paginate(c.items).length, 0);

// ---------- formatting ----------
const fmt = (iso: string | Date | null | undefined, tz: string, withTime = true) => {
  if (!iso) return '';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, day: 'numeric', month: 'short', year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}),
  }).format(d);
};

const pickupWhen = (d: NoteData, tz: string) => {
  const { pickup_window_start: s, pickup_window_end: e, scheduled_pickup_at: at } = d.job;
  if (s && e) {
    const end = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(e));
    return `${fmt(s, tz)}–${end}`;
  }
  return fmt(s || at, tz);
};

// ---------- pieces ----------
function L({ en, ar }: { en: string; ar: string }) {
  return (
    <span className="dn-l">
      <span className="dn-l-en">{en}</span>
      <span className="dn-l-ar" lang="ar" dir="rtl">{ar}</span>
    </span>
  );
}

function Line({ en, ar, value, grow }: { en: string; ar: string; value?: ReactNode; grow?: boolean }) {
  return (
    <div className={`dn-line${grow ? ' dn-grow' : ''}`}>
      <L en={en} ar={ar} />
      <span className="dn-line-v" dir="auto">{value}</span>
    </div>
  );
}

const Box = ({ checked }: { checked?: boolean }) => <span className={`dn-box${checked ? ' dn-box-on' : ''}`}>{checked ? '✓' : ''}</span>;

function PartyBox({ en, ar, p }: { en: string; ar: string; p: NoteParty }) {
  const place = [p.building, p.address].filter(Boolean).join(', ');
  return (
    <div className="dn-party">
      <div className="dn-party-h"><L en={en} ar={ar} /></div>
      <div className="dn-party-name" dir="auto">{p.name || ' '}</div>
      {p.company ? <div className="dn-party-co" dir="auto">{p.company}</div> : null}
      <div className="dn-party-addr" dir="auto">{place}{p.emirate && !place.includes(p.emirate) ? `, ${p.emirate}` : ''}</div>
    </div>
  );
}

function Header({ d, ctx, copy, page, pages, compact, t }: {
  d: NoteData; ctx: NoteContext; copy: NoteCopy; page: number; pages: number; compact?: boolean; t: NoteTemplate;
}) {
  const url = `${ctx.verifyBase.replace(/\/$/, '')}/v/${d.note_code}`;
  return (
    <>
      <div className={`dn-head${compact ? ' dn-head-c' : ''}`}>
        <div className="dn-brand">
          {ctx.logoUrl ? <img src={ctx.logoUrl} alt="" className="dn-logo" /> : null}
          <div>
            <div className="dn-brand-name">{ctx.brand}</div>
            <div className="dn-title">Delivery Note &amp; Acknowledgement of Receipt</div>
            {t.arabic ? <div className="dn-title-ar" lang="ar" dir="rtl">إشعار تسليم وإقرار استلام</div> : null}
          </div>
        </div>
        <div className="dn-qr">
          <QRCodeSVG value={url} size={256} level="M" marginSize={0} className="dn-qr-svg" />
          <div className="dn-code">{formatNoteCode(d.note_code)}</div>
        </div>
      </div>
      <div className={`dn-band${copy.kind === 'return' ? ' dn-band-return' : ''}`}>
        <span className="dn-band-copy">
          {copy.kind === 'receiver'
            ? <>RECEIVER’S COPY{t.arabic ? <> · <span lang="ar" dir="rtl">نسخة المستلم</span></> : null}</>
            : <>RETURN COPY: SIGN AND RETURN{t.arabic ? <> · <span lang="ar" dir="rtl">نسخة الإرجاع: توقيع وإعادة</span></> : null}</>}
          {copy.dropNo ? ` · Drop-off ${copy.dropNo} of ${copy.dropCount}` : ''}
        </span>
        <span>{d.job.job_ref || ''}</span>
        <span>Page {page} of {pages}</span>
      </div>
    </>
  );
}

function Table({ rows, blanks, showTotal, all, cols }: {
  rows: { no: number; item: NoteItem }[]; blanks: number; showTotal: boolean; all: { no: number; item: NoteItem }[]; cols: boolean;
}) {
  const lastNo = rows.length ? rows[rows.length - 1].no : 0;
  const totalPages = all.reduce((n, x) => n + x.item.pages * x.item.copies, 0);
  const totalCopies = all.reduce((n, x) => n + x.item.copies, 0);
  return (
    <table className="dn-table">
      <colgroup><col style={{ width: '9mm' }} /><col />{cols ? <><col style={{ width: '24mm' }} /><col style={{ width: '17mm' }} /><col style={{ width: '17mm' }} /></> : null}</colgroup>
      <thead>
        <tr>
          <th><L en="No." ar="رقم" /></th>
          <th className="dn-left"><L en="Document description" ar="وصف المستند" /></th>
          {cols ? <>
            <th><L en="Original / Copy" ar="أصل / نسخة" /></th>
            <th><L en="Copies" ar="النسخ" /></th>
            <th><L en="Pages" ar="الصفحات" /></th>
          </> : null}
        </tr>
      </thead>
      <tbody>
        {rows.map(({ no, item }) => (
          <tr key={no}>
            <td>{no}</td>
            <td className="dn-left dn-desc" dir="auto">{item.description}</td>
            {cols ? <>
              <td>{item.original ? 'Original' : 'Copy'}</td>
              <td>{item.copies}</td>
              <td>{item.pages > 0 ? item.pages : ''}</td>
            </> : null}
          </tr>
        ))}
        {Array.from({ length: blanks }, (_, i) => (
          <tr key={`b${i}`} className="dn-blank"><td>{lastNo + i + 1}</td><td />{cols ? <><td /><td /><td /></> : null}</tr>
        ))}
      </tbody>
      {showTotal && all.length > 0 ? (
        <tfoot>
          <tr>
            <td />
            <td className="dn-left">Total: {all.length} document{all.length === 1 ? '' : 's'}</td>
            {cols ? <>
              <td />
              <td>{totalCopies}</td>
              <td>{totalPages > 0 ? totalPages : ''}</td>
            </> : null}
          </tr>
        </tfoot>
      ) : null}
    </table>
  );
}

function Signatures({ t }: { t: NoteTemplate }) {
  const recv = t.sender_sign ? '2' : '1';
  return (
    <>
      {t.sender_sign ? (
        <div className="dn-sign">
          <div className="dn-sign-h"><L en="1. Released by sender" ar="١. سُلّم من المرسل" /></div>
          <div className="dn-sign-cols">
            <Line en="Name" ar="الاسم" />
            <Line en="Signature" ar="التوقيع" />
            <Line en="Date & time" ar="التاريخ والوقت" />
          </div>
        </div>
      ) : null}
      <div className="dn-recv">
        <div className="dn-sign-h"><L en={`${recv}. Received by`} ar={recv === '2' ? '٢. استلمه' : '١. استلمه'} /></div>
        <div className="dn-recv-body">
          <div className="dn-recv-lines">
            <Line en="Printed name" ar="الاسم" />
            {t.job_title ? <Line en="Job title" ar="المسمى الوظيفي" /> : null}
            <Line en="Signature" ar="التوقيع" />
            <Line en="Date & time" ar="التاريخ والوقت" />
            {t.outcome_ticks ? (
              <div className="dn-ticks">
                <div><Box /> <L en="Received sealed and intact" ar="استُلم مختوماً وسليماً" /></div>
                <div className="dn-tick-line"><Box /> <L en="Received with remarks" ar="استُلم مع ملاحظات" /><span className="dn-fill" /></div>
                <div className="dn-tick-line"><Box /> <L en="Refused / not delivered. Reason" ar="رُفض / لم يُسلّم. السبب" /><span className="dn-fill" /></div>
              </div>
            ) : null}
          </div>
          {t.stamp ? <div className="dn-stamp"><L en="Company stamp" ar="ختم الشركة" /></div> : null}
        </div>
      </div>
    </>
  );
}

function Footer({ d, ctx, t }: { d: NoteData; ctx: NoteContext; t: NoteTemplate }) {
  const host = ctx.verifyBase.replace(/^https?:\/\//, '').replace(/\/$/, '');
  return (
    <div className="dn-foot">
      <div>
        Digital chain of custody: scan the QR code or enter code <b>{formatNoteCode(d.note_code)}</b> at <b>{host}/v</b>.
        Each handover is code-verified with time and GPS.
      </div>
      {t.arabic ? (
        <div className="dn-foot-ar" lang="ar" dir="rtl">
          سجل التسليم الرقمي: امسح رمز QR أو أدخل الرمز في الموقع. كل تسليم موثّق برمز وبالوقت والموقع.
        </div>
      ) : null}
      <div className="dn-foot-meta">
        Printed {fmt(ctx.printedAt, ctx.timeZone)}
        {d.note?.updated_at ? ` · List last changed ${fmt(d.note.updated_at, ctx.timeZone)}` : ''}
      </div>
    </div>
  );
}

// ---------- pages ----------
export function NotePages({ data, ctx }: { data: NoteData; ctx: NoteContext }) {
  useEffect(() => { ensureNoteFonts(); }, []);
  const copies = noteCopies(data);
  const from: NoteParty = {
    name: data.job.sender_name, company: data.job.pickup_company, building: data.job.pickup_building,
    address: data.job.pickup_location, emirate: data.job.pickup_emirate,
  };
  const when = pickupWhen(data, ctx.timeZone);
  const n = data.note || { items: [] };
  const t = normalizeNoteTemplate(data.org?.settings?.delivery_note);
  const driver = t.driver_name && data.driver?.full_name
    ? `${data.driver.full_name}${data.driver.vehicle_plate ? ` · ${data.driver.vehicle_plate}` : ''}`
    : '';

  return (
    <div className={`dn-print${t.arabic ? '' : ' dn-no-ar'}`}>
      <style>{NOTE_CSS}</style>
      {copies.map((copy, ci) => {
        const pages = paginate(copy.items);
        return pages.map((rows, pi) => (
          <section className="dn-page" key={`${ci}-${pi}`}>
            <Header d={data} ctx={ctx} copy={copy} page={pi + 1} pages={pages.length} compact={pi > 0} t={t} />
            {pi === 0 ? (
              <>
                <div className="dn-parties">
                  <PartyBox en="From (sender)" ar="من (المرسل)" p={from} />
                  <PartyBox en="To (receiver)" ar="إلى (المستلم)" p={copy.to} />
                </div>
                {t.references ? <div className="dn-refs">
                  <Line en="Your reference" ar="مرجعكم" value={data.job.client_reference || ''} grow />
                  <Line en="Matter no." ar="رقم القضية / الملف" value={n.matter_ref || ''} grow />
                  <Line en="Envelope / seal no." ar="رقم الظرف / الختم" value={n.envelope_no || ''} grow />
                  <div className="dn-line dn-sealed"><Box checked={!!n.sealed} /> <L en="Sealed" ar="مختوم" /></div>
                </div> : null}
                <div className="dn-meta">
                  Booked {fmt(data.job.created_at, ctx.timeZone, false)}{when ? ` · Pickup ${when}` : ''}{driver ? ` · Driver ${driver}` : ''}
                </div>
              </>
            ) : (
              <div className="dn-cont"><L en="Schedule of documents (continued)" ar="قائمة المستندات (تابع)" /></div>
            )}
            <Table rows={rows} blanks={blankRows(copy.items, t)} showTotal={pi === pages.length - 1} all={copy.items} cols={t.copy_columns} />
            {pi < pages.length - 1 ? <div className="dn-more">Continued on the next page{t.arabic ? ' · يتبع في الصفحة التالية' : ''}</div> : null}
            {n.notes && pi === 0 ? <div className="dn-notes" dir="auto"><b>Notes:</b> {n.notes}</div> : null}
            {pi === 0 ? <Signatures t={t} /> : <div className="dn-spacer" />}
            <Footer d={data} ctx={ctx} t={t} />
          </section>
        ));
      })}
    </div>
  );
}

/** Loads the Arabic web font once. Printing never waits more than 3 s for it. */
export function ensureNoteFonts() {
  if (typeof document === 'undefined' || document.getElementById('dn-font')) return;
  const link = document.createElement('link');
  link.id = 'dn-font';
  link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;600&display=swap';
  document.head.appendChild(link);
}

/** Wait for fonts and images (logo), at most 3 s, then print. */
export async function printNote() {
  const ready = Promise.all([
    (document as Document & { fonts?: FontFaceSet }).fonts?.ready ?? Promise.resolve(),
    ...Array.from(document.querySelectorAll<HTMLImageElement>('.dn-print img')).map((img) =>
      img.complete ? Promise.resolve() : new Promise((r) => { img.onload = img.onerror = () => r(undefined); })),
  ]);
  await Promise.race([ready, new Promise((r) => setTimeout(r, 3000))]);
  window.print();
}

// ---------- styles (mm based, self-contained) ----------
export const NOTE_CSS = `
.dn-print { --dn-ink:#111; --dn-mute:#555; --dn-rule:#222; --dn-soft:#bbb;
  font-family: Inter, "IBM Plex Sans Arabic", system-ui, -apple-system, "Segoe UI", Arial, sans-serif;
  color: var(--dn-ink); }
.dn-print *, .dn-print *::before, .dn-print *::after { box-sizing: border-box; }
.dn-page { width: 210mm; height: 297mm; padding: 11mm 12mm 10mm; background: #fff; overflow: hidden;
  display: flex; flex-direction: column; gap: 1.8mm; font-size: 8.6pt; line-height: 1.25; position: relative; }
.dn-l { display: inline-flex; flex-direction: column; line-height: 1.1; }
.dn-l-en { font-weight: 600; font-size: 7.4pt; text-transform: uppercase; letter-spacing: .02em; color: var(--dn-mute); }
.dn-l-ar { font-family: "IBM Plex Sans Arabic", "Geeza Pro", "Noto Naskh Arabic", Tahoma, sans-serif; font-size: 7.4pt; color: var(--dn-mute); }
.dn-head { display: flex; justify-content: space-between; align-items: flex-start; height: 27mm; flex: none; }
.dn-head-c { height: 22mm; }
.dn-brand { display: flex; gap: 3mm; align-items: flex-start; min-width: 0; }
.dn-logo { width: 13mm; height: 13mm; object-fit: cover; border-radius: 2mm; }
.dn-brand-name { font-weight: 800; font-size: 13pt; letter-spacing: .02em; text-transform: uppercase; }
.dn-title { font-weight: 700; font-size: 12pt; margin-top: 1mm; }
.dn-title-ar { font-family: "IBM Plex Sans Arabic", "Geeza Pro", Tahoma, sans-serif; font-weight: 600; font-size: 11pt; text-align: left; }
.dn-qr { display: flex; flex-direction: column; align-items: center; gap: 1mm; flex: none; }
.dn-qr-svg { width: 22mm !important; height: 22mm !important; }
.dn-head-c .dn-qr-svg { width: 17mm !important; height: 17mm !important; }
.dn-code { font-family: ui-monospace, Menlo, Consolas, monospace; font-weight: 700; font-size: 8pt; letter-spacing: .04em; }
.dn-band { display: flex; justify-content: space-between; gap: 3mm; background: #111; color: #fff; padding: 1.6mm 3mm;
  font-weight: 700; font-size: 8.6pt; flex: none; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.dn-band-return { background: #fff; color: #111; outline: .6mm solid #111; outline-offset: -.6mm; }
.dn-band [lang=ar] { font-family: "IBM Plex Sans Arabic", "Geeza Pro", Tahoma, sans-serif; }
.dn-parties { display: grid; grid-template-columns: 1fr 1fr; gap: 3mm; height: 27mm; flex: none; }
.dn-party { border: .3mm solid var(--dn-rule); padding: 2mm 2.5mm; overflow: hidden; }
.dn-party-h { margin-bottom: 1mm; }
.dn-party-name { font-weight: 700; font-size: 10pt; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dn-party-co { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dn-party-addr { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.dn-refs { display: flex; gap: 3mm; align-items: flex-end; flex: none; }
.dn-line { display: flex; align-items: flex-end; gap: 2mm; min-height: 8mm; }
.dn-grow { flex: 1; min-width: 0; }
.dn-line-v { flex: 1; border-bottom: .25mm solid var(--dn-rule); min-height: 4.6mm; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dn-sealed { flex: none; align-items: center; }
.dn-meta { color: var(--dn-mute); font-size: 7.8pt; flex: none; }
.dn-cont { flex: none; }
.dn-box { display: inline-flex; width: 3.8mm; height: 3.8mm; border: .3mm solid var(--dn-rule); align-items: center; justify-content: center; font-size: 8pt; font-weight: 700; flex: none; vertical-align: middle; }
.dn-table { width: 100%; border-collapse: collapse; table-layout: fixed; flex: none; }
.dn-table th, .dn-table td { border: .25mm solid var(--dn-rule); padding: 0 1.6mm; height: 6.3mm; text-align: center; vertical-align: middle; }
.dn-table th { height: 9mm; background: #f2f2f2; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.dn-table .dn-left { text-align: left; }
.dn-desc { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dn-table tfoot td { font-weight: 700; }
.dn-blank td:first-child { color: var(--dn-soft); }
.dn-more { text-align: right; font-style: italic; color: var(--dn-mute); flex: none; }
.dn-notes { border: .25mm dashed var(--dn-soft); padding: 1.2mm 2mm; max-height: 10mm; overflow: hidden; flex: none; }
.dn-sign { flex: none; }
.dn-sign-cols { display: grid; grid-template-columns: 1.2fr 1.2fr 1fr; gap: 4mm; }
.dn-no-ar .dn-l-ar { display: none; }
.dn-sign, .dn-recv { border: .3mm solid var(--dn-rule); padding: 1.6mm 2.5mm 2mm; }
.dn-sign-h { display: flex; justify-content: space-between; align-items: flex-start; gap: 2mm; }
.dn-sign .dn-line { min-height: 6.6mm; }
.dn-recv { flex: none; border-width: .5mm; }
.dn-recv-body { display: flex; gap: 4mm; }
.dn-recv-lines { flex: 1; min-width: 0; }
.dn-recv .dn-line { min-height: 7mm; }
.dn-stamp { width: 50mm; height: 32mm; border: .3mm dashed var(--dn-mute); display: flex; align-items: flex-start; justify-content: center; padding-top: 1.5mm; flex: none; margin-top: 2mm; text-align: center; }
.dn-ticks { display: flex; flex-direction: column; gap: 1.6mm; margin-top: 2mm; }
.dn-ticks > div { display: flex; align-items: center; gap: 1.6mm; }
.dn-ticks .dn-l { flex-direction: row; gap: 1.6mm; align-items: baseline; }
.dn-tick-line .dn-fill { flex: 1; border-bottom: .25mm solid var(--dn-rule); height: 4mm; }
.dn-spacer { flex: 1; }
.dn-foot { margin-top: auto; border-top: .3mm solid var(--dn-rule); padding-top: 1.6mm; font-size: 7.4pt; color: #333; flex: none; }
.dn-foot-ar { font-family: "IBM Plex Sans Arabic", "Geeza Pro", Tahoma, sans-serif; }
.dn-foot-meta { color: var(--dn-mute); margin-top: .6mm; }
@media screen {
  .dn-print { display: flex; flex-direction: column; align-items: center; gap: 16px; }
  .dn-page { zoom: var(--dn-zoom, 1); box-shadow: 0 1px 3px rgba(0,0,0,.12), 0 8px 24px rgba(0,0,0,.08); }
}
@media print {
  @page { size: A4; margin: 0; }
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
  /* App shells make html / body / #root a fixed-height scroll box, which would clip printing to one sheet. */
  html, body, #root, #root > div { height: auto !important; min-height: 0 !important; overflow: visible !important; }
  .dn-noprint { display: none !important; }
  .dn-preview { padding: 0 !important; margin: 0 !important; max-width: none !important; background: #fff !important; }
  .dn-print { display: block; }
  .dn-page { page-break-after: always; break-after: page; zoom: 1; box-shadow: none; }
  .dn-page:last-child { page-break-after: auto; break-after: auto; }
}
`;
