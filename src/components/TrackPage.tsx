import { useCallback, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Bell,
  BellRing,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  Headphones,
  Key,
  Loader2,
  MapPin,
  MessageSquare,
  Navigation,
  Package,
  Phone,
  Share2,
  Truck,
  Undo2,
  UserCheck,
  Hourglass,
  X,
  PackageCheck,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/src/lib/supabase';
import { formatClock, formatUAETime, formatWindow, windowFit } from '@/src/lib/utils';
import { Job, TrackPayment, TrackStop, TrackWait, isStopJob } from '@/src/types';
import { BOOK_URL, LINK_EXPIRY_HOURS, isLinkExpired, redirectToBooking } from '@/src/lib/constants';
import { useOrgForToken, orgBrand, orgDispatchNumber, orgLogoUrl, orgTimeZone } from '@/src/lib/org';
import { appUrl, getFeedback, issueAppToken, store } from '@/src/lib/clientApp';
import { money, openWaitOf, policyLine, waitForLeg, waitForStop, waitView, waitedText } from '@/src/lib/waiting';
import { downloadCocPdf, DriverContact, PodFix } from '@/src/lib/cocPdf';
import DriverMap from './DriverMap';
import CustodyTimeline from './CustodyTimeline';
import AfterDelivery, { ReviewCard } from './AfterDelivery';
import { enableTrackingPush, trackingPushState, type TrackingPushState } from '@/src/lib/push';
import { useLinkSeen } from '@/src/lib/linkSeen';
import ShareLocation from './ShareLocation';

/**
 * Client tracking page — /:token/track (sender) or /:token/track?for=recipient.
 * The booker's link (token_client_booker) shows both codes and the payment.
 *
 * Shared by dispatch from the dashboard. Read-only: it never confirms a step,
 * it only shows status, the live driver position, contact buttons, the
 * caller's own handover code, and the COC certificate once delivered.
 * `for` only changes wording — which OTP is visible is decided server-side
 * by which token get_job_by_token was called with.
 */

type Party = 'sender' | 'recipient' | 'booker';

const ACTIVE_POLL_MS = 20000;
const AT_POINT_POLL_MS = 8000;
const STALE_LOCATION_MS = 5 * 60 * 1000;

const tel = (p: string) => `tel:${p.startsWith('+') ? p : `+${p.replace(/\D/g, '')}`}`;
const wa = (p: string, text: string) => `https://wa.me/${p.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;

function timeAgo(iso: string | null | undefined): string {
  if (!iso) return '';
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  return `${Math.floor(s / 3600)} h ago`;
}

const STAGES = [
  { label: 'Booked', icon: Package },
  { label: 'Driver assigned', icon: UserCheck },
  { label: 'Collected', icon: Truck },
  { label: 'Arriving', icon: MapPin },
  { label: 'Delivered', icon: CheckCircle2 },
] as const;

function stageOf(job: Job): number {
  if (job.status === 'completed') return 4;
  if (job.driver_arrived_delivery_at) return 3;
  if (job.driver_pickup_at || job.client_pickup_at) return 2;
  if (job.driver_id) return 1;
  return 0;
}

/**
 * Live tracking (map, ETA, driver's phone) opens an hour before the pickup
 * starts, or as soon as the driver reaches the pickup. The server withholds
 * the driver's position until then (get_job_by_token); this only words it.
 */
function trackingOpen(job: Job, stage: number): boolean {
  if (!job.tracking_opens_at || stage >= 2 || job.driver_arrived_pickup_at) return true;
  return Date.now() >= new Date(job.tracking_opens_at).getTime();
}

function headline(job: Job, stage: number, party: Party): { title: string; sub: string } {
  switch (stage) {
    case 4:
      return { title: 'Delivered', sub: `Received ${formatUAETime(job.client_delivery_at || job.driver_delivery_at)}. Your custody certificate is ready.` };
    case 3:
      return { title: 'Driver has arrived', sub: `At ${job.delivery_location}. ${party === 'recipient' ? 'Have your code ready.' : 'Handover to recipient in progress.'}` };
    case 2:
      return { title: 'On the way', sub: `Collected ${formatUAETime(job.driver_pickup_at || job.client_pickup_at)}, heading to ${job.delivery_location}.` };
    case 1:
      if (job.driver_arrived_pickup_at) {
        return { title: 'Driver at pickup', sub: `Arrived at ${job.pickup_location}. ${party === 'sender' ? 'Hand over the package with your code.' : 'Collection in progress.'}` };
      }
      if (!trackingOpen(job, stage)) {
        return {
          title: 'Driver assigned',
          sub: `Live tracking starts ${formatClock(job.tracking_opens_at!)}, an hour before ${party === 'sender' ? 'your pickup window' : 'pickup'}.`,
        };
      }
      return { title: 'Driver on the way to pickup', sub: `Heading to ${job.pickup_location}, ${job.pickup_emirate}.` };
    default: {
      const pickupWindow = formatWindow(job.pickup_window_start, job.pickup_window_end);
      return {
        title: 'Booking confirmed',
        // The sender's pickup window is listed under the headline.
        sub: pickupWindow && party !== 'recipient'
          ? 'A driver will be assigned before your pickup window.'
          : job.scheduled_pickup_at
            ? `Pickup scheduled for ${formatUAETime(job.scheduled_pickup_at)}. A driver will be assigned shortly.`
            : 'We are assigning a driver to your job.',
      };
    }
  }
}

/** Multi-stop jobs: the stop the driver is on now (first not done). */
const currentStopOf = (job: Job): TrackStop | null => (job.stops ?? []).find(s => !s.handed_at && !s.skipped_at) ?? null;

/** Headline for multi-stop / round-trip jobs, from the current stop. */
function stopHeadline(job: Job): { title: string; sub: string } {
  const stops = job.stops ?? [];
  const total = stops.length;
  const cur = currentStopOf(job);
  const round = job.job_kind === 'round_trip';
  if (job.status === 'completed' || !cur) {
    const last = [...stops].reverse().find(s => s.handed_at);
    if (stops.some(s => s.skipped_at && !s.handed_at)) {
      return {
        title: `Job completed at stop ${last?.seq ?? 1}`,
        sub: `Ended early at the client's request; the remaining stops were not needed. Last handover ${formatUAETime(last?.handed_at)}. Your custody certificate is ready.`,
      };
    }
    return {
      title: round ? 'Round trip complete' : 'All stops done',
      sub: `Last handover ${formatUAETime(last?.handed_at)}. Your custody certificate is ready.`,
    };
  }
  const where = cur.address;
  if (cur.arrived_at) {
    return {
      title: `Driver at stop ${cur.seq} of ${total}`,
      sub: `At ${where}. ${cur.mine ? `${cur.kind === 'pickup' ? 'Hand over the item' : 'Receive the item'} with your code.` : cur.kind === 'pickup' ? 'Collection in progress.' : 'Handover in progress.'}`,
    };
  }
  if (stops.some(s => s.handed_at)) {
    return { title: `On the way to stop ${cur.seq} of ${total}`, sub: `Heading to ${where}${cur.mine ? ' (your stop)' : ''}.` };
  }
  if (!job.driver_id) {
    return { title: 'Booking confirmed', sub: `${total} stops${round ? ', round trip' : ''}. We are assigning a driver to your job.` };
  }
  if (!trackingOpen(job, 1)) {
    return { title: 'Driver assigned', sub: `Live tracking starts ${formatClock(job.tracking_opens_at!)}, an hour before the first pickup.` };
  }
  return { title: 'Driver on the way to stop 1', sub: `Heading to ${where}.` };
}

