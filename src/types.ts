// 'returned' (driver couldn't deliver, item going back to sender) and 'cancelled'
// are terminal: nothing in this portal may confirm a step on a job in either state.
export type JobStatus = 'pending' | 'client_pickup' | 'driver_pickup' | 'driver_delivery' | 'completed' | 'returned' | 'cancelled';

// 'four_step' = legacy/default flow with sender + recipient OTP confirmation steps.
// 'driver_only' = new jobs default to this; the driver confirms both pickup and
// delivery in their own app, so client_pickup/client_delivery never apply.
export type ConfirmationMode = 'four_step' | 'driver_only';

export interface Job {
  id: string;
  job_ref: string;
  source: string;
  sender_name: string;
  sender_phone: string;
  recipient_name: string;
  recipient_phone: string;
  pickup_emirate: string;
  pickup_location: string;
  delivery_emirate: string;
  delivery_location: string;
  item_type: string;
  /** Only on the certificate (get_certificate); tracking links never carry it. */
  item_description?: string | null;
  contents_declared?: boolean | null;
  urgency: string;
  status: JobStatus;
  // Returned by get_job_by_token. Absent on stale cached job data from before
  // this field existed — treat missing/undefined as 'four_step' (legacy behavior).
  confirmation_mode?: ConfirmationMode;
  client_pickup_at: string | null;
  driver_pickup_at: string | null;
  driver_delivery_at: string | null;
  client_delivery_at: string | null;
  pickup_lat: number | null;
  pickup_lng: number | null;
  delivery_lat: number | null;
  delivery_lng: number | null;
  driver_lat?: number | null;
  driver_lng?: number | null;
  driver_id?: string | null;
  driver_updated_at?: string | null;
  company_name?: string | null;
  cancellation_reason?: string | null;
  scheduled_pickup_at?: string | null;
  // Windows set on the job form (get_job_by_token; delivery = scheduled_delivery_start/end).
  pickup_window_start?: string | null;
  pickup_window_end?: string | null;
  delivery_window_start?: string | null;
  delivery_window_end?: string | null;
  // When the client's live tracking opens (pickup start - 60 min); null = no time set.
  tracking_opens_at?: string | null;
  driver_arrived_pickup_at?: string | null;
  sender_ready_at?: string | null;
  driver_arrived_delivery_at?: string | null;
  // Only present if get_job_by_token returns them; the UI does not depend on these.
  return_reason?: string | null;
  returned_at?: string | null;
  created_at: string;
  /** Changes on every job write; the link re-checks a dispatch location request on it. */
  updated_at?: string | null;
  driver_phone?: string;
  // OTP System Columns
  otp_sender?: string;
  otp_driver_pickup?: string;
  otp_driver_delivery?: string;
  otp_recipient?: string;
  // Returned by get_job_by_token as a single field scoped to whichever
  // token was presented — replaces the four otp_* fields above as the
  // client-facing source of "my code". The otp_* fields stay in this
  // interface for now since nothing else reads them, but the RPC no
  // longer returns them.
  otp_own?: string;
  token_driver_pickup?: string;
  token_driver_delivery?: string;
  // Multi-stop / round-trip jobs (supabase-multi-stop.sql in nokael-concierge-V2).
  // get_job_by_token returns the stops in order; codes and contact names only
  // on the viewer's own stops ("mine"). One-way jobs: job_kind 'one_way', stops null.
  job_kind?: 'one_way' | 'multi_stop' | 'round_trip';
  stops?: TrackStop[] | null;
  // Waiting time (supabase-waiting-time.sql in nokael-concierge-V2): one row
  // per point the driver waited at, and the company's policy.
  waits?: TrackWait[] | null;
  waiting_policy?: WaitingPolicy | null;
  // Booker link only (supabase-booker-link.sql in nokael-concierge-V2): the
  // person who booked sees both handover codes and what is owed. Null on
  // every other link.
  otp_pickup?: string | null;
  otp_delivery?: string | null;
  payment?: TrackPayment | null;
}

export interface TrackPayment {
  status: 'paid' | 'due' | 'overdue' | 'unbilled';
  amount: number | null;
  currency: string;
  due_date: string | null;
  invoice_number: string | null;
  paid_at: string | null;
  /** What was received, when the invoice is paid (less than amount = waiting added after payment). */
  paid_amount?: number | null;
  /** Waiting time included in amount. */
  waiting?: number | null;
}

