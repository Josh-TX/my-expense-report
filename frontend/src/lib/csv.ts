import Papa from 'papaparse'

export function parseCsv(file: File): Promise<string[][]> {
  return new Promise((resolve, reject) => {
    Papa.parse<string[]>(file, {
      complete: (results) => (results.errors.length ? reject(new Error(`Error CSV parsing ${file.name}`)) : resolve(results.data)),
      error: (err) => reject(err),
    })
  })
}

export function downloadCsv(rows: (string | number | null | undefined)[][], filename: string) {
  const blob = new Blob([Papa.unparse(rows)], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(a.href)
}
