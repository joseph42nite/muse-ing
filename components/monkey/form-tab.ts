// The landing's form has two buttons on top, Host and Join as artist (overlay.tsx). A link that glides to the form says which one it
// wants with this event: the footer, the loading screen's menu, or an arriving /#join or /#host link.

export type Inquiry = "host" | "artist"

export const FORM_TAB_EVENT = "muse:form-tab"

export const openFormTab = (tab: Inquiry) => window.dispatchEvent(new CustomEvent<Inquiry>(FORM_TAB_EVENT, { detail: tab }))
