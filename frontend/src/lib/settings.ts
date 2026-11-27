export type Settings = {
  recentMonthCount: number
  maxGraphCategories: number
  requiredDaysForLatestMonth: number
  reportColorDeadZone: number
  reportColorSevereZScore: number
}

export const DEFAULT_SETTINGS: Settings = {
  recentMonthCount: 24,
  maxGraphCategories: 8,
  requiredDaysForLatestMonth: 25,
  reportColorDeadZone: 5,
  reportColorSevereZScore: 2,
}
