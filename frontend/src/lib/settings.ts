export type Settings = {
  recentMonthCount: number
  maxGraphCategories: number
  requiredDaysForLatestMonth: number
  reportColorDeadZone: number
  reportColorSevereZScore: number
}

/** Stored in the same settings.json; the backend reads these for Plaid. Not part of the numeric settings UI. */
export type PlaidSettings = { plaidClientId?: string; plaidEnv?: string }

export const DEFAULT_SETTINGS: Settings = {
  recentMonthCount: 24,
  maxGraphCategories: 8,
  requiredDaysForLatestMonth: 25,
  reportColorDeadZone: 5,
  reportColorSevereZScore: 2,
}
