import type React from "react"
import { cn } from "@/lib/utils"

// The one button for the whole site (design.md §7). Its look lives in app/globals.css under
// "Buttons"; this is the only place that should name those classes.

export type ButtonVariant = "primary" | "secondary" | "danger"
export type ButtonSize = "md" | "sm"

const VARIANT: Record<ButtonVariant, string> = {
  primary: "btn-light",
  secondary: "btn-ghost",
  danger: "btn-red",
}

export interface ButtonLook {
  /** primary: the next thing to do, one per group. secondary: everything beside it. danger: destructive only. */
  variant?: ButtonVariant
  /** sm for rows, toolbars and dialogs. */
  size?: ButtonSize
  /** Fills the width of its container. */
  block?: boolean
}

/**
 * The classes for something that should look like a button but isn't one: a link.
 *   <Link href="/login" className={buttonClass({ variant: "secondary" })}>Sign in</Link>
 */
export function buttonClass({ variant = "primary", size = "md", block = false }: ButtonLook = {}, extra?: string) {
  return cn(VARIANT[variant], size === "sm" && "btn-sm", block && "w-full", extra)
}

/** A button. Pass `type="submit"` in forms; everything else a <button> takes works too. */
export function Button({ variant, size, block, className, ...props }: ButtonLook & React.ComponentProps<"button">) {
  return <button className={buttonClass({ variant, size, block }, className)} {...props} />
}

export default Button
