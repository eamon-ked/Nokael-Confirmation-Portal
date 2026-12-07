import { CheckCircle2, Copy } from 'lucide-react';
import type { TrackView } from './model';
import type { TrackData } from './useTrackJob';

/** Job ref with a copy button, "You booked this", and the Live pill. */
export default function TopBar({ v, d, hideLive }: { v: TrackView; d: TrackData; hideLive?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center min-w-0 -ml-1">
        <button
          type="button"
          onClick={() => d.copy(v.job.job_ref, 'ref')}
          className="flex items-center gap-1.5 min-h-[44px] px-1 rounded-lg text-[13px] text-nokael-text-muted"
          aria-label={`Copy job reference ${v.job.job_ref}`}
        >
          <span>Job <b className="font-semibold text-nokael-primary tabular-nums">{v.job.job_ref}</b></span>
          {d.copied === 'ref' ? <CheckCircle2 className="w-4 h-4 text-nokael-success" /> : <Copy className="w-3.5 h-3.5" />}
          {d.copied === 'ref' && <span className="text-nokael-success font-semibold">Copied</span>}
        </button>
        {v.party === 'booker' && <span className="text-[13px] text-nokael-text-muted truncate">· You booked this</span>}
      </div>
      {!hideLive && v.isActive && v.live && (
        <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-nokael-success bg-nokael-success/10 px-2.5 py-1 rounded-full shrink-0">
          <span className="w-1.5 h-1.5 rounded-full bg-nokael-success animate-pulse" /> Live
        </span>
      )}
    </div>
  );
}
