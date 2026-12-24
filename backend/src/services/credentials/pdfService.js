const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');

const FIELD_LABELS = [
  ['hallTicketNumber', 'Hall Ticket No.'],
  ['registrationNumber', 'Registration Number'],
  ['degree', 'Degree'],
  ['branch', 'Specialization'],
  ['academicYear', 'Academic Year'],
  ['graduationYear', 'Year of Completion'],
  ['cgpa', 'Final CGPA'],
  ['issueDate', 'Date of Issue'],
  ['validityPeriod', 'Validity'],
  ['aadhaarLastFour', 'Aadhaar Last 4 Digits'],
];

const EXTRA_DETAIL_LABELS = [
  ['fatherName', "Father's Name"],
  ['motherName', "Mother's Name"],
];

function imageBuffer(dataUrl) {
  const match = /^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl || '');
  return match ? Buffer.from(match[1], 'base64') : null;
}

function enabledFields(template) {
  if (!Array.isArray(template.fields)) return FIELD_LABELS;
  return FIELD_LABELS.filter(([key]) =>
    key === 'aadhaarLastFour' ||
    template.fields.includes(key) ||
    (key === 'hallTicketNumber' && template.fields.includes('rollNumber')) ||
    (key === 'issueDate' && template.fields.includes('issuanceDate'))
  );
}

