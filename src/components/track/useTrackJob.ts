// Data for the tracking page: the job, the driver card, handover GPS, and the
// refresh rules. Moved from TrackPage.tsx as is — no new polling.
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase, isSupabaseConfigured } from '@/src/lib/supabase';
import { Job, isStopJob } from '@/src/types';
import { isLinkExpired, redirectToBooking } from '@/src/lib/constants';
import { useOrgForToken, orgBrand } from '@/src/lib/org';
import { appUrl, getFeedback, issueAppToken, store } from '@/src/lib/clientApp';
import type { DriverContact, PodFix } from '@/src/lib/cocPdf';
import { enableTrackingPush, trackingPushState, type TrackingPushState } from '@/src/lib/push';
import { useLinkSeen } from '@/src/lib/linkSeen';
import { ACTIVE_POLL_MS, AT_POINT_POLL_MS, Party } from './helpers';

/** `enabled` is false only for the dev-only mock states (nothing is fetched or written). */
export function useTrackJob(token: string | undefined, enabled = true) {
  const live = enabled ? token : undefined;
  // The job's company: its name, dispatch number and time zone (Nokael until loaded).
  useOrgForToken(live);
  // Let dispatch see the client has opened this link (and when they last looked).
  useLinkSeen(live);
  const [search] = useSearchParams();
  // Whose link this is comes from the token (link_party); ?for= is only the
  // fallback while that loads, or before the migration is applied — a
  // recipient link shared without ?for=recipient used to read like the sender's.
  const [tokenParty, setTokenParty] = useState<Party | null>(null);
  useEffect(() => {
    if (!live) return;
    supabase.rpc('link_party', { p_token: live }).then(({ data, error: err }) => {
      if (!err && (data === 'sender' || data === 'recipient' || data === 'booker')) setTokenParty(data);
    });
  }, [live]);
  const party: Party = tokenParty ?? (search.get('for') === 'recipient' ? 'recipient' : 'sender');
  const staffView = search.get('staff') === '1';

  const [job, setJob] = useState<Job | null>(null);
  const [driver, setDriver] = useState<DriverContact | null>(null);
  const [loading, setLoading] = useState(true);
  const [pushState, setPushState] = useState<TrackingPushState>(() => (token && enabled ? trackingPushState(token) : 'unsupported'));
  const [pushBusy, setPushBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [, setTick] = useState(0);

  // Review popup: once the job is delivered (live or on the first visit after),
  // once per link; ?review=1 (the "Delivered" push) opens it again. Never after
  // feedback was sent.
  const [reviewOpen, setReviewOpen] = useState(false);
  const reviewKey = `nokael_review_popup_${token}`;
  const reviewForced = search.get('review') === '1';
  const delivered = job?.status === 'completed';
  useEffect(() => {
    if (!delivered || !live) return;
    if (!reviewForced && store.get(reviewKey)) return;
    if (store.get(`nokael_feedback_${live}`)) return;
    let alive = true;
    const t = setTimeout(async () => {
      const f = staffView ? null : await getFeedback(live).catch(() => null);
      if (alive && !f?.rating) setReviewOpen(true);
    }, 700);
    return () => { alive = false; clearTimeout(t); };
  }, [delivered, live, reviewForced, reviewKey, staffView]);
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
    if (!live) return;
    const { data, error: err } = await supabase.rpc('get_job_by_token', { p_token: live }).maybeSingle();
    if (isLinkExpired(err)) {
      // Expired = delivered over 24h ago. Job details stay hidden; a client link
      // goes straight to its client app (review on top, re-book, install) —
      // client_app_issue ignores the expiry. Driver links have no app token, so
      // they go to booking. Dispatch's ?staff=1 preview must not write, so it
      // gets an in-page preview instead.
      if (staffView) { setExpired(true); setLoading(false); return; }
      const appToken = await issueAppToken(live);
      if (appToken) { window.location.replace(`${appUrl(appToken)}?review=${encodeURIComponent(live)}`); return; }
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
  }, [live, staffView]);

  // Driver contact card. Missing RPC (migration not applied) or no driver
  // yet both just leave the card empty; the page falls back to dispatch.
  const fetchDriver = useCallback(async () => {
    if (!live) return;
    const { data, error: err } = await supabase.rpc('get_job_driver_by_token', { p_token: live }).maybeSingle();
    if (!err) setDriver((data as DriverContact) || null);
  }, [live]);

  // Handover GPS for the COC certificate. Missing RPC (supabase-coc-gps-migration.sql
  // not applied) just leaves it empty; the certificate prints without coordinates.
  const [pod, setPod] = useState<PodFix[]>([]);
  const fetchPod = useCallback(async () => {
    if (!live) return;
    const { data, error: err } = await supabase.rpc('get_job_pod_by_token', { p_token: live });
    if (!err) setPod((data as PodFix[]) || []);
  }, [live]);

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
    if (!live || !job?.id || !isActive) return;
    const channel = supabase
      .channel(`job:${job.id}`)
      .on('broadcast', { event: 'job_updated' }, () => fetchJob())
      .subscribe();
    const poll = setInterval(() => { if (document.visibilityState === 'visible') fetchJob(); }, driverAtPoint ? AT_POINT_POLL_MS : ACTIVE_POLL_MS);
    return () => {
      supabase.removeChannel(channel);
      clearInterval(poll);
    };
  }, [live, job?.id, isActive, fetchJob, driverAtPoint]);

  // A tab opened hours ago and brought back (switching apps, the back-forward
  // cache, coming back online) reloads at once, whatever the job's state.
  useEffect(() => {
    if (!live) return;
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
  }, [live, fetchJob]);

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
    if (!live || readyBusy || staffView) return;
    setReadyBusy(true);
    setReadyError(null);
    const { data, error: err } = await supabase.rpc('mark_package_ready', { p_token: live });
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
    if (!live || pushBusy) return;
    setPushBusy(true);
    try {
      setPushState(await enableTrackingPush(live));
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

  return {
    job, driver, pod, party, tokenParty, staffView, loading, error, expired, isActive,
    push: { state: pushState, busy: pushBusy, turnOn: turnOnPush },
    ready: { busy: readyBusy, error: readyError, mark: markReady },
    review: { open: reviewOpen, close: closeReview },
    copy, copied, share, refetch: fetchJob,
  };
}

export type TrackData = ReturnType<typeof useTrackJob>;
