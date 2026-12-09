import { Clock, KeyRound } from 'lucide-react';
import { formatClock } from '@/src/lib/utils';
import { shortPlace } from '@/src/lib/place';
import CustodyTimeline from '../CustodyTimeline';
import {
  CallButtons, Card, CodeUsedNote, Collapsible, DispatchRow, DriverRow, NotifyButton, OwnCodeRow, PolicyLine, ReadyButton,
  SharePin, TripTimeline, WaitingSummary, type ScreenProps,
} from './common';
import { BookerCodes, PaymentCard, WaitTimer } from './parts';
import type { PhaseInfo } from './phase';
import NoteCard, { useDeliveryNote } from './NoteCard';
import { BeforeHead, NextAction, NoteLine, PaymentLine, hasBeforeTime } from './BeforePickup';

/** Booked, or tracking not open yet: no map — there is nothing to track. */
export default function BookedScreen({ v, d, token, p }: ScreenProps & { p: PhaseInfo }) {
  const { job } = v;
  const openNoGps = !!job.driver_id && v.live && !v.hasDriverPos;
  const sub = openNoGps
    ? `Tracking is open. Live location appears once ${v.driverFirst || 'your driver'} starts moving.`
    // The card below says when tracking starts, so the line under the title doesn't repeat it.
    : job.driver_id && !v.live && job.tracking_opens_at && !v.multi
      ? `${v.driverFirst || 'Your driver'} will collect from ${shortPlace(job.pickup_location, job.pickup_emirate)}.`
      : v.sub;
  // The recipient's code waits until the driver is close to them (it is in Trip details).
  const recipientEarly = !v.multi && v.party === 'recipient';

  // One-way jobs before the driver reaches pickup: when, get ready, what happens next.
  const before = !v.multi && v.isActive && v.stage <= 1 && !job.driver_arrived_pickup_at && !v.waitingNow && !openNoGps;
  const note = useDeliveryNote(v, token);
  if (before) {
    const notePending = !!note && !note.printed_at;
    const senderNotReady = v.party === 'sender' && !job.sender_ready_at;
    const notifyIsMain = !notePending && !senderNotReady && d.push.state === 'off';
    return (
      <div className="space-y-4">
        {hasBeforeTime(v) ? <BeforeHead v={v} /> : (
          <div>
            <h1 className="text-[28px] font-bold tracking-[-0.02em] text-nokael-primary leading-tight">{v.title}</h1>
            <p className="text-[15px] text-nokael-text-muted mt-1">{sub}</p>
          </div>
        )}

        {job.driver_id && (
          <Card className="space-y-4">
            <DriverRow v={v} />
            <CallButtons v={v} />
          </Card>
        )}

        <NextAction v={v} d={d} token={token} note={note} />
        <ReadyButton v={v} d={d} quiet={notePending} />

        {v.showOtpCard && !recipientEarly && <OwnCodeRow v={v} d={d} />}
        {v.showOtpCard && recipientEarly && (
          <p className="flex items-start gap-2 text-[13px] text-nokael-text-muted px-1">
            <KeyRound className="w-4 h-4 mt-0.5 shrink-0 text-nokael-accent" />
            Your delivery code appears here when the driver is close to you.
          </p>
        )}
        {v.party === 'booker' && (
          <BookerCodes job={job} stage={v.stage} copied={d.copied} onCopy={d.copy} collapsible activeKey={null} />
        )}

        {note && <NoteLine note={note} token={token} />}
        <SharePin v={v} d={d} token={token} />
        <PolicyLine v={v} />
        {!notifyIsMain && <NotifyButton v={v} d={d} />}
        {v.party === 'booker' && job.payment && <PaymentLine payment={job.payment} jobRef={job.job_ref} />}

        <Collapsible title="Trip details">
          <TripTimeline v={v} />
        </Collapsible>
        {recipientEarly && v.showOtpCard && (
          <Collapsible title="Your delivery code" icon={<KeyRound className="w-4 h-4 text-nokael-accent" />}>
            <OwnCodeRow v={v} d={d} amber bare />
          </Collapsible>
        )}
        {!job.driver_id && <CallButtons v={v} />}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[28px] font-bold tracking-[-0.02em] text-nokael-primary leading-tight">{v.title}</h1>
        <p className="text-[15px] text-nokael-text-muted mt-1">{sub}</p>
      </div>

      {v.waitingNow && <WaitTimer wait={v.waitingNow} readyHint={v.waitingNow.leg === 'pickup' && v.party === 'sender' && !job.sender_ready_at} />}

      {job.driver_id && !v.live && job.tracking_opens_at && (
        <Card className="flex items-center gap-3">
          <span className="w-11 h-11 rounded-2xl bg-nokael-accent-light flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5 text-nokael-accent" />
          </span>
          <div>
            <p className="font-semibold text-nokael-primary">Live tracking starts at {formatClock(job.tracking_opens_at)}</p>
            <p className="text-[13px] text-nokael-text-muted">An hour before {v.party === 'sender' ? 'your pickup window' : 'pickup'}.</p>
          </div>
        </Card>
      )}

      {job.driver_id && <Card><DriverRow v={v} /></Card>}

      <ReadyButton v={v} d={d} />
      <CodeUsedNote v={v} />
      {v.showOtpCard && !recipientEarly && <OwnCodeRow v={v} d={d} />}
      {v.showOtpCard && recipientEarly && (
        <p className="flex items-start gap-2 text-[13px] text-nokael-text-muted">
          <KeyRound className="w-4 h-4 mt-0.5 shrink-0 text-nokael-accent" />
          Your delivery code appears here when the driver is close to you.
        </p>
      )}
      {v.party === 'booker' && v.isActive && (
        <BookerCodes job={job} stage={v.stage} copied={d.copied} onCopy={d.copy} collapsible activeKey={p.phase === 'at_point' ? p.key : null} />
      )}
      {v.party === 'booker' && job.payment && <PaymentCard payment={job.payment} jobRef={job.job_ref} />}

      <NoteCard v={v} token={token} />
      <SharePin v={v} d={d} token={token} />
      <WaitingSummary v={v} />
      <PolicyLine v={v} />
      <NotifyButton v={v} d={d} />

      <Card><TripTimeline v={v} /></Card>
      {recipientEarly && v.showOtpCard && (
        <Collapsible title="Your delivery code" icon={<KeyRound className="w-4 h-4 text-nokael-accent" />}>
          <OwnCodeRow v={v} d={d} amber bare />
        </Collapsible>
      )}

      {(v.multi || job.driver_arrived_pickup_at) && <Card><CustodyTimeline job={job} compact /></Card>}
      {v.live && v.driver?.phone ? <CallButtons v={v} /> : <DispatchRow v={v} />}
    </div>
  );
}
