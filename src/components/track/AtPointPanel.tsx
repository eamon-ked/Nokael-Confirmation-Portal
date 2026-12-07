// The code screen's top half: the handover code and two call buttons, nothing
// else, sized to fit without scrolling (the user's rule, 2026-12-07). When the
// client drags the map bigger, the help lines fold away so the code and the
// buttons always stay in view.
import { forwardRef, useEffect, useState } from 'react';
import { CheckCircle2, Copy, Eye, EyeOff, Headphones, Hourglass, Key, MessageSquare, Phone } from 'lucide-react';
import { formatClock } from '@/src/lib/utils';
import { money, waitView } from '@/src/lib/waiting';
import { orgBrand, orgDispatchNumber } from '@/src/lib/org';
import type { TrackWait } from '@/src/types';
import type { LiveRoute } from '@/src/lib/route';
import type { ScreenProps } from './common';
import { codeHelp } from './common';
import type { PhaseInfo } from './phase';
import { tel, wa } from './helpers';

/** One line of waiting time under the code (same numbers as WaitTimer). */
function WaitLine({ wait }: { wait: TrackWait }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);
  const w = waitView(wait, now);
  const charged = w.overFree && w.charge > 0;
  const text = w.early
    ? `Driver is early · waiting counts from ${formatClock(wait.clock_start)}`
    : charged
      ? `Waiting ${w.minutes} min · ${money(w.charge, wait.currency)} so far`
      : `Driver waiting ${w.minutes} min · ${w.freeLeft} free min left, then ${money(Number(wait.block_aed), wait.currency)} per ${wait.block_min} min`;
  return (
    <p role="status" className={`flex items-center gap-1.5 text-[13px] font-semibold ${charged ? 'text-amber-700' : 'text-nokael-primary'}`}>
      <Hourglass className={`w-4 h-4 shrink-0 ${charged ? 'text-amber-600' : 'text-nokael-accent'}`} />
      <span className="truncate">{text}</span>
    </p>
  );
}

type Props = ScreenProps & { p: PhaseInfo; route: LiveRoute; compact: boolean };

const AtPointPanel = forwardRef<HTMLDivElement, Props>(function AtPointPanel({ v, d, p, route, compact }, ref) {
  const { job } = v;
  const [shown, setShown] = useState(true);
  const booker = v.party === 'booker';

  // The code for this point: the viewer's own, or (booker) the one for the point the driver is at.
  const stop = v.multi ? v.stops.find(s => s.id === p.stopId) : null;
  const code = (booker ? (stop ? stop.otp : p.leg === 'pickup' ? job.otp_pickup : job.otp_delivery) : v.otp)?.trim() || null;
  const label = stop ? `Code for stop ${stop.seq}` : (booker ? p.leg === 'pickup' : v.party === 'sender') ? 'Pickup code' : 'Delivery code';
  const help = booker
    ? `You booked this delivery. Give this code to the driver at handover, or pass it only to the person there. ${orgBrand()} will never ask for it by phone.`
    : codeHelp(v);

  const title = p.arrived
    ? 'Driver is here'
    : route.minutes != null && !v.locationStale ? `Driver is ${route.minutes} min away` : 'Driver is nearby';
  const sub = p.arrived ? 'Give this code at handover.' : 'Get your code ready.';

  const phone = v.live ? v.driver?.phone : null;
  const hide = compact ? 'hidden' : '';

  return (
    <div ref={ref} className="px-4 pt-3 pb-6 space-y-3">
      <div>
        <h1 className="text-[22px] font-bold tracking-[-0.02em] text-nokael-primary leading-tight">{title}</h1>
        <p className={`at-help text-[14px] text-nokael-text-muted mt-0.5 ${hide}`}>{sub}</p>
      </div>

      <section className="rounded-3xl bg-nokael-accent-light p-3.5 space-y-2.5">
        <p className="flex items-center gap-2 text-[12px] font-semibold text-nokael-accent uppercase tracking-[0.06em]">
          <Key className="w-4 h-4" /> {label}
        </p>
        <div className="flex items-stretch gap-2">
          <div className="track-code flex-1 min-w-0 h-[68px] rounded-2xl bg-white flex items-center justify-center font-mono font-bold text-nokael-primary whitespace-nowrap select-text">
            {code ? (shown ? code : '••••') : '—'}
          </div>
          {code && (
            <div className="flex flex-col gap-1.5">
              <button onClick={() => setShown(s => !s)} className="h-[33px] w-11 rounded-xl border border-nokael-border bg-white flex items-center justify-center text-nokael-primary" aria-label={shown ? 'Hide code' : 'Show code'}>
                {shown ? <EyeOff className="w-4.5 h-4.5" /> : <Eye className="w-4.5 h-4.5" />}
              </button>
              <button onClick={() => d.copy(code, 'otp')} className="h-[33px] w-11 rounded-xl border border-nokael-border bg-white flex items-center justify-center text-nokael-primary" aria-label="Copy code">
                {d.copied === 'otp' ? <CheckCircle2 className="w-4.5 h-4.5 text-nokael-success" /> : <Copy className="w-4.5 h-4.5" />}
              </button>
            </div>
          )}
        </div>
        {v.waitingNow && <WaitLine wait={v.waitingNow} />}
        <p className={`at-help text-[12.5px] leading-snug text-nokael-primary/75 ${hide}`}>{help}</p>
      </section>

      <div className="grid grid-cols-2 gap-2">
        {phone ? (
          <a href={tel(phone)} className="pill-primary !h-12 !text-[14px]">
            <Phone className="w-4.5 h-4.5" /> Call {v.driverFirst || 'driver'}
          </a>
        ) : (
          <a href={tel(orgDispatchNumber())} className="pill-primary !h-12 !text-[14px]">
            <Headphones className="w-4.5 h-4.5" /> Call dispatch
          </a>
        )}
        {phone ? (
          <a href={tel(orgDispatchNumber())} className="pill-outline !h-12 !text-[14px]">
            <Headphones className="w-4.5 h-4.5" /> Call dispatch
          </a>
        ) : (
          <a href={wa(orgDispatchNumber(), v.dispatchMsg)} target="_blank" rel="noopener noreferrer" className="pill-outline !h-12 !text-[14px]">
            <MessageSquare className="w-4.5 h-4.5" /> WhatsApp
          </a>
        )}
      </div>
    </div>
  );
});

export default AtPointPanel;
