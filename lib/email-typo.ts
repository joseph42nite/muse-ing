// Catches the common slips in an email's domain ("gmial.com", "gmail.co", "yaho.com") so the booking form can
// ask "Did you mean …?" before the ticket goes to an address nobody reads. Shared by client and server.

const DOMAINS = [
  "gmail.com",
  "yahoo.com",
  "yahoo.co.in",
  "yahoo.in",
  "hotmail.com",
  "outlook.com",
  "live.com",
  "icloud.com",
  "me.com",
  "rediffmail.com",
  "protonmail.com",
  "proton.me",
  "zoho.com",
  "aol.com",
]

// Known slips that edit distance alone wouldn't settle.
const FIXES: Record<string, string> = {
  "gmail.co": "gmail.com",
  "gmail.cm": "gmail.com",
  "gmail.in": "gmail.com",
  "gmail.co.in": "gmail.com",
  "gmail.con": "gmail.com",
  "gmail.om": "gmail.com",
  "gmai.com": "gmail.com",
  "gmal.com": "gmail.com",
  "gamil.com": "gmail.com",
  "gnail.com": "gmail.com",
  "hotmail.co": "hotmail.com",
  "outlook.co": "outlook.com",
  "yahoo.co": "yahoo.com",
  "icloud.co": "icloud.com",
}

function distance(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      // a swapped pair of letters counts as one slip
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  return d[a.length][b.length]
}

/** The address the guest probably meant, or null when it looks right (or too unlike any common domain). */
export function suggestEmail(input: string): string | null {
  const email = input.trim().toLowerCase()
  const at = email.lastIndexOf("@")
  if (at < 1 || at === email.length - 1) return null
  const user = email.slice(0, at)
  const domain = email.slice(at + 1).replace(/\.+$/, "")
  if (DOMAINS.includes(domain)) return null
  const fix = FIXES[domain]
  if (fix) return `${user}@${fix}`
  // "gmail" with no ending
  if (!domain.includes(".") && DOMAINS.includes(`${domain}.com`)) return `${user}@${domain}.com`
  let best: string | null = null
  let bestD = Infinity
  // short domains (me.com, aol.com) are too close to real company domains to guess at
  for (const d of DOMAINS.filter((x) => x.length >= 8)) {
    const n = distance(domain, d)
    if (n < bestD) [best, bestD] = [d, n]
  }
  // one or two slips from a common domain; further than that it's probably a real company domain
  return best && bestD > 0 && bestD <= (domain.length > 6 ? 2 : 1) ? `${user}@${best}` : null
}
