import { jsPDF } from 'jspdf'
import QRCode from 'qrcode'
import { fillPlaceholders, type ContractContent } from './contractTemplate'

// Builds our contract as a real PDF file in browser memory (nothing is saved to disk unless downloaded).
// Same wording and order as printContract in contractTemplate.ts: company, title, number and date, the numbered
// clauses (**bold** kept), the two signature lines, and a QR code to the backend's public verify page.
// Later this Blob is what POST /contracts/{id}/send will carry (see BACKEND_ISSUES.md, issue 1).

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) || window.location.origin

/** the public page the QR code opens: GET /api/loan-origination/contracts/{id}/verify */
export const verifyUrl = (contractId: number) => `${API_BASE}/api/loan-origination/contracts/${contractId}/verify`

export type ContractPdfInput = {
  content: ContractContent
  /** the placeholder values, from valuesFor() */
  values: Record<string, string>
  contractNo: string
  dateText: string
  /** the contract's id on the server, for the QR code; without it the QR code is left out */
  contractId?: number | null
}

// A4 in millimetres
const PAGE_W = 210
const PAGE_H = 297
const MARGIN_X = 22
const MARGIN_TOP = 22
const MARGIN_BOTTOM = 22
const WIDTH = PAGE_W - MARGIN_X * 2
const PT_TO_MM = 0.3528
const INK: [number, number, number] = [33, 37, 41]
const MUTED: [number, number, number] = [110, 117, 125]

// the built-in PDF fonts only know Western characters: swap the odd spaces and marks number formatting can produce
const clean = (text: string) =>
  text
    .replace(/[\u00a0\u2007\u2009\u202f]/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')

type Piece = { text: string; bold: boolean }

// "a **b** c" -> [a ][b (bold)][ c]
function pieces(line: string): Piece[] {
  return line
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((part) =>
      part.startsWith('**') && part.endsWith('**')
        ? { text: part.slice(2, -2), bold: true }
        : { text: part, bold: false },
    )
}

export async function buildContractPdf({ content, values, contractNo, dateText, contractId }: ContractPdfInput): Promise<Blob> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const fill = (t: string) => clean(fillPlaceholders(t, values))
  let y = MARGIN_TOP

  const lineHeight = (size: number) => size * PT_TO_MM * 1.5

  // starts a new page when the next block does not fit
  const ensure = (height: number) => {
    if (y + height > PAGE_H - MARGIN_BOTTOM) {
      doc.addPage()
      y = MARGIN_TOP
    }
  }

  const setFont = (bold: boolean, size: number, color = INK) => {
    doc.setFont('times', bold ? 'bold' : 'normal')
    doc.setFontSize(size)
    doc.setTextColor(...color)
  }

  // writes one paragraph with **bold** words, wrapping word by word inside the page width
  const paragraph = (text: string, size: number) => {
    const lh = lineHeight(size)
    for (const rawLine of text.split('\n')) {
      // each word keeps its own bold flag; spaces are measured with the font of the word before them
      const words: Piece[] = []
      for (const p of pieces(rawLine)) {
        for (const w of p.text.split(/(\s+)/)) if (w) words.push({ text: w, bold: p.bold })
      }
      if (words.length === 0) {
        y += lh * 0.6
        continue
      }
      let x = MARGIN_X
      ensure(lh)
      for (const w of words) {
        setFont(w.bold, size)
        const isSpace = /^\s+$/.test(w.text)
        const width = doc.getTextWidth(isSpace ? ' ' : w.text)
        if (!isSpace && x + width > MARGIN_X + WIDTH && x > MARGIN_X) {
          y += lh
          ensure(lh)
          x = MARGIN_X
        }
        if (isSpace) {
          if (x > MARGIN_X) x += width
          continue
        }
        doc.text(w.text, x, y)
        x += width
      }
      y += lh
    }
  }

  /* ---------- heading ---------- */
  setFont(true, 11, MUTED)
  doc.text(clean(values.companyName ?? '').toUpperCase(), PAGE_W / 2, y, { align: 'center' })
  y += 9
  setFont(true, 17)
  doc.text(fill(content.title), PAGE_W / 2, y, { align: 'center' })
  y += 7
  setFont(false, 10, MUTED)
  doc.text(clean(`Contract No. ${contractNo}  ·  ${dateText}`), PAGE_W / 2, y, { align: 'center' })
  y += 5
  doc.setDrawColor(210, 214, 219)
  doc.setLineWidth(0.3)
  doc.line(MARGIN_X, y, PAGE_W - MARGIN_X, y)
  y += 9

  /* ---------- clauses ---------- */
  content.clauses.forEach((c, i) => {
    ensure(lineHeight(11.5) + lineHeight(10.5) * 2)
    setFont(true, 11.5)
    doc.text(`${i + 1}. ${fill(c.title)}`, MARGIN_X, y)
    y += lineHeight(11.5)
    paragraph(fill(c.body), 10.5)
    y += 3.5
  })

  /* ---------- signatures (and the QR code beside them) ---------- */
  // the gap above the lines plus the lines, labels and QR code
  ensure(14 + 30)
  y += 14
  const colW = 62
  const signY = y
  ;[
    { x: MARGIN_X, label: 'Borrower' },
    { x: MARGIN_X + colW + 10, label: 'For the Lender' },
  ].forEach(({ x, label }) => {
    doc.setDrawColor(...INK)
    doc.line(x, signY, x + colW, signY)
    setFont(true, 10)
    doc.text(label, x, signY + 5)
    setFont(false, 9, MUTED)
    doc.text('Name, signature and date', x, signY + 9.5)
  })

  if (contractId) {
    const qr = await QRCode.toDataURL(verifyUrl(contractId), { margin: 0, width: 240, errorCorrectionLevel: 'M' })
    const size = 24
    const qx = PAGE_W - MARGIN_X - size
    const qy = signY - size + 2
    doc.addImage(qr, 'PNG', qx, qy, size, size)
    setFont(false, 7.5, MUTED)
    doc.text('Scan to verify', qx + size / 2, qy + size + 4, { align: 'center' })
  }

  /* ---------- footer on every page ---------- */
  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p)
    setFont(false, 8, MUTED)
    doc.text(clean(`${contractNo}`), MARGIN_X, PAGE_H - 10)
    doc.text(`Page ${p} of ${pages}`, PAGE_W - MARGIN_X, PAGE_H - 10, { align: 'right' })
  }

  return doc.output('blob')
}

// builds the PDF and saves it to the computer as <contractNo>.pdf
export async function downloadContractPdf(input: ContractPdfInput) {
  const blob = await buildContractPdf(input)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${input.contractNo || 'contract'}.pdf`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
