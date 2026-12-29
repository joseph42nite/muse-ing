/** What someone can ask for on the booking form (/booking). Shared by the form and its API route. */
export const BOOKING_TYPES = [
  "Book an artist for a private event",
  "Corporate event",
  "Wedding or celebration",
  "Host a gig at my venue",
  "Reserve a table at a gig",
  "Join as an artist",
  "Something else",
] as const

/** The events an artist can pick from when they add an enquiry in their portal. */
export const ENQUIRY_EVENT_TYPES = ["Private event", "Corporate event", "Wedding or celebration", "Venue gig", "Something else"] as const

/** Where a client our team adds by hand got in touch. */
export const ENQUIRY_SOURCES = ["Phone call", "WhatsApp", "Instagram", "Referral", "Email", "Other"] as const

/** What each stage of an enquiry is called on screen and in its history. */
export const ENQUIRY_STATUS_LABELS = {
  pending: "Pending",
  contacted: "Contacted",
  quoted: "Quote sent",
  confirmed: "Converted",
  lost: "Not converted",
} as const
