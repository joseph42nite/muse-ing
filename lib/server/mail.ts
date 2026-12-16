// Sending email over SMTP (any provider: Google Workspace or Gmail with an app password, Zoho, GoDaddy,
// Resend's SMTP, Amazon SES). Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and MAIL_FROM in the env.
// Without them nothing is sent, and callers record why.
import nodemailer from "nodemailer"

export const mailConfigured = () => !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)

let transport: ReturnType<typeof nodemailer.createTransport> | null = null
function transporter() {
  if (!transport) {
    const port = Number(process.env.SMTP_PORT || 587)
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465, // 465 is TLS from the start; 587 upgrades with STARTTLS
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    })
  }
  return transport
}

export interface Mail {
  to: string
  subject: string
  html: string
  text: string
  attachments?: { filename: string; content: Buffer; cid?: string; contentType?: string }[]
}

/** Sends one email. Throws when SMTP isn't set up or the server refuses it. */
export async function sendMail(m: Mail) {
  if (!mailConfigured()) throw new Error("Email isn't set up: SMTP_HOST, SMTP_USER and SMTP_PASS are missing.")
  const from = process.env.MAIL_FROM || `Muse-ing <${process.env.SMTP_USER}>`
  return transporter().sendMail({ from, replyTo: process.env.MAIL_REPLY_TO || undefined, ...m })
}
