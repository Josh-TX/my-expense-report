export type ColorSet = { border: string; background: string; hover: string; text: string }

const alpha = (hex: string, o: number) => hex + Math.round(255 * o).toString(16).padStart(2, '0')
const set = (c: string): ColorSet => ({ border: c, background: alpha(c, 0.25), hover: alpha(c, 0.5), text: c })

const COLORS = ['#ff5271', '#51a3ff', '#50e991', '#9269ff', '#ff9b3e', '#0ac3c3', '#ff81f4', '#ffff35']

/** App is dark-only. */
export const theme = {
  colorSets: COLORS.map(set),
  otherColorSet: set('#cccccc'),
  incomeColorSet: { border: '#072207', background: '#286428', hover: '#174317', text: '#286428' } as ColorSet,
  mutedText: '#888888',
  normalText: '#ffffff',
  normalBackground: '#303030',
}
