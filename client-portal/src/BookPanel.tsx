import { useEffect, useRef, useState, type FormEvent } from "react";
import { bookDelivery, brand, supportWhatsApp, type BookingInput } from "./api";
import PlaceField, { type PlaceValue } from "./PlaceField";

const ITEMS: { value: BookingInput["itemType"]; label: string }[] = [
  { value: "document", label: "Documents" },
  { value: "parcel", label: "Parcel" },
  { value: "spare_part", label: "Spare part" },
  { value: "other", label: "Other" },
];
const WHEN: { value: BookingInput["urgency"]; label: string }[] = [
  { value: "immediate", label: "Now" },
  { value: "today", label: "Today" },
  { value: "scheduled", label: "Pick a date" },
];

/** "Book a delivery": sends a request to dispatch, who confirm the price on WhatsApp. */
export default function BookPanel({ businessId, onClose }: { businessId: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);

  const [form, setForm] = useState<BookingInput>({
    pickup: "", delivery: "", recipient: "", itemType: "parcel", urgency: "today", date: "", notes: "",
    description: "", notDeclared: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneRef, setDoneRef] = useState<string | null>(null);
  const empty: PlaceValue = { text: "", coords: null, region: null };
  const [pickup, setPickup] = useState<PlaceValue>(empty);
  const [delivery, setDelivery] = useState<PlaceValue>(empty);
  const set = <K extends keyof BookingInput>(k: K, v: BookingInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!pickup.text.trim() || !delivery.text.trim()) { setError("Add both a pickup and a drop-off address."); return; }
    if (form.urgency === "scheduled" && !form.date) { setError("Pick a date for the delivery."); return; }
    if (!form.notDeclared && !form.description.trim()) { setError("Tell us what we're carrying, or tick \"I'd rather not say\"."); return; }
    setBusy(true);
    setError(null);
    try {
      setDoneRef(await bookDelivery(businessId, {
        ...form, pickup: pickup.text, delivery: delivery.text,
        pickupPin: pickup.coords, deliveryPin: delivery.coords, emirate: pickup.region,
      }));
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg.includes("rate_limited")
        ? "You've sent a lot of requests today. Message dispatch on WhatsApp instead."
        : msg.includes("not_authorized") ? "Your login can't book for this company." : "Couldn't send the request. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const today = new Date().toISOString().slice(0, 10);

  return (
    <dialog ref={ref} className="panel" onClose={onClose} onClick={(e) => e.target === ref.current && ref.current?.close()}>
      <div className="panel-body">
        <div className="panel-head">
          <div>
            <h2>Book a delivery</h2>
            <p className="muted">{brand()} confirms the price on WhatsApp before anything moves.</p>
          </div>
          <button className="close" onClick={() => ref.current?.close()} aria-label="Close">×</button>
        </div>

        {doneRef ? (
          <div className="book-done">
            <h2>Request {doneRef} sent</h2>
            <p className="muted">Dispatch will WhatsApp you a price shortly. It appears here once it's booked.</p>
            <a className="secondary" href={`https://wa.me/${supportWhatsApp()}?text=${encodeURIComponent(`Hi ${brand()}, I just requested ${doneRef} from the client portal.`)}`} target="_blank" rel="noreferrer">
              WhatsApp dispatch
            </a>
            <button className="link" onClick={() => ref.current?.close()}>Done</button>
          </div>
        ) : (
          <form className="book-form" onSubmit={submit}>
            <PlaceField label="Pickup" value={pickup} onChange={setPickup} locate />
            <PlaceField label="Drop-off" value={delivery} onChange={setDelivery} />
            <label>Recipient <span className="muted">(name and phone, optional)</span><input value={form.recipient} onChange={(e) => set("recipient", e.target.value)} maxLength={200} /></label>

            <fieldset className="book-fieldset">
              <legend>What are we carrying?</legend>
              <div className="book-choices">
                {ITEMS.map((i) => (
                  <button type="button" key={i.value} aria-pressed={form.itemType === i.value} onClick={() => set("itemType", i.value)}>{i.label}</button>
                ))}
              </div>
              {!form.notDeclared && (
                <input value={form.description} onChange={(e) => set("description", e.target.value)} maxLength={300}
                  aria-label="Describe what we're carrying" placeholder="Describe it, e.g. signed contract, 3 originals" />
              )}
              <label className="book-check">
                <input type="checkbox" checked={form.notDeclared} onChange={(e) => set("notDeclared", e.target.checked)} />
                <span>I'd rather not say. It's recorded as "not declared" on the certificate.</span>
              </label>
            </fieldset>

            <fieldset className="book-fieldset">
              <legend>When?</legend>
              <div className="book-choices">
                {WHEN.map((w) => (
                  <button type="button" key={w.value} aria-pressed={form.urgency === w.value} onClick={() => set("urgency", w.value)}>{w.label}</button>
                ))}
              </div>
              {form.urgency === "scheduled" && (
                <input type="date" min={today} value={form.date} onChange={(e) => set("date", e.target.value)} aria-label="Delivery date" />
              )}
            </fieldset>

            <label>Notes for dispatch <span className="muted">(optional)</span>
              <textarea value={form.notes} onChange={(e) => set("notes", e.target.value)} maxLength={1000} />
            </label>

            {error && <p className="error" role="alert">{error}</p>}
            <button className="primary" type="submit" disabled={busy}>{busy ? "Sending…" : "Request a price"}</button>
          </form>
        )}
      </div>
    </dialog>
  );
}