export interface WaitingPolicy {
  enabled: boolean;
  free_min: number;
  block_min: number;
  block_aed: number;
  currency: string;
}

export interface TrackWait {
  id: string;
  leg: 'pickup' | 'dropoff' | 'stop';
  seq: number;
  stop_id: string | null;
  arrived_at: string;
  /** When the client's clock starts: arrival, or the window start if the driver was early. */
  clock_start: string;
  ended_at: string | null;
  end_reason: string | null;
  free_min: number;
  block_min: number;
  block_aed: number;
  currency: string;
  wait_min: number | null;
  /** Final charge once the wait is over (null while running). */
  charge_aed: number | null;
  waived: boolean;
}

export interface TrackStop {
  id: string;
  seq: number;
  kind: 'pickup' | 'drop';
  emirate: string | null;
  address: string;
  lat: number | null;
  lng: number | null;
  building: string | null;
  company: string | null;
  item_note: string | null;
  window_start: string | null;
  window_end: string | null;
  arrived_at: string | null;
  handed_at: string | null;
  method: 'otp' | 'ops_override' | null;
  /** Dispatch ended the job before this stop (not visited). */
  skipped_at?: string | null;
  status: 'pending' | 'arrived' | 'handed' | 'skipped';
  mine: boolean;
  contact_name: string | null;
  otp: string | null;
}

/** True for multi-stop and round-trip jobs that carry a stop list. */
export const isStopJob = (job: Pick<Job, 'job_kind' | 'stops'>): boolean =>
  !!job.job_kind && job.job_kind !== 'one_way' && !!job.stops?.length;

export type Step = 'client-pickup' | 'driver-pickup' | 'driver-delivery' | 'client-delivery';

export const VALID_STEPS: Step[] = ['client-pickup', 'driver-pickup', 'driver-delivery', 'client-delivery'];

export const STEP_CONFIG: Record<Step, {
  token_field: string;
  at_field: keyof Job;
  partner_at_field: keyof Job;
  my_otp_field: keyof Job;
  rpc_step: string; // The exact step ID the RPC 'confirm_job_step' expects
  prerequisite_status: JobStatus;
  button_text: string;
  success_message: string;
  not_yet_message: string;
  role: 'sender' | 'driver' | 'recipient';
  partner_role: string;
}> = {
  'client-pickup': {
    token_field: 'token_client_pickup',
    at_field: 'client_pickup_at',
    partner_at_field: 'driver_pickup_at',
    my_otp_field: 'otp_own',
    rpc_step: 'client_pickup',
    prerequisite_status: 'pending',
    button_text: 'Verify Handover',
    success_message: 'Confirmed. Your package is now with the Nokael driver.',
    not_yet_message: 'Your job is being prepared. This link will activate once your driver is assigned.',
    role: 'sender',
    partner_role: 'Courier'
  },
  'driver-pickup': {
    token_field: 'token_driver_pickup',
    at_field: 'driver_pickup_at',
    partner_at_field: 'client_pickup_at',
    my_otp_field: 'otp_own',
    rpc_step: 'driver_pickup',
    prerequisite_status: 'pending',
    button_text: 'Confirm Collection',
    success_message: 'Confirmed. Package collected. Proceed to delivery.',
    not_yet_message: 'Waiting for the sender to confirm handover.',
    role: 'driver',
    partner_role: 'Sender'
  },
  'driver-delivery': {
    token_field: 'token_driver_delivery',
    at_field: 'driver_delivery_at',
    partner_at_field: 'client_delivery_at',
    my_otp_field: 'otp_own',
    rpc_step: 'driver_delivery',
    prerequisite_status: 'driver_pickup',
    button_text: 'Verify Delivery',
    success_message: 'Confirmed. Delivery logged.',
    not_yet_message: 'Package not yet confirmed collected.',
    role: 'driver',
    partner_role: 'Recipient'
  },
  'client-delivery': {
    token_field: 'token_client_delivery',
    at_field: 'client_delivery_at',
    partner_at_field: 'driver_delivery_at',
    my_otp_field: 'otp_own',
    rpc_step: 'client_delivery',
    prerequisite_status: 'driver_pickup',
    button_text: 'Verify Receipt',
    success_message: 'Confirmed. Your receipt has been logged.',
    not_yet_message: 'Your package is on its way.',
    role: 'recipient',
    partner_role: 'Courier'
  }
};
