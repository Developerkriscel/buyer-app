const PDFDocument = require('pdfkit');

/**
 * An amount for the PDF, such as "Rs. 2,199.00". PDFKit's built-in fonts have no ₹ glyph
 * (it prints as "¹"), so the PDFs spell the currency out.
 */
function money(amount) {
  return `Rs. ${Number(amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function streamInvoicePdf(res, invoice, buyer, items, payments) {
  const doc = new PDFDocument({ margin: 48, size: 'A4' });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${invoice.invoice_number}.pdf"`);
  doc.pipe(res);

  doc.fillColor('#FF3F6C').fontSize(22).text('Krishna Konnect', { continued: false });
  doc.fillColor('#111').fontSize(11).text('Invoice', { align: 'right' });
  doc.moveDown();
  doc.fontSize(10).fillColor('#444');
  doc.text(`Invoice: ${invoice.invoice_number}`);
  doc.text(`Date: ${invoice.invoice_date}`);
  doc.text(`Due: ${invoice.due_date}`);
  doc.text(`Status: ${invoice.status}`);
  doc.moveDown();
  doc.fontSize(12).fillColor('#111').text('Billed to');
  doc.fontSize(10).fillColor('#444');
  doc.text(buyer.name);
  doc.text(buyer.company);
  doc.text(buyer.address);
  if (buyer.gst) doc.text(`GST: ${buyer.gst}`);
  doc.moveDown();
  doc.fontSize(12).fillColor('#111').text('Line items');
  doc.moveDown(0.4);
  items.forEach((item) => {
    const line = item.qty * item.unit_price;
    doc.fontSize(10).fillColor('#333').text(`${item.description}  × ${item.qty}  @ ${money(item.unit_price)}`, {
      continued: true
    });
    doc.text(money(line), { align: 'right' });
  });
  doc.moveDown();
  const pending = Math.max(0, invoice.total_amount - invoice.paid_amount);
  doc.fontSize(11).fillColor('#111');
  doc.text(`Total: ${money(invoice.total_amount)}`);
  doc.text(`Paid: ${money(invoice.paid_amount)}`);
  doc.text(`Pending: ${money(pending)}`);
  if (payments.length) {
    doc.moveDown();
    doc.fontSize(12).text('Payments');
    payments.forEach((p) => {
      doc.fontSize(10).fillColor('#444').text(`${p.paid_at}  ${p.method}  ${money(p.amount)}  ${p.receipt_number || ''}`);
    });
  }
  doc.end();
}

function streamReceiptPdf(res, payment, invoice, buyer) {
  const doc = new PDFDocument({ margin: 48, size: 'A5' });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${payment.receipt_number}.pdf"`);
  doc.pipe(res);
  doc.fillColor('#FF3F6C').fontSize(20).text('Payment Receipt');
  doc.moveDown();
  doc.fillColor('#111').fontSize(11);
  doc.text(`Receipt: ${payment.receipt_number}`);
  doc.text(`Invoice: ${invoice.invoice_number}`);
  doc.text(`Buyer: ${buyer.company}`);
  doc.text(`Amount: ${money(payment.amount)}`);
  doc.text(`Method: ${payment.method}`);
  doc.text(`Date: ${payment.paid_at}`);
  doc.text(`Reference: ${payment.reference || '-'}`);
  doc.end();
}

module.exports = { streamInvoicePdf, streamReceiptPdf };
