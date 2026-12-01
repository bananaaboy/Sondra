/**
 * A small PDF written by hand, each page one colour — for the tests of the
 * reader. pdf.js is what reads it, so one it accepts is a real PDF.
 */
export function makePdf(colours, size = [200, 300]) {
  const objects = []
  const add = (body) => objects.push(body)
  add('<< /Type /Catalog /Pages 2 0 R >>')
  const first = 3
  add(`<< /Type /Pages /Kids [${colours.map((_, i) => `${first + i * 2} 0 R`).join(' ')}] /Count ${colours.length} >>`)
  colours.forEach(([r, g, b], i) => {
    const stream = `${r} ${g} ${b} rg 0 0 ${size[0]} ${size[1]} re f`
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${size[0]} ${size[1]}] /Contents ${first + i * 2 + 1} 0 R >>`)
    add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
  })
  let out = '%PDF-1.4\n'
  const offsets = []
  objects.forEach((body, index) => {
    offsets.push(out.length)
    out += `${index + 1} 0 obj\n${body}\nendobj\n`
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) out += `${String(offset).padStart(10, '0')} 00000 n \n`
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}
