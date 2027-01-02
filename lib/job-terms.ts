// The starting terms and cancellation policy on booking job invoices, one clause per line. Admin → Settings
// changes them; each job keeps the wording it was made with (booking_jobs.terms, .cancellation).
import { LEGAL } from "./legal"

export const DEFAULT_JOB_TERMS = [
  "This invoice is from the Artist to the Client for the performance it describes. Muse-ing, operated by Hyphening, arranges the booking and collects payment for the Artist.",
  "The fee is paid in two equal parts. The first 50% confirms the date. The second 50% is due on the date shown on its invoice and must be paid before the performance starts.",
  "All payments are made to Hyphening, which holds them in escrow for the Artist and passes them on to the Artist. Payment to Hyphening settles this invoice. Please do not pay the Artist directly.",
  "Paying online adds a platform fee and the GST on it, shown to the Client before they pay. It goes to Hyphening and is not part of the Artist's fee. Nothing is added to a bank transfer.",
  "The date is held for the Client once the first payment has been received. Until then the Artist may accept another booking.",
  "Travel, accommodation, local transport and meals are included only where agreed in writing.",
  "The Client provides a safe stage, power, and the sound and lights in the Artist's tech rider, ready in time for the sound check.",
  "Extra performance time or changes to the agreed set are at the Artist's discretion and may be charged for.",
  "The Client obtains the permissions and licences the event and venue need.",
  "If tax is deducted at source, the Client shares the TDS certificate (Form 16A) for the amount deducted.",
  `These terms are governed by the laws of India. Disputes go to the courts in ${LEGAL.jurisdiction}.`,
].join("\n")

export const DEFAULT_JOB_CANCELLATION = [
  "Cancelled by the Client 30 days or more before the event: the first payment is refunded, less any travel or accommodation already booked that can't be recovered.",
  "Cancelled by the Client 15 to 29 days before the event: the first 50% is not refundable. Any second payment already made is refunded.",
  "Cancelled by the Client less than 15 days before the event, or on the day: the full fee is payable and not refundable.",
  "Change of date: one change is free if asked for at least 15 days before the event and the Artist is available. Otherwise it counts as a cancellation.",
  "Cancelled by the Artist: everything paid is refunded in full, or a replacement artist is offered if the Client prefers.",
  "Events outside anyone's control (such as natural disaster, government order or serious illness): the booking moves to a new date, or payments are refunded less travel and accommodation costs that can't be recovered.",
  "Refunds are made by Hyphening to the account the payment came from, within 7 working days of being agreed.",
].join("\n")
