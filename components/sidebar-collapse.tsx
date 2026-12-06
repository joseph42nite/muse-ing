"use client"

import { useSyncExternalStore } from "react"
import { PanelLeftClose, PanelLeftOpen } from "lucide-react"
import { cn } from "@/lib/utils"

// Whether the desktop side menu is folded down to its icons. One choice for every portal on this
// browser, kept in localStorage so it survives a reload.
const KEY = "muse.sidebar.collapsed"
const listeners = new Set<() => void>()

function subscribe(cb: () => void) {
  listeners.add(cb)
  window.addEventListener("storage", cb)
  return () => {
    listeners.delete(cb)
    window.removeEventListener("storage", cb)
  }
}
function read() {
  try {
    return window.localStorage.getItem(KEY) === "1"
  } catch {
    return false
  }
}
function write(collapsed: boolean) {
  try {
    window.localStorage.setItem(KEY, collapsed ? "1" : "0")
  } catch {
    // Private mode: the choice lasts until the page reloads.
  }
  listeners.forEach((l) => l())
}

/** [collapsed, toggle]. Always false on the server and during hydration. */
export function useSidebarCollapsed(): [boolean, () => void] {
  const collapsed = useSyncExternalStore(subscribe, read, () => false)
  return [collapsed, () => write(!collapsed)]
}

/** The button that folds the side menu to icons and opens it again. */
export function SidebarToggle({ collapsed, onToggle, className }: { collapsed: boolean; onToggle: () => void; className?: string }) {
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose
  const label = collapsed ? "Show menu names" : "Hide menu names"
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={label}
      aria-pressed={collapsed}
      title={label}
      className={cn(
        "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#F4EFE6]/70 transition hover:bg-white/[0.08] hover:text-white",
        className,
      )}
    >
      <Icon className="h-[18px] w-[18px]" />
    </button>
  )
}
