import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, Pencil, Printer } from 'lucide-react';
import { formatUAETime } from '@/src/lib/utils';
import { getDeliveryNote, notePath } from '@/src/lib/deliveryNote';
import type { NoteData } from '@/src/lib/deliveryNoteRender';
import type { TrackView } from './model';
import { Card } from './common';

/**
 * "Delivery note" card on the sender's and booker's Booked / Live screens,
 * until pickup. Loads get_delivery_note once per page load; shows nothing when
 * the job has no note (off, cancelled) or the link isn't the sender / booker.
 */
/** The job's delivery note while it can still be printed (sender / booker links, before pickup). */
export function useDeliveryNote(v: TrackView, token: string): NoteData | null {
  const allowed = v.tokenParty === 'sender' || v.tokenParty === 'booker';
  const [note, setNote] = useState<NoteData | null>(null);
  useEffect(() => {
    if (!allowed || !token) return;
    let live = true;
    getDeliveryNote(token).then((r) => { if (live && r.ok) setNote(r.data); }, () => undefined);
    return () => { live = false; };
  }, [allowed, token]);
  return allowed && note && note.job.status === 'pending' ? note : null;
}

/** "Documents as described at booking · Not printed yet". */
export function noteSummary(note: NoteData): string {
  const n = note.note?.items?.length || 0;
  const fromBooking = n === 1 && !!note.note.items[0].default;
  return `${fromBooking ? 'Documents as described at booking' : n ? `${n} document${n === 1 ? '' : 's'} listed` : 'No documents listed yet'}${
    note.printed_at ? ` · Printed ${formatUAETime(note.printed_at)}` : ' · Not printed yet'}`;
}

/** Print + edit buttons. */
export function NoteButtons({ note, token }: { note: NoteData; token: string }) {
  const n = note.note?.items?.length || 0;
  const qs = new URLSearchParams(window.location.search).has('mock') ? '?mock=1' : '';
  return (
    <div className="grid grid-cols-2 gap-2">
      <Link to={`${notePath(token)}${qs}`} className="h-11 rounded-xl bg-nokael-primary text-white font-semibold flex items-center justify-center gap-2 text-[14px]">
        <Printer className="w-4 h-4" /> Print note
      </Link>
      {note.editable ? (
        <Link to={`${notePath(token)}${qs ? `${qs}&` : '?'}edit=1`} className="h-11 rounded-xl border border-nokael-border font-semibold text-nokael-primary flex items-center justify-center gap-2 text-[14px]">
          <Pencil className="w-4 h-4" /> {n ? 'Edit list' : 'List documents'}
        </Link>
      ) : null}
    </div>
  );
}

export default function NoteCard({ v, token }: { v: TrackView; token: string }) {
  const note = useDeliveryNote(v, token);
  if (!note) return null;
  return (
    <Card className="space-y-3">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-xl bg-nokael-primary/10 flex items-center justify-center shrink-0">
          <FileText className="w-5 h-5 text-nokael-primary" />
        </span>
        <div className="min-w-0">
          <p className="font-semibold text-nokael-primary">Delivery note</p>
          <p className="text-[13px] text-nokael-text-muted">{noteSummary(note)}</p>
        </div>
      </div>
      <p className="text-[13px] text-nokael-primary">Print 2 copies on A4 and hand them to the driver with the documents. The receiver signs and stamps one.</p>
      <NoteButtons note={note} token={token} />
    </Card>
  );
}
