import { supabase } from './supabase';
import type { OrgProfile } from './org';
import type { NoteBody, NoteData, NoteItem } from './deliveryNoteRender';

// ==========================================
// Delivery note: /:token/note (print + edit) and /v/:code (public check)
// ==========================================
// RPCs in nokael-concierge-V2/supabase-delivery-note.sql. Only the sender,
// booker and pickup-stop links open the note; the QR on the paper carries the
// public note_code, never a link token (those show handover codes).

export type NoteError = 'not_found' | 'off' | 'cancelled' | 'returned' | 'expired';

export type NoteResult =
  | { ok: true; data: NoteData; org: OrgProfile | null }
  | { ok: false; error: NoteError; org: OrgProfile | null };

export const notePath = (token: string) => `/${token}/note`;

export async function getDeliveryNote(token: string): Promise<NoteResult> {
  if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('mock')) return mockNote();
  const { data, error } = await supabase.rpc('get_delivery_note', { p_token: token });
  if (error) throw error;
  const d = data as (NoteData & { org: OrgProfile | null; error?: NoteError }) | null;
  if (!d) return { ok: false, error: 'not_found', org: null };
  if (d.error) return { ok: false, error: d.error, org: d.org ?? null };
  return { ok: true, data: d, org: d.org ?? null };
}

/** Saves the documents list; returns the cleaned list. Throws Error with a readable message. */
export async function saveNoteItems(token: string, body: Omit<NoteBody, 'updated_at' | 'updated_by'>): Promise<NoteBody> {
  if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('mock')) {
    return { ...body, items: body.items.map(cleanItem), updated_at: new Date().toISOString(), updated_by: 'client' };
  }
  const { data, error } = await supabase.rpc('client_set_note_items', { p_token: token, p_payload: body });
  if (error) throw new Error(readableNoteError(error.message));
  return data as NoteBody;
}

export function markNotePrinted(token: string) {
  if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('mock')) return;
  supabase.rpc('delivery_note_printed', { p_token: token }).then(() => undefined, () => undefined);
}

export function readableNoteError(msg: string): string {
  const m = /^(note_\w+):\s*(.*)$/.exec(msg || '');
  if (!m) return 'Could not save. Check your connection and try again.';
  if (m[1] === 'note_denied') return 'This link can’t change the documents list.';
  const text = m[2].trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const cleanItem = (i: NoteItem): NoteItem => ({
  description: i.description.trim(),
  original: i.original,
  copies: i.copies,
  pages: i.pages,
  stop_seq: i.stop_seq ?? null,
});

// ---------- public check page ----------
export interface NoteCheck {
  org: OrgProfile | null;
  job_ref: string | null;
  status: string;
  job_kind: string;
  pickup_emirate: string | null;
  delivery_emirate: string | null;
  booked_at: string | null;
  handovers: { client_pickup_at: string | null; driver_pickup_at: string | null; driver_delivery_at: string | null; client_delivery_at: string | null };
  stops: { seq: number; kind: 'pickup' | 'drop'; emirate: string | null; handed_at: string | null; skipped: boolean }[] | null;
  item_count: number;
  total_pages: number;
  envelope_no: string | null;
  sealed: boolean;
  list_updated_at: string | null;
  certificate: boolean;
}

export async function verifyNote(code: string): Promise<NoteCheck | null> {
  if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('mock')) return mockCheck();
  const { data, error } = await supabase.rpc('verify_delivery_note', { p_code: code });
  if (error) throw error;
  return (data as NoteCheck | null) ?? null;
}

/** Normalises typed codes: "abcd efgh-jk" → "ABCDEFGHJK". */
export const normNoteCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

