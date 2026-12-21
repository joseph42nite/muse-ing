import type { Metadata } from "next"
import { LEGAL } from "@/lib/legal"
import { AdChoiceSetting } from "@/components/ad-choice"

export const metadata: Metadata = {
  title: "Privacy Policy | Muse-ing",
  description: "What personal data Muse-ing collects, why, who it is shared with and how to reach us about it.",
}

export default function PrivacyPage() {
  return (
    <>
      <h1>Privacy Policy</h1>
      <p className="lede">
        This policy explains what personal data {LEGAL.legalName} collects through {LEGAL.brand}, how we use it and
        the choices you have. It is written to meet the Digital Personal Data Protection Act, 2023 and the
        Information Technology Act, 2000 and its rules.
      </p>

      <h2>1. What we collect</h2>
      <ul>
        <li>
          <strong>Audiences:</strong> your name, phone number and (optionally) email when you book a ticket or pay for
          a tip or dedication; song requests, votes and dedication messages you send during a gig.
        </li>
        <li>
          <strong>Artists, promoters and venues:</strong> name, email, phone, social handles, profile details and the
          bank or UPI details needed to pay you.
        </li>
        <li>
          <strong>Booking enquiries:</strong> the name, phone, email, event details and message you send through our
          booking form, plus the page you sent it from and any campaign tags in its link (such as utm_source), so we
          know which of our ads or posts brought you to us.
        </li>
        <li>
          <strong>Payments:</strong> the amount, status and reference of each transaction. Card, UPI PIN and bank
          login details are entered on Cashfree&rsquo;s secure pages and never reach us.
        </li>
        <li>
          <strong>Ticket checkout:</strong> how far each checkout got (opened, filled in, sent to payment), which
          fields were used, any error shown and whether it was on a phone or computer. If you go on to book, this is
          linked to your booking. It is kept by us, uses no cookie and never includes what you typed.
        </li>
        <li>
          <strong>Ad measurement on ticket pages, only if you tap Allow:</strong> your IP address, browser details and
          Meta&rsquo;s cookie IDs, saved when you go on to pay so we can tell Meta about the sale (see Cookies).
        </li>
        <li>
          <strong>Technical data:</strong> basic logs (IP address, browser, pages requested) and cookies needed to
          keep you signed in.
        </li>
      </ul>

      <h2>2. How we use it</h2>
      <ul>
        <li>to confirm bookings and check you in at the venue;</li>
        <li>to process payments, refunds and payouts to artists and promoters;</li>
        <li>to show your requests and dedications to the artist during the gig;</li>
        <li>to send you messages about your booking, such as confirmations or event changes;</li>
        <li>to reply to a booking enquiry by call, WhatsApp or email and put together a quote;</li>
        <li>to see where people have trouble buying tickets, and fix it;</li>
        <li>to prevent fraud, keep the service secure and meet legal and tax obligations.</li>
      </ul>
      <p>
        We do not sell your personal data. We use Meta to measure our own ads, as described under Cookies; we do not
        use your data to show other companies&rsquo; ads.
      </p>

      <h2>3. Who we share it with</h2>
      <ul>
        <li>
          <strong>The event&rsquo;s promoter and venue</strong>, who see the guest list (name and phone) for check-in.
        </li>
        <li>
          <strong>The artist</strong>, who sees your name, requests and dedication messages during their set.
        </li>
        <li>
          <strong>Cashfree Payments</strong>, our payment partner, to process your payment.
        </li>
        <li>
          <strong>Meta Platforms</strong>, through the Meta Pixel on artists&rsquo; booking pages and, if you allow it,
          on ticket pages and from our server when a ticket is paid for, as described under Cookies.
        </li>
        <li>
          <strong>Service providers</strong> that host the site or help us run it, under confidentiality obligations.
        </li>
        <li>
          <strong>Authorities</strong>, when required by law or to protect safety and prevent fraud.
        </li>
      </ul>

      <h2>4. Cookies</h2>
      <p>
        We use essential cookies to keep you signed in and remember basic preferences. On artists&rsquo; booking
        pages (muse-ing.in/artists/&hellip;) we also use the Meta Pixel, which sets Meta cookies and tells Meta
        (Facebook/Instagram) that the page was viewed and, if you send a booking enquiry, that an enquiry was made.
        It helps us measure our ads. Some artists&rsquo; pages also have a separate Meta Pixel for ads to that page, which gets
        the same two signals. Your name, phone, email and the details you type in the form are not sent to
        Meta. You can block it with your browser&rsquo;s tracking protection or an ad blocker, and manage ad
        preferences in your Meta account settings.
      </p>
      <p id="ads">
        <strong>Ticket pages.</strong> On the pages for a paid gig and for booking it, we ask first. Nothing from those
        pages is sent to Meta unless you tap Allow, and you can book either way. If you allow it, Meta sets its cookies
        (kept for up to 90 days) and is told:
      </p>
      <ul>
        <li>
          that the gig was viewed, that tickets were chosen and that payment was started. Your browser sends
          this, with the address of the page, your IP address and browser details;
        </li>
        <li>
          when the payment succeeds, that a purchase was made. Our server sends this with your IP address, browser
          details and Meta&rsquo;s cookie IDs, so Meta can match it to an ad;
        </li>
        <li>the gig, the number of tickets and the amount.</li>
      </ul>
      <p>
        We never send Meta your name, phone, email, ticket code or booking number. We remember your choice for 6 months.
        The browser details saved for the purchase are deleted once it is sent, or within about 3 days if it isn&rsquo;t.
        If you change your mind, nothing more is sent about later visits or bookings; to remove cookies Meta has already set, clear
        this site&rsquo;s cookies in your browser.
      </p>
      <AdChoiceSetting />
      <p>The rest of the site uses no advertising or tracking cookies.</p>

      <h2>5. How long we keep it</h2>
      <p>
        We keep booking and payment records for as long as tax and accounting law requires (generally up to 8 years).
        Other data is kept while your account is active or as long as needed for the purpose it was collected, then
        deleted or anonymised.
      </p>

      <h2>6. Security</h2>
      <p>
        Data is sent over encrypted connections (HTTPS), passwords are stored hashed, and access to personal data is
        limited to people who need it. No system is perfectly secure, but we will notify you and the authorities as
        the law requires if a breach affects your data.
      </p>

      <h2>7. Your rights</h2>
      <p>
        You can ask to see the personal data we hold about you, correct it, or have it erased (subject to records we
        must keep by law), and you can withdraw consent at any time. Email us at{" "}
        <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a> and we will respond within 30 days.
      </p>

      <h2>8. Children</h2>
      <p>
        {LEGAL.brand} is not intended for children under 18 without a parent&rsquo;s or guardian&rsquo;s consent, and
        we do not knowingly collect their data otherwise.
      </p>

      <h2>9. Grievance Officer</h2>
      <p>
        For any concern about your data, contact our Grievance Officer at{" "}
        <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a> or {LEGAL.phone}, {LEGAL.address}. We acknowledge
        complaints within 48 hours and resolve them within 30 days.
      </p>

      <h2>10. Changes</h2>
      <p>We may update this policy; the date at the bottom of the page shows when it last changed.</p>
    </>
  )
}