/** The windows this party cares about: the sender and booker both, the recipient only delivery. */
function windowLines(job: Job, party: Party): { label: string; value: string }[] {
  const lines = [];
  const pickup = formatWindow(job.pickup_window_start, job.pickup_window_end);
  const delivery = formatWindow(job.delivery_window_start, job.delivery_window_end);
  if (party !== 'recipient' && pickup) lines.push({ label: 'Pickup window', value: pickup });
  if (delivery) lines.push({ label: 'Delivery window', value: delivery });
  return lines;
}

function ActionButton({ href, icon: Icon, label, sub, primary, disabled }: {
  href?: string; icon: typeof Phone; label: string; sub?: string; primary?: boolean; disabled?: boolean;
}) {
  const cls = `flex items-center gap-3 rounded-2xl px-4 py-3.5 border transition-all active:scale-[0.98] no-underline ${
    disabled
      ? 'bg-slate-50 border-nokael-border text-slate-400 pointer-events-none'
      : primary
        ? 'bg-nokael-primary border-nokael-primary text-white shadow-lg shadow-nokael-primary/15'
        : 'bg-white border-nokael-border text-nokael-primary hover:bg-slate-50'
  }`;
  const target = href?.startsWith('http') ? '_blank' : undefined;
  return (
    <a href={disabled ? undefined : href} target={target} rel={target ? 'noopener noreferrer' : undefined} className={cls} aria-disabled={disabled}>
      <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${primary && !disabled ? 'bg-white/10' : 'bg-nokael-accent-light'}`}>
        <Icon className={`w-4.5 h-4.5 ${primary && !disabled ? 'text-white' : 'text-nokael-accent'}`} />
      </span>
      <span className="flex flex-col min-w-0">
        <span className="text-sm font-semibold leading-tight">{label}</span>
        {sub && <span className={`text-[12px] truncate ${primary && !disabled ? 'text-white/60' : 'text-nokael-text-muted'}`}>{sub}</span>}
      </span>
    </a>
  );
}

export default function TrackPage() {
  const { token } = useParams<{ token: string }>();
  // The job's company: its name, dispatch number and time zone (Nokael until loaded).
  useOrgForToken(token);
  // Let dispatch see the client has opened this link (and when they last looked).
  useLinkSeen(token);
  const [search] = useSearchParams();
  // Whose link this is comes from the token (link_party); ?for= is only the
  // fallback while that loads, or before the migration is applied — a
  // recipient link shared without ?for=recipient used to read like the sender's.
  const [tokenParty, setTokenParty] = useState<Party | null>(null);
  useEffect(() => {
    if (!token) return;
    supabase.rpc('link_party', { p_token: token }).then(({ data, error: err }) => {
      if (!err && (data === 'sender' || data === 'recipient' || data === 'booker')) setTokenParty(data);
    });
  }, [token]);
  const party: Party = tokenParty ?? (search.get('for') === 'recipient' ? 'recipient' : 'sender');
  const staffView = search.get('staff') === '1';

  const [job, setJob] = useState<Job | null>(null);
  const [driver, setDriver] = useState<DriverContact | null>(null);
  const [loading, setLoading] = useState(true);
  const [pushState, setPushState] = useState<TrackingPushState>(() => (token ? trackingPushState(token) : 'unsupported'));
  const [pushBusy, setPushBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  // Shown from the start: clients missed the code behind a tap-to-reveal.
  const [showOtp, setShowOtp] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const [etaMinutes, setEtaMinutes] = useState<number | null>(null);

  // Review popup: once the job is delivered (live or on the first visit after),
  // once per link; ?review=1 (the "Delivered" push) opens it again. Never after
  // feedback was sent.
  const [reviewOpen, setReviewOpen] = useState(false);
  const reviewKey = `nokael_review_popup_${token}`;
  const reviewForced = search.get('review') === '1';
  const delivered = job?.status === 'completed';
  useEffect(() => {
    if (!delivered || !token) return;
    if (!reviewForced && store.get(reviewKey)) return;
    if (store.get(`nokael_feedback_${token}`)) return;
    let alive = true;
    const t = setTimeout(async () => {
      const f = staffView ? null : await getFeedback(token).catch(() => null);
      if (alive && !f?.rating) setReviewOpen(true);
    }, 700);
    return () => { alive = false; clearTimeout(t); };
  }, [delivered, token, reviewForced, reviewKey, staffView]);
  const closeReview = useCallback(() => {
    setReviewOpen(false);
    store.set(reviewKey, '1');
    if (reviewForced) {
      const url = new URL(window.location.href);
      url.searchParams.delete('review');
      window.history.replaceState(window.history.state, '', url);
    }
  }, [reviewKey, reviewForced]);

  const fetchJob = useCallback(async () => {
    if (!token) return;
    const { data, error: err } = await supabase.rpc('get_job_by_token', { p_token: token }).maybeSingle();
    if (isLinkExpired(err)) {
      // Expired = delivered over 24h ago. Job details stay hidden; a client link
      // goes straight to its client app (review on top, re-book, install) —
      // client_app_issue ignores the expiry. Driver links have no app token, so
      // they go to booking. Dispatch's ?staff=1 preview must not write, so it
      // gets an in-page preview instead.
      if (staffView) { setExpired(true); setLoading(false); return; }
      const appToken = await issueAppToken(token);
      if (appToken) { window.location.replace(`${appUrl(appToken)}?review=${encodeURIComponent(token)}`); return; }
      return redirectToBooking();
    }
    if (err) {
      setError(isSupabaseConfigured ? 'We could not load this job right now. Please refresh, or contact dispatch.' : 'This tracking page is not configured. Please contact Nokael dispatch.');
    } else if (!data) {
      setError(`This tracking link is invalid or has expired. Please contact ${orgBrand()} dispatch for a new link.`);
    } else {
      setJob(data as Job);
      setError(null);
    }
    setLoading(false);
  }, [token, staffView]);

  // Driver contact card. Missing RPC (migration not applied) or no driver
  // yet both just leave the card empty; the page falls back to dispatch.
  const fetchDriver = useCallback(async () => {
    if (!token) return;
    const { data, error: err } = await supabase.rpc('get_job_driver_by_token', { p_token: token }).maybeSingle();
    if (!err) setDriver((data as DriverContact) || null);
  }, [token]);

  // Handover GPS for the COC certificate. Missing RPC (supabase-coc-gps-migration.sql
  // not applied) just leaves it empty; the certificate prints without coordinates.
  const [pod, setPod] = useState<PodFix[]>([]);
  const fetchPod = useCallback(async () => {
    if (!token) return;
    const { data, error: err } = await supabase.rpc('get_job_pod_by_token', { p_token: token });
    if (!err) setPod((data as PodFix[]) || []);
  }, [token]);

  useEffect(() => { fetchJob(); }, [fetchJob]);
  useEffect(() => { if (job?.driver_id) fetchDriver(); else setDriver(null); }, [job?.driver_id, job?.status, fetchDriver]);
  useEffect(() => { if (job?.status === 'completed') fetchPod(); }, [job?.status, fetchPod]);

  const isActive = !!job && !['completed', 'cancelled', 'returned'].includes(job.status);

  // The driver is at a point (or a stop): poll faster so the handover card is current.
  const driverAtPoint = !!job && (isStopJob(job)
    ? (job.stops ?? []).some(s => s.arrived_at && !s.handed_at && !s.skipped_at)
    : (!!job.driver_arrived_pickup_at && !job.driver_pickup_at && !job.client_pickup_at)
      || (!!job.driver_arrived_delivery_at && job.status !== 'completed'));

  // Realtime: the jobs table broadcasts a PII-free "job_updated" ping on
  // topic job:<id> (see supabase-realtime-broadcast-migration.sql). A poll
  // backs it up in case the socket drops on mobile networks.
  useEffect(() => {
    if (!job?.id || !isActive) return;
    const channel = supabase
      .channel(`job:${job.id}`)
      .on('broadcast', { event: 'job_updated' }, () => fetchJob())
      .subscribe();
    const poll = setInterval(() => { if (document.visibilityState === 'visible') fetchJob(); }, driverAtPoint ? AT_POINT_POLL_MS : ACTIVE_POLL_MS);
    return () => {
      supabase.removeChannel(channel);
      clearInterval(poll);
    };
  }, [job?.id, isActive, fetchJob, driverAtPoint]);

  // A tab opened hours ago and brought back (switching apps, the back-forward
  // cache, coming back online) reloads at once, whatever the job's state.
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') fetchJob(); };
    const onPageShow = (e: PageTransitionEvent) => { if (e.persisted) fetchJob(); else refresh(); };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [fetchJob]);

  // Re-render "updated x min ago" labels.
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 30000);
    return () => clearInterval(t);
  }, []);

  // "My package is ready" (sender, before collection). If the driver is there
  // early, waiting time counts from this tap instead of the window start.
  const [readyBusy, setReadyBusy] = useState(false);
  const [readyError, setReadyError] = useState<string | null>(null);
  const markReady = async () => {
    if (!token || readyBusy || staffView) return;
    setReadyBusy(true);
    setReadyError(null);
    const { data, error: err } = await supabase.rpc('mark_package_ready', { p_token: token });
    setReadyBusy(false);
    if (err || !(data as { ok?: boolean } | null)?.ok) {
      setReadyError('We could not save that. Please try again, or tell dispatch.');
      return;
    }
    fetchJob();
  };

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 1800);
    } catch { /* clipboard blocked — nothing useful to show */ }
  };

  const turnOnPush = async () => {
    if (!token || pushBusy) return;
    setPushBusy(true);
    try {
      setPushState(await enableTrackingPush(token));
    } catch {
      setPushState('off');
    } finally {
      setPushBusy(false);
    }
  };

  const share = async () => {
    const url = window.location.href;
    if (navigator.share) {
      try { await navigator.share({ title: `${orgBrand()} job ${job?.job_ref ?? ''}`, url }); } catch { /* cancelled */ }
    } else {
      copy(url, 'link');
    }
  };

  if (loading) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-3 text-nokael-text-muted">
        <Loader2 className="w-6 h-6 animate-spin text-nokael-primary" />
        <p className="text-sm">Loading your delivery…</p>
      </div>
    );
  }

  if (expired && token) {
    return (
      <div className="min-h-[100dvh] pb-[max(2rem,env(safe-area-inset-bottom))]">
        <header className="sticky top-0 z-[1100] bg-nokael-bg/90 backdrop-blur border-b border-nokael-border">
          <div className="max-w-2xl mx-auto px-4 h-14 flex items-center gap-2">
            <img src={orgLogoUrl() || '/nokael-logo.jpg'} alt="" className="w-7 h-7 rounded-lg object-cover" />
            <span className="font-extrabold tracking-tight text-nokael-primary">{orgBrand().toUpperCase()}</span>
          </div>
        </header>
        <main className="max-w-2xl mx-auto px-4 pt-5 space-y-4">
          <p className="text-[13px] text-nokael-text-muted px-1">
            Staff preview. This link is over {LINK_EXPIRY_HOURS} hours past delivery, so the client lands on their
            re-book screen with this review on top. Nothing here is saved.
          </p>
          <AfterDelivery token={token} staff />
        </main>
      </div>
    );
  }

  if (error || !job) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center p-4">
        <div className="nokael-card max-w-md w-full text-center space-y-4 py-10">
          <AlertCircle className="w-10 h-10 text-amber-500 mx-auto" />
          <p className="text-nokael-text-main">{error}</p>
          <div className="grid grid-cols-2 gap-3 pt-2">
            <ActionButton href={tel(orgDispatchNumber())} icon={Phone} label="Call dispatch" />
            <ActionButton href={wa(orgDispatchNumber(), `Hi ${orgBrand()}, my tracking link is not working.`)} icon={MessageSquare} label="WhatsApp" />
          </div>
        </div>
      </div>
    );
  }

  const multi = isStopJob(job);
  const stops = job.stops ?? [];
  const curStop = multi ? currentStopOf(job) : null;
  const myNextStop = multi ? stops.find(s => s.mine && !s.handed_at && !s.skipped_at) ?? null : null;
  // Multi-stop: the bar's "collected" stage means any handover happened.
  const stage = multi
    ? job.status === 'completed' ? 4 : curStop?.arrived_at && curStop.kind === 'drop' ? 3 : stops.some(s => s.handed_at) ? 2 : job.driver_id ? 1 : 0
    : stageOf(job);
  const closed = job.status === 'cancelled' || job.status === 'returned';
  const { title, sub } = multi ? stopHeadline(job) : headline(job, stage, party);
  const dispatchMsg = `Hi ${orgBrand()}, I'm enquiring about job ${job.job_ref}.`;

  // The caller's own code is only useful until the handover it guards.
  const otp = job.otp_own?.trim();
  // (Multi-stop: the server sends the code for the viewer's next stop still to
  // be handed over, and none once all of theirs are done.)
  const otpUsedAt = multi ? null : party === 'sender' ? (job.driver_pickup_at || job.client_pickup_at) : (job.client_delivery_at || job.driver_delivery_at);
  const showOtpCard = !!otp && isActive && !otpUsedAt;

  // Which stop this person can pin: theirs, until the driver arrives there.
  const hasPoint = (lat?: number | null, lng?: number | null) => lat != null && lng != null && !(lat === 0 && lng === 0);
  const shareLeg: { place: string; hasPin: boolean } | null = !isActive || closed ? null
    : multi
      ? myNextStop && !myNextStop.arrived_at ? { place: myNextStop.kind === 'pickup' ? 'pickup' : 'drop-off', hasPin: hasPoint(myNextStop.lat, myNextStop.lng) } : null
      // One-way: only a sender or recipient link (not the general tracking link).
      : !tokenParty || party === 'booker' ? null
      : party === 'sender'
        ? !job.driver_arrived_pickup_at && !job.driver_pickup_at && !job.client_pickup_at ? { place: 'pickup', hasPin: hasPoint(job.pickup_lat, job.pickup_lng) } : null
        : !job.driver_arrived_delivery_at && !job.driver_delivery_at && !job.client_delivery_at ? { place: 'drop-off', hasPin: hasPoint(job.delivery_lat, job.delivery_lng) } : null;

  // The ETA is to the next stop: pickup before collection, drop-off after.
  const etaAt = etaMinutes != null ? new Date(Date.now() + etaMinutes * 60000) : null;
  const etaFit = etaAt && (multi
    ? curStop ? windowFit(etaAt, curStop.window_start, curStop.window_end) : null
    : stage >= 2
    ? windowFit(etaAt, job.delivery_window_start, job.delivery_window_end)
    : windowFit(etaAt, job.pickup_window_start, job.pickup_window_end));
  const windows = isActive || stage === 0
    ? multi
      ? stops.filter(s => s.mine && !s.handed_at && !s.skipped_at && formatWindow(s.window_start, s.window_end))
          .map(s => ({ label: `Stop ${s.seq} window`, value: formatWindow(s.window_start, s.window_end)! }))
      : windowLines(job, party)
    : [];

  const live = trackingOpen(job, stage);
  const hasDriverPos = live && job.driver_lat != null && job.driver_lng != null;
  const locationStale = job.driver_updated_at ? Date.now() - new Date(job.driver_updated_at).getTime() > STALE_LOCATION_MS : true;
  const vehicle = driver ? [driver.vehicle_make, driver.vehicle_model].filter(Boolean).join(' ') || driver.vehicle_type : null;
  const myCodeHere = showOtpCard && (multi
    ? !!(myNextStop && curStop && myNextStop.id === curStop.id && curStop.arrived_at)
    : party === 'sender' ? !!job.driver_arrived_pickup_at && stage < 2 : stage === 3);
  const waitingNow = isActive ? openWaitOf(job) : null;
  const policy = policyLine(job.waiting_policy);
  const detailWindows = windows.length > 0 && !closed;

  return (
    <div className="min-h-[100dvh] pb-[max(2rem,env(safe-area-inset-bottom))]">
      {/* Top bar */}
      <header className="sticky top-0 z-[1100] bg-nokael-bg/90 backdrop-blur border-b border-nokael-border">
        <div className="max-w-2xl mx-auto px-4 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <img src={orgLogoUrl() || '/nokael-logo.jpg'} alt="" className="w-7 h-7 rounded-lg object-cover" />
            <span className="font-extrabold tracking-tight text-nokael-primary truncate">{orgBrand().toUpperCase()}</span>
          </div>
          <button onClick={share} className="flex items-center gap-1.5 text-[13px] font-semibold text-nokael-accent px-3 min-h-[44px] rounded-lg hover:bg-nokael-accent-light">
            <Share2 className="w-4 h-4" /> {copied === 'link' ? 'Link copied' : 'Share'}
          </button>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 pt-5 space-y-4">
        {/* 1. Status: what is happening now, in one line */}
        <section className="nokael-card space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="info-label">Job {job.job_ref}{party === 'booker' && ' · You booked this'}</p>
              <h1 className="text-[26px] font-bold text-nokael-primary leading-tight">
                {closed ? (job.status === 'returned' ? 'Returning to sender' : 'Job cancelled') : title}
              </h1>
              <p className="text-sm text-nokael-text-muted mt-1">
                {closed
                  ? job.status === 'returned'
                    ? 'The package could not be delivered and is on its way back. Dispatch will be in touch.'
                    : job.cancellation_reason || 'This job has been cancelled. Contact dispatch if this is unexpected.'
                  : sub}
              </p>
            </div>
            {isActive && (
              <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-nokael-success bg-nokael-success/10 px-2.5 py-1 rounded-full shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-nokael-success animate-pulse" /> Live
              </span>
            )}
            {closed && <Undo2 className="w-6 h-6 text-amber-500 shrink-0" />}
          </div>

          {waitingNow ? (
            <WaitTimer wait={waitingNow} readyHint={waitingNow.leg === 'pickup' && party === 'sender' && !job.sender_ready_at} />
          ) : isActive && live && etaMinutes != null && !locationStale && (
            <div className="rounded-2xl bg-nokael-accent-light px-4 py-3">
              <p className="flex items-center gap-2 text-[17px] font-bold text-nokael-primary">
                <Clock className="w-5 h-5 text-nokael-accent shrink-0" />
                {multi && curStop ? `At stop ${curStop.seq}` : stage >= 2 ? 'Arriving' : 'At pickup'} around{' '}
                {etaAt!.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: orgTimeZone() })}
              </p>
              <p className="text-[13px] text-nokael-text-muted mt-0.5 pl-7">
                About {etaMinutes} min
                {etaFit && (
                  <span className={etaFit.late ? 'font-semibold text-amber-600' : 'font-semibold text-nokael-success'}>
                    {' '}· {etaFit.late ? `about ${etaFit.minutes} min late` : 'on time'}
                  </span>
                )}
              </p>
            </div>
          )}

          {/* Waiting terms up front, before the clock can start (the timer above takes over once the driver is there).
              The numbers come from the company's setting (waiting_policy), never from here. */}
          {isActive && !waitingNow && policy && !(party === 'sender' && !multi && job.driver_pickup_at) && (
            <p className="flex items-start gap-2 rounded-2xl border border-nokael-border px-4 py-2.5 text-[13px] text-nokael-primary">
              <Hourglass className="w-4 h-4 mt-0.5 shrink-0 text-nokael-accent" />
              <span>{policy.charAt(0).toUpperCase() + policy.slice(1)}, counted from when the driver arrives. Please be ready for the handover.</span>
            </p>
          )}

          {!closed && multi && (
            <ol className="flex gap-1" aria-label="Stops progress">
              {stops.map(s => {
                const done = !!s.handed_at;
                const current = isActive && s.id === curStop?.id;
                return (
                  <li key={s.id} className="flex-1 flex flex-col items-center gap-1.5 text-center min-w-0">
                    <span className={`h-1.5 w-full rounded-full ${done ? 'bg-nokael-success' : current ? 'bg-nokael-accent' : 'bg-slate-200'} ${current ? 'animate-pulse' : ''}`} />
                    <span className={`text-[10.5px] leading-tight ${done || current ? 'text-nokael-primary font-semibold' : 'text-nokael-text-muted'}`}>
                      {s.seq}{s.mine ? ' · you' : ''}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
          {!closed && !multi && (
            <ol className="grid grid-cols-5 gap-1" aria-label="Delivery progress">
              {STAGES.map((s, i) => {
                const done = i <= stage;
                const current = i === stage && isActive;
                return (
                  <li key={s.label} className="flex flex-col items-center gap-1.5 text-center">
                    <span className={`h-1.5 w-full rounded-full ${done ? 'bg-nokael-success' : 'bg-slate-200'} ${current ? 'animate-pulse' : ''}`} />
                    <s.icon className={`w-4 h-4 ${done ? 'text-nokael-success' : 'text-slate-300'}`} />
                    <span className={`text-[10.5px] leading-tight ${done ? 'text-nokael-primary font-semibold' : 'text-nokael-text-muted'}`}>{s.label}</span>
                  </li>
                );
              })}
            </ol>
          )}

          {/* Push updates for this delivery (hidden where the browser can't do push). */}
          {isActive && pushState === 'off' && (
            <button
              onClick={turnOnPush}
              disabled={pushBusy}
              className="w-full flex items-center justify-center gap-2 rounded-xl border border-nokael-border px-4 min-h-[44px] text-sm font-semibold text-nokael-accent hover:bg-nokael-accent-light disabled:opacity-60"
            >
              {pushBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bell className="w-4 h-4" />}
              Notify me about this delivery
            </button>
          )}
          {isActive && pushState === 'on' && (
            <p className="flex items-center justify-center gap-2 text-[13px] text-nokael-text-muted">
              <BellRing className="w-4 h-4 text-nokael-success" /> You'll get a notification at each step.
            </p>
          )}
        </section>

        {/* Delivered: review (also pops up once), re-book, certificate */}
        {job.status === 'completed' && token && <AfterDelivery token={token} staff={staffView} party={party} hideReview={reviewOpen} />}

        {job.status === 'completed' && (
          <section className="nokael-card border-nokael-success/30 bg-nokael-success/[0.03] space-y-4">
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-xl bg-nokael-success/10 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5 text-nokael-success" />
              </span>
              <div>
                <p className="font-semibold text-nokael-primary">Chain of Custody certificate</p>
                <p className="text-[13px] text-nokael-text-muted">Every handover, time-stamped, code-verified and GPS-located.</p>
                <p className="text-[12px] text-nokael-text-muted mt-1">
                  This tracking page closes {LINK_EXPIRY_HOURS} hours after delivery. Your certificate stays at{' '}
                  {token ? <a href={`/${token}/certificate`} className="underline">its own link</a> : 'its own link'}.
                </p>
              </div>
            </div>
            <button onClick={() => downloadCocPdf(job, driver, pod)} className="nokael-button gap-2 !bg-nokael-success">
              <Download className="w-5 h-5" /> Download COC (PDF)
            </button>
          </section>
        )}

        {/* 2. Your code — highlighted when the driver is at your point */}
        {showOtpCard && (
          <section className={`nokael-card space-y-3 ${myCodeHere ? 'ring-2 ring-nokael-accent' : ''}`}>
            <div className="flex items-center gap-2">
              <Key className="w-4 h-4 text-nokael-accent" />
              <p className="font-semibold text-nokael-primary">
                {myCodeHere ? 'Driver is here — give this code at handover'
                  : multi && myNextStop ? `Your code for stop ${myNextStop.seq}`
                  : party === 'sender' ? 'Your pickup code' : 'Your delivery code'}
              </p>
            </div>
            <p className="text-[13px] text-nokael-text-muted">
              {multi && myNextStop
                ? myNextStop.kind === 'pickup'
                  ? 'Give this code to the driver only when you hand over the item.'
                  : 'Give this code to the driver only once you have the item in hand.'
                : party === 'sender'
                ? 'Give this code to the driver only when you hand over the package.'
                : 'Give this code to the driver only once you have the package in hand.'}{' '}
              {orgBrand()} will never ask for it by phone.
            </p>
            {!multi && party === 'recipient' && stage < 2 && (
              <p className="text-[12px] rounded-lg bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2">
                This code is for <b>receiving</b> the package at delivery. Handing the package over at pickup? You need
                the sender's pickup code instead. Ask {orgBrand()} dispatch for the sender's link.
              </p>
            )}
            <div className="flex items-center gap-2">
              <div className="flex-1 h-14 rounded-xl bg-slate-50 border border-nokael-border flex items-center justify-center font-mono text-2xl font-bold tracking-[0.3em] whitespace-nowrap text-nokael-primary">
                {showOtp ? otp : '••••'}
              </div>
              <button onClick={() => setShowOtp((v) => !v)} className="h-14 w-14 rounded-xl border border-nokael-border bg-white flex items-center justify-center text-nokael-primary" aria-label={showOtp ? 'Hide code' : 'Show code'}>
                {showOtp ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
              <button onClick={() => copy(otp!, 'otp')} className="h-14 w-14 rounded-xl border border-nokael-border bg-white flex items-center justify-center text-nokael-primary" aria-label="Copy code">
                {copied === 'otp' ? <CheckCircle2 className="w-5 h-5 text-nokael-success" /> : <Copy className="w-5 h-5" />}
              </button>
            </div>
          </section>
        )}
        {!!otp && otpUsedAt && isActive && (
          <p className="text-[12px] text-nokael-text-muted px-1 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-nokael-success" /> Your handover code was used {formatUAETime(otpUsedAt)}.
          </p>
        )}

        {/* Booker: both codes (or every stop's) and what is owed */}
        {party === 'booker' && isActive && <BookerCodes job={job} stage={stage} copied={copied} onCopy={copy} />}
        {party === 'booker' && job.payment && !closed && <PaymentCard payment={job.payment} jobRef={job.job_ref} />}

        {/* Sender: tell the driver the package is ready */}
        {!multi && party === 'sender' && isActive && stage < 2 && (
          job.sender_ready_at ? (
            <p className="text-[13px] text-nokael-text-muted px-1 flex items-center gap-1.5">
              <PackageCheck className="w-4 h-4 text-nokael-success" /> You said the package is ready {formatUAETime(job.sender_ready_at)}.
            </p>
          ) : (
            <section className="nokael-card space-y-2">
              <button onClick={markReady} disabled={readyBusy || staffView}
                className="nokael-button gap-2 w-full disabled:opacity-60">
                {readyBusy ? <Loader2 className="w-5 h-5 animate-spin" /> : <PackageCheck className="w-5 h-5" />} My package is ready
              </button>
              <p className="text-[12px] text-nokael-text-muted text-center">
                Tap when the package is ready for collection. We let your driver know.
              </p>
              {readyError && <p className="text-[12px] text-red-600 text-center">{readyError}</p>}
            </section>
          )
        )}

        {/* Exact location from the person at the stop, until the driver gets there */}
        {shareLeg && token && (
          <ShareLocation token={token} place={shareLeg.place} hasPin={shareLeg.hasPin} disabled={staffView} onShared={fetchJob} />
        )}

        {/* 3. Driver + contact */}
        {!closed && job.status !== 'completed' && (
          <section className="nokael-card space-y-4">
            {job.driver_id ? (
              <div className="flex items-center gap-3">
                <span className="w-11 h-11 rounded-full bg-nokael-primary text-white flex items-center justify-center font-bold shrink-0">
                  {(driver?.full_name || 'N').trim().charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <p className="font-semibold text-nokael-primary truncate">{driver?.full_name || `Your ${orgBrand()} driver`}</p>
                  <p className="text-[13px] text-nokael-text-muted truncate">
                    {[vehicle, driver?.vehicle_plate].filter(Boolean).join(' · ') || `Verified ${orgBrand()} courier`}
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-sm text-nokael-text-muted">A driver hasn't been assigned yet. Dispatch can help with any questions.</p>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              {isActive && live && driver?.phone && (
                <>
                  <ActionButton primary href={tel(driver.phone)} icon={Phone} label="Call driver" sub={driver.full_name?.split(' ')[0] || undefined} />
                  <ActionButton href={wa(driver.phone, `Hi, this is about ${orgBrand()} job ${job.job_ref}.`)} icon={MessageSquare} label="Message driver" sub="WhatsApp" />
                </>
              )}
              <ActionButton primary={!(isActive && live && driver?.phone)} href={tel(orgDispatchNumber())} icon={Headphones} label="Call dispatch" sub="24/7" />
              <ActionButton href={wa(orgDispatchNumber(), dispatchMsg)} icon={MessageSquare} label="Message dispatch" sub="WhatsApp" />
            </div>
          </section>
        )}

        {/* 4. Live location */}
        {isActive && job.driver_id && (
          <section className="space-y-2">
            {!live ? (
              <div className="nokael-card text-sm text-nokael-text-muted flex items-center gap-2">
                <Navigation className="w-4 h-4" /> Live location appears from {formatClock(job.tracking_opens_at!)}.
              </div>
            ) : hasDriverPos ? (
              <DriverMap job={job} onEta={setEtaMinutes} />
            ) : (
              <div className="nokael-card text-sm text-nokael-text-muted flex items-center gap-2">
                <Navigation className="w-4 h-4" /> Live location appears once the driver starts moving.
              </div>
            )}
            {hasDriverPos && (
              <div className="flex items-center justify-between px-1 text-[12px] text-nokael-text-muted">
                <span className={locationStale ? 'text-amber-600' : ''}>
                  {job.driver_updated_at ? `Location updated ${timeAgo(job.driver_updated_at)}` : 'Location time unknown'}
                  {locationStale && ' — signal may be weak'}
                </span>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${job.driver_lat},${job.driver_lng}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-nokael-accent min-h-[44px] inline-flex items-center"
                >
                  Open in Maps
                </a>
              </div>
            )}
          </section>
        )}

        {/* 5. Details: route or stops, windows, item, waiting terms */}
        <section className="nokael-card space-y-3">
          <p className="info-label">{multi ? `${stops.length} stops${job.job_kind === 'round_trip' ? ' · round trip' : ''}` : 'Route'}</p>
          {multi ? (
            <ol className="space-y-2.5" aria-label="Stops">
              {stops.map(s => {
                const w = waitForStop(job, s.id);
                return (
                  <li key={s.id} className="flex items-start gap-3">
                    <span className={`w-6 h-6 rounded-full shrink-0 flex items-center justify-center text-[11px] font-bold ${
                      s.handed_at ? 'bg-nokael-success text-white' : s.id === curStop?.id && isActive ? 'bg-nokael-accent text-white' : 'bg-slate-100 text-nokael-text-muted'}`}>
                      {s.handed_at ? <CheckCircle2 className="w-3.5 h-3.5" /> : s.seq}
                    </span>
                    <div className="min-w-0">
                      <p className="info-label">
                        {s.kind === 'pickup' ? 'Pickup' : 'Drop-off'}
                        {s.mine && <span className="ml-1.5 text-nokael-accent">· your stop</span>}
                      </p>
                      <p className="info-value">{s.address}{s.emirate ? `, ${s.emirate}` : ''}</p>
                      <p className="text-[12px] text-nokael-text-muted">
                        {[s.mine || party === 'booker' ? s.contact_name || s.company : s.company, s.item_note,
                          s.handed_at ? `${s.kind === 'pickup' ? 'Collected' : 'Delivered'} ${formatUAETime(s.handed_at)}`
                            : s.skipped_at ? 'Not visited (job ended early)'
                            : s.arrived_at ? `Driver arrived ${formatUAETime(s.arrived_at)}` : null,
                          formatWindow(s.window_start, s.window_end) && !s.handed_at && !s.skipped_at ? `Window ${formatWindow(s.window_start, s.window_end)}` : null,
                          w ? waitedText(w) : null].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {([
                ['From', `${job.pickup_location}, ${job.pickup_emirate}`, job.sender_name, waitForLeg(job, 'pickup')],
                ['To', `${job.delivery_location}, ${job.delivery_emirate}`, job.recipient_name, waitForLeg(job, 'dropoff')],
              ] as const).map(([label, place, who, w]) => (
                <div key={label}>
                  <p className="info-label">{label}</p>
                  <p className="info-value">{place}</p>
                  <p className="text-[12px] text-nokael-text-muted">{[who, w ? waitedText(w) : null].filter(Boolean).join(' · ')}</p>
                </div>
              ))}
            </div>
          )}
          {detailWindows && !multi && (
            <dl className="flex flex-wrap gap-x-5 gap-y-1 text-sm pt-1">
              {windows.map(w => (
                <div key={w.label} className="flex gap-1.5">
                  <dt className="text-nokael-text-muted">{w.label}</dt>
                  <dd className="font-semibold text-nokael-primary">{w.value}</dd>
                </div>
              ))}
            </dl>
          )}
          <p className="text-[12px] text-nokael-text-muted pt-2 border-t border-nokael-border">
            {job.item_type} · {job.urgency} · Booked {formatUAETime(job.created_at)}
            {policy && <><br />Includes {policy}, counted from when the driver arrives.</>}
          </p>
        </section>

        {/* 6. Chain of custody */}
        <section className="nokael-card">
          <CustodyTimeline job={job} compact />
        </section>

        {(closed || job.status === 'completed') && (
          <section className="grid grid-cols-2 gap-2.5">
            <ActionButton primary={closed} href={tel(orgDispatchNumber())} icon={Headphones} label="Call dispatch" />
            <ActionButton href={wa(orgDispatchNumber(), dispatchMsg)} icon={MessageSquare} label="Message dispatch" sub="WhatsApp" />
          </section>
        )}
      </main>

      {reviewOpen && token && <ReviewPopup token={token} staff={staffView} onClose={closeReview} />}
    </div>
  );
}

/** Live waiting clock under the headline once the driver is at a point. */
function WaitTimer({ wait, readyHint }: { wait: TrackWait; readyHint?: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);
  const v = waitView(wait, now);
  const arrivedMin = Math.max(0, Math.floor((now - new Date(wait.arrived_at).getTime()) / 60000));
  const rate = `${money(Number(wait.block_aed), wait.currency)} per ${wait.block_min} min`;
  const charged = v.overFree && v.charge > 0;
  return (
    <div className={`rounded-2xl px-4 py-3 ${charged ? 'bg-amber-50 border border-amber-200' : 'bg-nokael-accent-light'}`} role="status">
      <p className={`flex items-center gap-2 text-[17px] font-bold ${charged ? 'text-amber-800' : 'text-nokael-primary'}`}>
        <Hourglass className={`w-5 h-5 shrink-0 ${charged ? 'text-amber-600' : 'text-nokael-accent'}`} />
        {v.early
          ? `Driver arrived ${arrivedMin} min ago`
          : charged ? `Waiting ${v.minutes} min · ${money(v.charge, wait.currency)} so far` : `Driver waiting ${v.minutes} min`}
      </p>
      <p className="text-[13px] text-nokael-text-muted mt-0.5 pl-7">
        {v.early
          ? `Early for the window: waiting time counts from ${formatClock(wait.clock_start)}${readyHint ? ', or from when you tap "My package is ready"' : ''}.`
          : charged
            ? `The ${wait.free_min} free minutes are over. Waiting is charged at ${rate}.`
            : `${v.freeLeft} free min left, then ${rate}.`}
      </p>
    </div>
  );
}

/** "How did we do?" over the page once the job is delivered (once per link). */
function ReviewPopup({ token, staff, onClose }: { token: string; staff: boolean; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[1200] flex items-end sm:items-center justify-center bg-black/45 animate-[fadeIn_.2s_ease-out]" onClick={onClose}>
      <div
        role="dialog" aria-modal="true" aria-labelledby="review-popup-title"
        className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-nokael-bg p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl animate-[sheetUp_.28s_ease-out]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-1 pb-3">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-full bg-nokael-success/10 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-6 h-6 text-nokael-success" />
            </span>
            <div>
              <p id="review-popup-title" className="text-lg font-bold text-nokael-primary leading-tight">Delivered</p>
              <p className="text-[13px] text-nokael-text-muted">How did {orgBrand()} do?</p>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" className="w-11 h-11 -mr-1 rounded-full flex items-center justify-center text-nokael-text-muted hover:bg-slate-100">
            <X className="w-5 h-5" />
          </button>
        </div>
        <ReviewCard token={token} staff={staff} />
      </div>
    </div>
  );
}

/**
 * Booker link: both handover codes (one-way) or every stop's code (multi-stop),
 * each marked used once its handover is done. The booker often relays them,
 * so the card says who each one is for.
 */
function BookerCodes({ job, stage, copied, onCopy }: {
  job: Job; stage: number; copied: string | null; onCopy: (text: string, key: string) => void;
}) {
  type Row = { key: string; label: string; hint: string; code?: string | null; usedAt?: string | null; here: boolean };
  const rows: Row[] = isStopJob(job)
    ? (job.stops ?? []).filter(s => !s.skipped_at).map(s => ({
        key: s.id,
        label: `Stop ${s.seq} · ${s.kind === 'pickup' ? 'pickup' : 'drop-off'} code`,
        hint: s.kind === 'pickup' ? 'Given to the driver when the item is handed over' : 'Given to the driver once the item is received',
        code: s.otp,
        usedAt: s.handed_at,
        here: !!s.arrived_at && !s.handed_at,
      }))
    : [
        {
          key: 'pickup', label: 'Pickup code', hint: 'Give to the driver at collection',
          code: job.otp_pickup, usedAt: job.driver_pickup_at || job.client_pickup_at,
          here: !!job.driver_arrived_pickup_at && stage < 2,
        },
        {
          key: 'delivery', label: 'Delivery code', hint: 'Give to the driver at drop-off',
          code: job.otp_delivery, usedAt: job.client_delivery_at || job.driver_delivery_at,
          here: stage === 3,
        },
      ];
  if (!rows.some(r => r.code || r.usedAt)) return null;
  return (
    <section className="nokael-card space-y-3">
      <div className="flex items-center gap-2">
        <Key className="w-4 h-4 text-nokael-accent" />
        <p className="font-semibold text-nokael-primary">Handover codes</p>
      </div>
      <p className="text-[13px] text-nokael-text-muted">
        You booked this delivery, so you can see every code. Pass each one only to the person at that handover, or give it to
        the driver yourself if you are there. {orgBrand()} will never ask for a code by phone.
      </p>
      <ul className="space-y-2.5">
        {rows.map(r => (
          <li key={r.key} className={`rounded-xl border px-3 py-2.5 ${r.here && !r.usedAt ? 'border-nokael-accent ring-2 ring-nokael-accent/30' : 'border-nokael-border'}`}>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-nokael-primary">{r.label}</p>
                <p className="text-[12px] text-nokael-text-muted">
                  {r.usedAt ? `Used ${formatUAETime(r.usedAt)}` : r.here ? 'Driver is there now' : r.hint}
                </p>
              </div>
              {r.usedAt ? (
                <CheckCircle2 className="w-5 h-5 text-nokael-success shrink-0" aria-label="Used" />
              ) : r.code ? (
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-xl font-bold tracking-[0.25em] text-nokael-primary">{r.code.trim()}</span>
                  <button onClick={() => onCopy(r.code!.trim(), `otp-${r.key}`)} className="h-11 w-11 rounded-xl border border-nokael-border bg-white flex items-center justify-center text-nokael-primary" aria-label={`Copy ${r.label}`}>
                    {copied === `otp-${r.key}` ? <CheckCircle2 className="w-5 h-5 text-nokael-success" /> : <Copy className="w-5 h-5" />}
                  </button>
                </div>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Booker link: what is owed for this job. Overdue is judged in the company's time zone. */
function PaymentCard({ payment, jobRef }: { payment: TrackPayment; jobRef: string }) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: orgTimeZone() });
  const paid = payment.status === 'paid';
  const overdue = !paid && payment.status !== 'unbilled' && !!payment.due_date && payment.due_date < today;
  const dueText = payment.due_date
    ? new Date(`${payment.due_date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : null;
  const amount = payment.amount != null ? money(Number(payment.amount), payment.currency) : null;
  const state = paid
    ? { text: payment.paid_at ? `Paid ${formatUAETime(payment.paid_at)}` : 'Paid', cls: 'text-nokael-success bg-nokael-success/10' }
    : overdue
      ? { text: `Overdue since ${dueText}`, cls: 'text-red-700 bg-red-50' }
      : payment.status === 'unbilled'
        ? { text: 'Invoice to follow', cls: 'text-nokael-text-muted bg-slate-100' }
        : { text: dueText ? `Due by ${dueText}` : 'Due', cls: 'text-amber-800 bg-amber-50' };
  return (
    <section className="nokael-card space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold text-nokael-primary">Payment</p>
        <span className={`text-[12px] font-semibold px-2.5 py-1 rounded-full ${state.cls}`}>{state.text}</span>
      </div>
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {amount && (
          <div className="flex gap-1.5"><dt className="text-nokael-text-muted">Amount</dt><dd className="font-semibold text-nokael-primary">{amount}</dd></div>
        )}
        {payment.invoice_number && (
          <div className="flex gap-1.5"><dt className="text-nokael-text-muted">Invoice</dt><dd className="font-semibold text-nokael-primary">{payment.invoice_number}</dd></div>
        )}
      </dl>
      {!paid && (
        <a href={wa(orgDispatchNumber(), `Hi ${orgBrand()}, about payment for job ${jobRef}${payment.invoice_number ? ` (${payment.invoice_number})` : ''}.`)}
          target="_blank" rel="noopener noreferrer"
          className="flex items-center justify-center gap-2 rounded-xl border border-nokael-border px-4 min-h-[44px] text-sm font-semibold text-nokael-accent no-underline hover:bg-nokael-accent-light">
          <MessageSquare className="w-4 h-4" /> Ask dispatch about payment
        </a>
      )}
    </section>
  );
}