// ---------- dev mocks (?mock=1, ?mock=multi, ?mock=long, ?mock=empty, ?mock=locked, ?mock=receiver, ?mock=booking) ----------
function mockNote(): NoteResult {
  const kind = new URLSearchParams(window.location.search).get('mock') || '1';
  const items: NoteItem[] = kind === 'booking' ? [{ description: 'legal document -Contractual', original: true, copies: 1, pages: 0, stop_seq: null, default: true }] : kind === 'empty' ? [] : Array.from({ length: kind === 'long' ? 15 : 5 }, (_, i) => ({
    description: ['Share Purchase Agreement (signed)', 'Power of Attorney, notarised', 'Board resolution', 'عقد إيجار موقّع', 'Court filing bundle, Case 1182/2026'][i % 5] + (i >= 5 ? ` (${i + 1})` : ''),
    original: i % 3 !== 2,
    copies: i % 4 === 0 ? 2 : 1,
    pages: [14, 3, 2, 6, 120][i % 5],
    stop_seq: kind === 'multi' ? [2, 3, null, 4, 2][i % 5] : null,
  }));
  const multi = kind === 'multi';
  const data: NoteData = {
    party: kind === 'receiver' ? 'receiver' : 'sender',
    editable: kind !== 'locked' && kind !== 'receiver',
    note_code: 'K7QM4ZP9XR',
    note: { items, envelope_no: 'E-118', sealed: true, matter_ref: 'LIT-2026-0412', notes: kind === 'long' ? 'Deliver to the registry counter only.' : null, updated_at: new Date(Date.now() - 36e5).toISOString(), updated_by: 'client' },
    printed_at: null,
    job: {
      id: 'mock', job_ref: 'NOK-12345678', status: kind === 'locked' ? 'driver_pickup' : 'pending', job_kind: multi ? 'multi_stop' : 'one_way',
      created_at: new Date(Date.now() - 864e5).toISOString(), client_reference: 'PO-77812',
      sender_name: 'Sara Al Mansoori', pickup_company: 'Al Noor Advocates & Legal Consultants', pickup_building: 'Office 1204, Index Tower',
      pickup_location: 'Al Mustaqbal St, DIFC, Dubai', pickup_emirate: 'Dubai',
      recipient_name: 'Registry Clerk', delivery_company: 'ADGM Courts', delivery_building: 'Al Maqam Tower, 9th floor',
      delivery_location: 'ADGM Square, Al Maryah Island, Abu Dhabi', delivery_emirate: 'Abu Dhabi',
      pickup_window_start: new Date(Date.now() + 36e5).toISOString(), pickup_window_end: new Date(Date.now() + 2 * 36e5).toISOString(),
    },
    stops: multi ? [
      { seq: 1, kind: 'pickup', contact_name: 'Sara Al Mansoori', company: 'Al Noor Advocates', address: 'DIFC, Dubai', emirate: 'Dubai' },
      { seq: 2, kind: 'drop', contact_name: 'Registry Clerk', company: 'ADGM Courts', building: 'Al Maqam Tower', address: 'Al Maryah Island', emirate: 'Abu Dhabi' },
      { seq: 3, kind: 'drop', contact_name: 'Omar Haddad', company: 'Haddad & Co', address: 'Al Khan, Sharjah', emirate: 'Sharjah' },
      { seq: 4, kind: 'drop', contact_name: 'Front desk', company: 'Emirates NBD Legal', address: 'Deira, Dubai', emirate: 'Dubai' },
    ] : null,
    driver: { full_name: 'Imran Khan', vehicle_plate: 'DXB P 48213' },
  };
  return { ok: true, data, org: null };
}

function mockCheck(): NoteCheck {
  const t = (h: number) => new Date(Date.now() - h * 36e5).toISOString();
  return {
    org: null, job_ref: 'NOK-12345678', status: 'completed', job_kind: 'one_way', pickup_emirate: 'Dubai', delivery_emirate: 'Abu Dhabi',
    booked_at: t(30), handovers: { client_pickup_at: t(5), driver_pickup_at: t(5), driver_delivery_at: t(3), client_delivery_at: t(3) },
    stops: null, item_count: 5, total_pages: 159, envelope_no: 'E-118', sealed: true, list_updated_at: t(6), certificate: true,
  };
}
