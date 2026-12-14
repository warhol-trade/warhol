/** The dashboard's sections, shared by the server page and the client shell. */
export const SECTIONS = ["home", "wallet", "agents", "approvals", "apps", "limits", "activity", "cards", "points"] as const;
export type Section = (typeof SECTIONS)[number];
