import { CheckCircle2, Download, MapPin, Undo2 } from 'lucide-react';
import { LINK_EXPIRY_HOURS } from '@/src/lib/constants';
import { downloadCocPdf } from '@/src/lib/cocPdf';
import CustodyTimeline from '../CustodyTimeline';
import AfterDelivery from '../AfterDelivery';
import { Card, Collapsible, DispatchRow, TripTimeline, WaitingSummary, type ScreenProps } from './common';
import { PaymentCard } from './parts';

/** Delivered: the custody timeline, the certificate, review and re-book. No map. */
export default function DeliveredScreen({ v, d, token }: ScreenProps) {
  const { job } = v;
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <span className="w-12 h-12 rounded-full bg-nokael-success/10 flex items-center justify-center shrink-0">
          <CheckCircle2 className="w-7 h-7 text-nokael-success" />
        </span>
        <div className="min-w-0">
          <h1 className="text-[28px] font-bold tracking-[-0.02em] text-nokael-primary leading-tight">{v.title}</h1>
          <p className="text-[15px] text-nokael-text-muted mt-1">
            {v.sub}{!v.multi && job.recipient_name ? ` Received by ${job.recipient_name}.` : ''}
          </p>
        </div>
      </div>

      <WaitingSummary v={v} />

      <Card><CustodyTimeline job={job} compact /></Card>

      <section className="rounded-2xl border border-nokael-success/30 bg-nokael-success/[0.04] p-4 space-y-4">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-nokael-success/10 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5 text-nokael-success" />
          </span>
          <div>
            <p className="font-semibold text-nokael-primary">Chain of Custody certificate</p>
            <p className="text-[13px] text-nokael-text-muted">Every handover, time-stamped, code-verified and GPS-located.</p>
            <p className="text-[12px] text-nokael-text-muted mt-1">
              This tracking page closes {LINK_EXPIRY_HOURS} hours after delivery. Your certificate stays at{' '}
              <a href={`/${token}/certificate`} className="underline">its own link</a>.
            </p>
          </div>
        </div>
        <button onClick={() => downloadCocPdf(job, d.driver, d.pod)} className="pill-primary w-full !bg-nokael-success">
          <Download className="w-5 h-5" /> Download COC (PDF)
        </button>
      </section>

      {/* Review (also pops up once), re-book, install */}
      <AfterDelivery token={token} staff={d.staffView} party={v.party} hideReview={d.review.open} />

      {v.party === 'booker' && job.payment && <PaymentCard payment={job.payment} jobRef={job.job_ref} />}

      <Collapsible title="Trip details" icon={<MapPin className="w-4 h-4 text-nokael-accent" />}>
        <TripTimeline v={v} />
      </Collapsible>

      <DispatchRow v={v} primary={false} />
    </div>
  );
}

/** Cancelled or returning to sender: same text as before, with the trip and dispatch. */
export function ClosedScreen({ v }: ScreenProps) {
  const { job } = v;
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[28px] font-bold tracking-[-0.02em] text-nokael-primary leading-tight">
            {job.status === 'returned' ? 'Returning to sender' : 'Job cancelled'}
          </h1>
          <p className="text-[15px] text-nokael-text-muted mt-1">
            {job.status === 'returned'
              ? 'The package could not be delivered and is on its way back. Dispatch will be in touch.'
              : job.cancellation_reason || 'This job has been cancelled. Contact dispatch if this is unexpected.'}
          </p>
        </div>
        <Undo2 className="w-6 h-6 text-amber-500 shrink-0 mt-2" />
      </div>
      <Card><TripTimeline v={v} /></Card>
      <WaitingSummary v={v} />
      <Card><CustodyTimeline job={job} compact /></Card>
      <DispatchRow v={v} />
    </div>
  );
}
