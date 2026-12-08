import type { jsPDF } from 'jspdf';

// ==========================================
// Arabic in jsPDF documents
// ==========================================
// The PDFs are drawn in Helvetica, which has no Arabic letters, so an address
// like "Suweihan, عزبة سالم بن سلومة المنصوري, Sweihan" came out as junk.
// When a document has Arabic in it, useArabic() switches each Arabic stretch
// of a line to Noto Sans Arabic (public/fonts, OFL) and leaves the rest in
// Helvetica. jsPDF itself joins the letters and lays each Arabic stretch out
// right to left; the line as a whole stays left to right, the way a browser
// shows a mixed address in an English page.
//
// This file is identical in nokael-concierge-V2 and Nokael-Confirmation-Portal
// (src/lib/pdfArabic.ts); edit one, copy it to the other.

const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
const ARABIC_RUN = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]+(?:[  ]+[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]+)*/g;
/** Invisible direction marks some map apps paste into addresses; Helvetica prints them as junk. */
const BIDI_CONTROLS = /[‎‏‪-‮⁦-⁩]/g;
const FAMILY = 'NotoSansArabic';

/** True when the value (a string, or anything JSON-able such as a job) contains Arabic. */
export function hasArabic(value: unknown): boolean {
  if (value == null) return false;
  return ARABIC.test(typeof value === 'string' ? value : JSON.stringify(value));
}

export interface ArabicFonts { normal: string; bold: string } // base64 TTF

let pending: Promise<ArabicFonts | null> | null = null;

const toBase64 = (buf: ArrayBuffer) => {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

/**
 * Fetches the Arabic font once per page load. Resolves to null when it can't
 * be loaded, and the PDF is then drawn as before rather than not at all.
 */
export function loadArabicFonts(): Promise<ArabicFonts | null> {
  pending ??= Promise.all(['Regular', 'Bold'].map(async (w) => {
    const res = await fetch(`/fonts/NotoSansArabic-${w}.ttf`);
    if (!res.ok) throw new Error(`Arabic font: HTTP ${res.status}`);
    return toBase64(await res.arrayBuffer());
  }))
    .then(([normal, bold]) => ({ normal, bold }))
    .catch((err) => { console.warn(err); pending = null; return null; });
  return pending;
}

/** Loads the font only if one of the values has Arabic in it. */
export const arabicFontsFor = (...values: unknown[]) =>
  values.some(hasArabic) ? loadArabicFonts() : Promise.resolve(null);

type Run = { text: string; arabic: boolean };

/** "Suweihan, عزبة سالم, Sweihan" → Latin / Arabic / Latin stretches, in reading order. */
function runs(line: string): Run[] {
  const out: Run[] = [];
  let last = 0;
  for (const m of line.matchAll(ARABIC_RUN)) {
    if (m.index! > last) out.push({ text: line.slice(last, m.index), arabic: false });
    out.push({ text: m[0], arabic: true });
    last = m.index! + m[0].length;
  }
  if (last < line.length) out.push({ text: line.slice(last), arabic: false });
  return out;
}

/**
 * Teaches this jsPDF document to draw Arabic: text(), getTextWidth() and
 * splitTextToSize() (and textWithLink(), which uses them) handle lines that
 * mix Arabic and English. Text without Arabic goes through untouched.
 */
export function useArabic(doc: jsPDF, fonts: ArabicFonts | null | undefined): jsPDF {
  if (!fonts) return doc;
  const d = doc as any;
  d.addFileToVFS(`${FAMILY}-Regular.ttf`, fonts.normal);
  d.addFont(`${FAMILY}-Regular.ttf`, FAMILY, 'normal');
  d.addFileToVFS(`${FAMILY}-Bold.ttf`, fonts.bold);
  d.addFont(`${FAMILY}-Bold.ttf`, FAMILY, 'bold');

  const text = d.text.bind(d);
  const width = d.getTextWidth.bind(d);
  const split = d.splitTextToSize.bind(d);
  const clean = (s: string) => s.replace(BIDI_CONTROLS, '');

  /** Runs f with the Arabic face matching the current weight, then puts the font back. */
  const inArabic = <T>(f: () => T): T => {
    const { fontName, fontStyle } = d.getFont();
    d.setFont(FAMILY, /bold/i.test(fontStyle) ? 'bold' : 'normal');
    try { return f(); } finally { d.setFont(fontName, fontStyle); }
  };
  const lineWidth = (line: string) =>
    runs(line).reduce((sum, r) => sum + (r.arabic ? inArabic(() => width(r.text)) : width(r.text)), 0);

  d.getTextWidth = (s: string) => {
    s = clean(String(s ?? ''));
    return ARABIC.test(s) ? lineWidth(s) : width(s);
  };

  d.splitTextToSize = (s: string | string[], maxWidth: number, opts?: any) => {
    const src = Array.isArray(s) ? s.join('\n') : clean(String(s ?? ''));
    if (!ARABIC.test(src)) return split(Array.isArray(s) ? s : src, maxWidth, opts);
    const out: string[] = [];
    for (const para of src.split(/\r?\n/)) {
      let cur = '';
      for (const word of para.split(/ +/)) {
        const next = cur ? `${cur} ${word}` : word;
        if (cur && lineWidth(next) > maxWidth) { out.push(cur); cur = word; } else cur = next;
      }
      out.push(cur);
    }
    return out;
  };

  d.text = (s: string | string[], x: number, y: number, options?: any, transform?: any) => {
    const lines = (Array.isArray(s) ? s : String(s ?? '').split(/\r?\n/)).map((l) => clean(String(l)));
    if (!lines.some((l) => ARABIC.test(l))) return text(Array.isArray(s) ? lines : lines.join('\n'), x, y, options, transform);
    const opts = { ...(options || {}) };
    const all = opts.maxWidth ? lines.flatMap((l) => d.splitTextToSize(l, opts.maxWidth)) : lines;
    const lh = (d.getFontSize() * d.getLineHeightFactor()) / d.internal.scaleFactor;
    const align = opts.align;
    delete opts.align;
    delete opts.maxWidth;
    all.forEach((line, i) => {
      const ly = y + i * lh;
      if (!ARABIC.test(line)) { text(line, x, ly, { ...opts, align }); return; }
      const w = lineWidth(line);
      let cx = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
      for (const r of runs(line)) {
        if (r.arabic) inArabic(() => { text(r.text, cx, ly, opts); cx += width(r.text); });
        else { text(r.text, cx, ly, opts); cx += width(r.text); }
      }
    });
    return d;
  };
  return doc;
}
