/**
 * server/pdf.js for the offline app: the same invoice and receipt PDFs, drawn with jsPDF
 * because PDFKit needs Node streams.
 */
import { jsPDF } from 'jspdf';

/** An amount for the PDF, such as "Rs. 2,199.00". The built-in PDF fonts have no ₹ glyph. */
function money(amount) {
  return `Rs. ${Number(amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const MARGIN = 48;

class Page {
  constructor(format) {
    this.doc = new jsPDF({ unit: 'pt', format });
    this.width = this.doc.internal.pageSize.getWidth();
    this.height = this.doc.internal.pageSize.getHeight();
    this.y = MARGIN;
  }

  room(height) {
    if (this.y + height > this.height - MARGIN) {
      this.doc.addPage();
      this.y = MARGIN;
    }
  }

  /** Writes text at the left margin (or right-aligned), wrapping long lines, and moves down. */
  text(value, { size = 10, color = '#444444', align = 'left', right } = {}) {
    const doc = this.doc;
    doc.setFontSize(size);
    doc.setTextColor(color);
    const lineHeight = size * 1.3;
    const width = this.width - MARGIN * 2 - (right ? 110 : 0);
    const lines = doc.splitTextToSize(String(value ?? ''), width);
    lines.forEach((line, i) => {
      this.room(lineHeight);
      const baseline = this.y + size;
      if (align === 'right') doc.text(line, this.width - MARGIN, baseline, { align: 'right' });
      else doc.text(line, MARGIN, baseline);
      if (right && i === 0) doc.text(right, this.width - MARGIN, baseline, { align: 'right' });
      this.y += lineHeight;
    });
  }

  gap(lines = 1) {
    this.y += 12 * lines;
  }

  bytes() {
    return new Uint8Array(this.doc.output('arraybuffer'));
  }
}

function send(res, page, fileName) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}.pdf"`);
  res.end(page.bytes());
}

export function streamInvoicePdf(res, invoice, buyer, items, payments) {
  const page = new Page('a4');
  page.text('Buyer Connect', { size: 22, color: '#FF3F6C' });
  page.text('Invoice', { size: 11, color: '#111111', align: 'right' });
  page.gap();
  page.text(`Invoice: ${invoice.invoice_number}`);
  page.text(`Date: ${invoice.invoice_date}`);
  page.text(`Due: ${invoice.due_date}`);
  page.text(`Status: ${invoice.status}`);
  page.gap();
  page.text('Billed to', { size: 12, color: '#111111' });
  page.text(buyer.name);
  page.text(buyer.company);
  page.text(buyer.address);
  if (buyer.gst) page.text(`GST: ${buyer.gst}`);
  page.gap();
  page.text('Line items', { size: 12, color: '#111111' });
  page.gap(0.4);
  items.forEach((item) => {
    page.text(`${item.description}  x ${item.qty}  @ ${money(item.unit_price)}`, {
      color: '#333333',
      right: money(item.qty * item.unit_price)
    });
  });
  page.gap();
  const pending = Math.max(0, invoice.total_amount - invoice.paid_amount);
  page.text(`Total: ${money(invoice.total_amount)}`, { size: 11, color: '#111111' });
  page.text(`Paid: ${money(invoice.paid_amount)}`, { size: 11, color: '#111111' });
  page.text(`Pending: ${money(pending)}`, { size: 11, color: '#111111' });
  if (payments.length) {
    page.gap();
    page.text('Payments', { size: 12, color: '#111111' });
    payments.forEach((p) => page.text(`${p.paid_at}  ${p.method}  ${money(p.amount)}  ${p.receipt_number || ''}`));
  }
  send(res, page, invoice.invoice_number);
}

export function streamReceiptPdf(res, payment, invoice, buyer) {
  const page = new Page('a5');
  page.text('Payment Receipt', { size: 20, color: '#FF3F6C' });
  page.gap();
  const line = (text) => page.text(text, { size: 11, color: '#111111' });
  line(`Receipt: ${payment.receipt_number}`);
  line(`Invoice: ${invoice.invoice_number}`);
  line(`Buyer: ${buyer.company}`);
  line(`Amount: ${money(payment.amount)}`);
  line(`Method: ${payment.method}`);
  line(`Date: ${payment.paid_at}`);
  line(`Reference: ${payment.reference || '-'}`);
  send(res, page, payment.receipt_number);
}