async function generateCertificatePdfBuffer(credential, verificationUrl) {
  const claims = credential.credential_claims || {};
  const template = credential.template_snapshot || {};
  const accent = /^#[0-9a-f]{6}$/i.test(template.accentColor || '') ? template.accentColor : '#0D3B3D';
  const width = 595.28;
  const height = 841.89;
  const verificationQr = await QRCode.toBuffer(
    JSON.stringify({
      type: 'CERTVERIFY_CREDENTIAL',
      credentialIdentifier: credential.credential_identifier,
      verificationUrl,
    }),
    { type: 'png', width: 180, margin: 1 }
  );
  const logo = imageBuffer(template.institutionLogo);
  const seal = imageBuffer(template.sealImage);
  const signature = imageBuffer(template.signatureImage);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: true });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Formal double border
    doc.rect(24, 24, width - 48, height - 48).lineWidth(2.2).strokeColor(accent).stroke();
    doc.rect(31, 31, width - 62, height - 62).lineWidth(0.7).strokeColor('#A8BAC3').stroke();

    // Header: logo (left), institution text (center), seal (right)
    if (logo) doc.image(logo, 48, 46, { fit: [64, 64], align: 'center', valign: 'center' });
    if (seal) doc.image(seal, width - 112, 46, { fit: [64, 64], align: 'center', valign: 'center' });

    doc.fillColor(accent)
      .font('Helvetica-Bold')
      .fontSize(17)
      .text(template.institutionName || credential.institution_name || 'Institution Name', 120, 50, {
        width: width - 240,
        align: 'center',
      });
    let headerY = doc.y + 4;
    if (template.institutionSubtitle) {
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#334155')
        .text(template.institutionSubtitle, 120, headerY, { width: width - 240, align: 'center' });
      headerY = doc.y + 3;
    }
    doc.font('Helvetica').fontSize(9).fillColor('#475569')
      .text(template.institutionAddress || credential.institution_address || '', 120, headerY, {
        width: width - 240,
        align: 'center',
      });

    const titleLineY = Math.max(126, doc.y + 18);
    doc.moveTo(48, titleLineY).lineTo(width - 48, titleLineY).lineWidth(1).strokeColor(accent).stroke();

    doc.font('Helvetica-Bold').fontSize(20).fillColor(accent)
      .text(template.certificateTitle || 'PROVISIONAL DEGREE CERTIFICATE', 52, titleLineY + 18, {
        width: width - 104,
        align: 'center',
      });
    doc.font('Helvetica').fontSize(9).fillColor('#64748B')
      .text(`Certificate No. ${credential.credential_identifier}`, 52, doc.y + 6, {
        width: width - 104,
        align: 'center',
      });

    const titleBottomY = doc.y + 14;
    doc.moveTo(48, titleBottomY).lineTo(width - 48, titleBottomY).lineWidth(1).strokeColor(accent).stroke();

    // Declaration Content
    const contentStartY = titleBottomY + 28;
    doc.font('Times-Roman').fontSize(12).fillColor('#111827')
      .text(
        template.description ||
          'This document certifies that the named candidate has fulfilled the academic requirements of the institution for the award shown below.',
        52,
        contentStartY,
        {
          width: width - 104,
          align: 'justify',
          lineGap: 5,
        }
      );

    const introY = doc.y + 20;
    doc.font('Times-Roman').fontSize(12).fillColor('#111827')
      .text('This is to certify that', 52, introY, { continued: true, lineGap: 4 })
      .font('Times-Bold')
      .text(` ${claims.studentName || credential.holder_name || 'Student Name'}`, { continued: true })
      .font('Times-Roman')
      .text(' has completed the prescribed course of study.');

    // Details Section — cleanly below the content with generous whitespace
    const values = {
      hallTicketNumber: claims.hallTicketNumber || claims.rollNumber || '-',
      registrationNumber: claims.registrationNumber || '-',
      degree: claims.degree || '-',
      branch: claims.branch || '-',
      academicYear: claims.academicYear || '-',
      graduationYear: String(claims.graduationYear || '-'),
      cgpa: String(claims.cgpa || '-'),
      issueDate: credential.issued_at ? new Date(credential.issued_at).toISOString().slice(0, 10) : '-',
      validityPeriod: credential.expires_at
        ? `Until ${new Date(credential.expires_at).toISOString().slice(0, 10)}`
        : 'No expiration',
      fatherName: claims.fatherName || '',
      motherName: claims.motherName || '',
      aadhaarLastFour: claims.aadhaarLastFour || '',
    };

    const extras = EXTRA_DETAIL_LABELS.filter(([key]) => Boolean(String(values[key] || '').trim()));
    const rows = [...enabledFields(template), ...extras];
    const rowStep = rows.length > 10 ? 34 : 40;
    const boxY = Math.max(doc.y + 30, 340);
    const boxHeight = Math.max(120, Math.ceil(rows.length / 2) * rowStep + 42);
    doc.roundedRect(48, boxY, width - 96, boxHeight, 7).fillAndStroke('#F8FAFC', '#CBD5E1');
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#64748B')
      .text('CANDIDATE & CREDENTIAL DETAILS', 64, boxY + 14, { width: width - 128 });

    rows.forEach(([key, label], index) => {
      const column = index % 2;
      const row = Math.floor(index / 2);
      const x = 64 + column * 246;
      const y = boxY + 32 + row * rowStep;
      doc.font('Helvetica').fontSize(7.5).fillColor('#64748B').text(label.toUpperCase(), x, y, { width: 226 });
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#111827').text(String(values[key] || '-'), x, y + 11, {
        width: 226,
        height: 20,
        ellipsis: true,
      });
    });

    // Closing Text
    const closingY = Math.min(boxY + boxHeight + 24, 650);
    doc.font('Times-Roman').fontSize(11).fillColor('#1F2937')
      .text(
        template.closingText ||
          "The certificate is issued subject to the institution's records and is verifiable using the associated digital credential.",
        52,
        closingY,
        {
          width: width - 104,
          align: 'justify',
          lineGap: 4,
        }
      );

    // Footer with QR, Signature & Seal
    const footerY = 696;
    doc.image(verificationQr, 52, footerY, { fit: [72, 72] });
    doc.font('Helvetica').fontSize(7).fillColor('#475569')
      .text('SCAN TO VERIFY', 46, footerY + 76, { width: 84, align: 'center' });

    const signatureX = 196;
    if (signature) doc.image(signature, signatureX + 40, footerY - 2, { fit: [120, 42], align: 'center' });
    doc.moveTo(signatureX, footerY + 48).lineTo(signatureX + 200, footerY + 48)
      .lineWidth(0.8).strokeColor('#334155').stroke();
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#111827')
      .text(claims.issuerName || template.issuerName || credential.issuer_name || 'Authorized Signatory', signatureX, footerY + 54, {
        width: 200,
        align: 'center',
      });
    doc.font('Helvetica').fontSize(8).fillColor('#475569')
      .text(template.signatureLabel || claims.issuerDesignation || template.issuerDesignation || 'Issuing Authority', signatureX, footerY + 68, {
        width: 200,
        align: 'center',
      });

    if (seal) doc.image(seal, width - 124, footerY - 2, { fit: [70, 70], align: 'center', valign: 'center' });

    doc.font('Helvetica').fontSize(7).fillColor('#64748B')
      .text(
        'Human-readable representation of a digital credential. Verify the credential and its status in the ProCertify portal.',
        48,
        height - 56,
        { width: width - 96, align: 'center' }
      );
    doc.end();
  });
}

module.exports = {
  generateCertificatePdfBuffer,
};
