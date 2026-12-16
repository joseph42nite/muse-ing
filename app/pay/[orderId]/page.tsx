import type { Metadata, Viewport } from "next"
import { notFound, redirect } from "next/navigation"
import { fetchCheckoutOrder, type CheckoutOrder } from "@/lib/server/cashfree"
import Checkout from "./checkout"

// Every checkout (tickets, tips, dedications, venue invoices and subscriptions) sends the payer here: it opens
// Cashfree's hosted checkout for the order (lib/server/cashfree.ts). An order that is already paid, expired or
// cancelled goes straight back to where the payment started, which shows how it ended.

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Secure payment | Muse-ing",
  robots: { index: false, follow: false },
}

export const viewport: Viewport = { themeColor: "#070709" }

export default async function PayPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params
  if (!/^[A-Za-z0-9_-]{3,45}$/.test(orderId)) notFound()

  let order: CheckoutOrder | null
  try {
    order = await fetchCheckoutOrder(orderId)
  } catch {
    return <Shell title="We couldn't reach the payment page" body="Check your connection and reload this page to try again." />
  }
  if (!order) notFound()
  if (order.status !== "ACTIVE" || !order.paymentSessionId) {
    if (order.returnUrl) redirect(order.returnUrl)
    return <Shell title="This payment is closed" body="It has already been paid, or it expired. Start again from where you were." />
  }
  return (
    <Shell title="Opening secure payment" body="Taking you to Cashfree to pay by UPI, card or netbanking.">
      <Checkout sessionId={order.paymentSessionId} mode={order.mode} />
    </Shell>
  )
}

function Shell({ title, body, children }: { title: string; body: string; children?: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#070709] px-6 text-[#F4EFE6]">
      <div className="w-full max-w-sm text-center">
        <p className="logo-mark text-4xl leading-none">
          m<span className="text-[#F4EFE6]/45">-</span>
        </p>
        <h1 className="mt-8 text-2xl font-medium">{title}</h1>
        <p className="mt-3 text-base leading-relaxed text-[#F4EFE6]/75">{body}</p>
        {children}
      </div>
    </main>
  )
}
