import type { ReactNode } from 'react';
import { AlertCircle, Lock, MessageSquare, Phone } from 'lucide-react';
import { orgBrand, orgDispatchNumber, orgLogoUrl } from '@/src/lib/org';

// ==========================================
// Branded full-page notice
// ==========================================
// Every dead end (invalid or expired link, locked job, app not configured)
// still looks like the company: logo and name on top, the message in a card,
// and a way to reach dispatch. The brand is the link's organisation when it
// loaded, otherwise the default (Nokael).

const digits = (n: string) => n.replace(/[^\d]/g, '');

interface Props {
  title: string;
  message: ReactNode;
  /** amber (default): link problem · red: locked or broken · grey: nothing to show. */
  tone?: 'warn' | 'error' | 'muted';
  icon?: 'alert' | 'lock';
  /** Prefilled WhatsApp text to dispatch. */
  waText?: string;
  /** Replaces the Call / WhatsApp dispatch buttons. */
  actions?: ReactNode;
  /** Hides the dispatch buttons (e.g. the bare home page). */
  noContact?: boolean;
}

export default function BrandedNotice({ title, message, tone = 'warn', icon = 'alert', waText, actions, noContact }: Props) {
  const brand = orgBrand();
  const dispatch = orgDispatchNumber();
  const Icon = icon === 'lock' ? Lock : AlertCircle;
  const ring = tone === 'error' ? 'bg-red-50 text-red-500' : tone === 'muted' ? 'bg-slate-100 text-slate-400' : 'bg-amber-50 text-amber-500';
  const btn = 'flex items-center justify-center gap-2 min-h-[52px] rounded-full font-semibold text-[15px] no-underline active:scale-[0.98] transition-transform';

  return (
    <div className="min-h-[100dvh] flex flex-col bg-nokael-bg px-5 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <div className="flex-1 flex flex-col items-center justify-center w-full max-w-md mx-auto gap-8">
        <div className="flex flex-col items-center gap-3 text-center">
          <img
            src={orgLogoUrl() || '/nokael-logo.jpg'} alt=""
            className="w-16 h-16 rounded-2xl object-cover shadow-[0_8px_24px_rgba(15,23,42,0.18)]"
            onError={e => { e.currentTarget.style.display = 'none'; }}
          />
          <div>
            <p className="text-[22px] font-extrabold tracking-tight text-nokael-primary">{brand.toUpperCase()}</p>
            <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-nokael-text-muted">Secure chain-of-custody delivery</p>
          </div>
        </div>

        <div className="nokael-card w-full text-center space-y-4 py-8">
          <span className={`w-14 h-14 rounded-full flex items-center justify-center mx-auto ${ring}`}>
            <Icon className="w-7 h-7" />
          </span>
          <div className="space-y-2 px-1">
            <h1 className="text-[20px] font-bold text-nokael-primary leading-snug">{title}</h1>
            <div className="text-[15px] text-nokael-text-muted leading-relaxed">{message}</div>
          </div>
          {actions ?? (!noContact && (
            <div className="space-y-2 pt-2">
              <a href={`tel:+${digits(dispatch)}`} className={`${btn} bg-nokael-primary text-white`}>
                <Phone className="w-5 h-5" /> Call {brand} dispatch
              </a>
              <a
                href={`https://wa.me/${digits(dispatch)}${waText ? `?text=${encodeURIComponent(waText)}` : ''}`}
                target="_blank" rel="noopener noreferrer"
                className={`${btn} bg-white border border-nokael-border text-nokael-primary`}
              >
                <MessageSquare className="w-5 h-5" /> WhatsApp dispatch
              </a>
            </div>
          ))}
        </div>
      </div>
      <p className="text-center text-[12px] text-nokael-text-muted pt-6">© {new Date().getFullYear()} {brand} · Dispatch available 24/7</p>
    </div>
  );
}
