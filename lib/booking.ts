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
