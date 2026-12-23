// Getting the venue screen onto the LED: full screen, and finding the second display.
// Chrome and Edge can name the displays (Window Management API, needs the artist's permission);
// everywhere else the artist drags the window across.

export interface Display {
  isInternal?: boolean
  isPrimary?: boolean
  availLeft: number
  availTop: number
  availWidth: number
  availHeight: number
}

/** The display to move to, or null to stay put (already on the LED, or there is only one display). */
export function pickLedDisplay<T extends Display>(screens: readonly T[], current: T): T | null {
  // A laptop's own panel is "internal". A desktop has none, so there the main display is the artist's.
  const own = (s: T) => (screens.some((x) => x.isInternal) ? Boolean(s.isInternal) : Boolean(s.isPrimary))
  if (!own(current)) return null
  return screens.find((s) => s !== current && !own(s)) ?? null
}

/** Finds the LED from this window. With `ask` false it never brings up the browser's permission question. */
export async function findLedDisplay(ask: boolean): Promise<Display | null> {
  const w = window as any
  if (!w.getScreenDetails || !w.screen?.isExtended) return null
  try {
    if (!ask) {
      const status = await navigator.permissions.query({ name: "window-management" as PermissionName })
      if (status.state !== "granted") return null
    }
    const details = await w.getScreenDetails()
    return pickLedDisplay(details.screens as Display[], details.currentScreen)
  } catch {
    return null // refused, or not supported: full screen still works on the display the window is on
  }
}

/** Older iPads only know the webkit names. iPhones may have neither. */
export const fullscreenElement = (): Element | null => document.fullscreenElement ?? (document as any).webkitFullscreenElement ?? null

export const canFullscreen = (): boolean => {
  const root = document.documentElement as any
  return Boolean(root.requestFullscreen || root.webkitRequestFullscreen)
}

export async function enterFullscreen(display: Display | null) {
  const root = document.documentElement as any
  if (root.requestFullscreen) await root.requestFullscreen(display ? { screen: display } : undefined)
  else await root.webkitRequestFullscreen()
}

export async function leaveFullscreen() {
  const d = document as any
  await (d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.())
}
