"use client"

import type React from "react"
import { useState } from "react"
import { Eye, EyeOff } from "lucide-react"
import { cn } from "@/lib/utils"

/**
 * A password (or PIN) field with an eye button that shows what was typed. Takes everything an <input>
 * takes except `type`. Label it with htmlFor, not by wrapping: the button must stay outside the label.
 */
export function PasswordInput({ noun = "password", className, ...props }: { noun?: string } & Omit<React.ComponentProps<"input">, "type">) {
  const [shown, setShown] = useState(false)
  const label = `${shown ? "Hide" : "Show"} ${noun}`
  const Icon = shown ? EyeOff : Eye
  return (
    <div className="relative">
      {/* While shown it is a text field, so keep the browser from spell-checking or capitalizing it. */}
      <input {...props} type={shown ? "text" : "password"} spellCheck={false} autoCapitalize="none" autoCorrect="off" className={cn(className, "pr-12!")} />
      <button
        type="button"
        aria-label={label}
        title={label}
        // Keeps the cursor (and the phone keyboard) in the field.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setShown(!shown)}
        className="absolute right-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full text-[#F4EFE6]/80 transition hover:text-white focus-visible:outline-2 focus-visible:outline-[#F4EFE6]"
      >
        <Icon className="size-5" aria-hidden />
      </button>
    </div>
  )
}
