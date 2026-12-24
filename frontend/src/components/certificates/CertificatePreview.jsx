import React from 'react';

const CERTIFICATE_FIELDS = [
  { key: 'hallTicketNumber', label: 'Hall Ticket No.' },
  { key: 'registrationNumber', label: 'Registration Number' },
  { key: 'degree', label: 'Degree' },
  { key: 'branch', label: 'Specialization' },
  { key: 'academicYear', label: 'Academic Year' },
  { key: 'graduationYear', label: 'Year of Completion' },
  { key: 'cgpa', label: 'Final CGPA' },
  { key: 'issueDate', label: 'Date of Issue' },
  { key: 'validityPeriod', label: 'Validity' },
  { key: 'aadhaarLastFour', label: 'Aadhaar Last 4 Digits' },
];

const EXTRA_DETAIL_FIELDS = [
  { key: 'fatherName', label: "Father's Name" },
  { key: 'motherName', label: "Mother's Name" },
];

const SAMPLE_VALUES = {
  studentName: 'Sample Student',
  hallTicketNumber: 'SAMPLE-HT-001',
  registrationNumber: 'SAMPLE-REG-001',
  degree: 'Bachelor of Technology',
  branch: 'Engineering',
  academicYear: '2022–2026',
  graduationYear: '2026',
  cgpa: '—',
  issueDate: 'DD/MM/YYYY',
  validityPeriod: 'As specified by institution',
  aadhaarLastFour: '—',
};

function CertificateImage({ src, alt, className }) {
  const isDataUrl = /^data:image\/(png|jpeg);base64,/.test(src || '');
  if (!isDataUrl) return null;
  return <img src={src} alt={alt} className={className} />;
}

export function CertificatePreview({
  config = {},
  student = {},
  credentialIdentifier = 'SAMPLE-CERTIFICATE',
}) {
  const accent = config.accentColor || '#164E63';
  const safeStudent = student || {};
  const visibleFields = CERTIFICATE_FIELDS.filter(
    ({ key }) =>
      key === 'aadhaarLastFour' ||
      !Array.isArray(config.fields) ||
      config.fields.includes(key) ||
      (key === 'hallTicketNumber' && config.fields.includes('rollNumber')) ||
      (key === 'issueDate' && config.fields.includes('issuanceDate'))
  );
  const optionalExtras = EXTRA_DETAIL_FIELDS.filter(({ key }) =>
    Boolean(String(safeStudent[key] || '').trim())
  );
  const allDetailFields = [...visibleFields, ...optionalExtras];

  const values = {
    ...SAMPLE_VALUES,
    ...safeStudent,
    hallTicketNumber: safeStudent.hallTicketNumber || safeStudent.rollNumber || SAMPLE_VALUES.hallTicketNumber,
    aadhaarLastFour: safeStudent.aadhaarLastFour || SAMPLE_VALUES.aadhaarLastFour,
    validityPeriod:
      Number(config.validityMonths ?? 12) > 0
        ? `${config.validityMonths ?? 12} months`
        : 'No expiration',
  };

  return (
    <article
      className="relative mx-auto w-full max-w-[640px] min-h-[780px] overflow-hidden bg-white text-slate-900 shadow-card"
      style={{ border: `5px double ${accent}`, fontFamily: 'Georgia, "Times New Roman", serif' }}
    >
      <div className="absolute inset-[8px] border pointer-events-none" style={{ borderColor: `${accent}88` }} aria-hidden="true" />
      <div className="relative flex min-h-[770px] flex-col px-[8%] py-[7%]">
        {/* Header: Logo, Institution Details, Seal */}
        <header className="grid grid-cols-[18%_1fr_18%] items-center gap-3 text-center">
          <div className="flex h-16 items-center justify-center">
            <CertificateImage
              src={config.institutionLogo}
              alt={`${config.institutionName || 'Institution'} logo`}
              className="max-h-16 max-w-full object-contain"
            />
          </div>
          <div className="min-w-0">
            <p className="text-[clamp(10px,1.9vw,16px)] font-bold uppercase tracking-[0.07em] leading-snug" style={{ color: accent }}>
              {config.institutionName || 'Institution Name'}
            </p>
            {config.institutionSubtitle && (
              <p className="mt-1 text-[clamp(7px,1.1vw,10px)] font-semibold uppercase tracking-wide text-slate-700">
                {config.institutionSubtitle}
              </p>
            )}
            {config.institutionAddress && (
              <p className="mt-1.5 text-[clamp(7px,1.05vw,10px)] leading-snug text-slate-600">
                {config.institutionAddress}
              </p>
            )}
          </div>
          <div className="flex h-16 items-center justify-center">
            <CertificateImage
              src={config.sealImage}
              alt="Institutional seal"
              className="max-h-16 max-w-full rounded-full object-contain"
            />
          </div>
        </header>

        {/* Title Band */}
        <div className="mt-6 border-y py-3.5 text-center" style={{ borderColor: accent }}>
          <h1 className="text-[clamp(13px,2.4vw,21px)] font-bold uppercase tracking-[0.08em]" style={{ color: accent }}>
            {config.certificateTitle || 'Provisional Degree Certificate'}
          </h1>
          <p className="mt-1.5 font-sans text-[clamp(7px,1.05vw,10px)] text-slate-500">
            Certificate No. {credentialIdentifier}
          </p>
        </div>

        {/* Declaration Content */}
        <section className="mt-8 space-y-5">
          <p className="text-[clamp(10px,1.5vw,13px)] leading-[1.8] text-slate-800 text-justify">
            {config.description ||
              'This document certifies that the named candidate has fulfilled the academic requirements of the institution for the award shown below.'}
          </p>
          <p className="text-[clamp(10px,1.5vw,13px)] leading-[1.8] text-slate-900">
            This is to certify that
            <span className="mx-1.5 font-bold underline decoration-dotted underline-offset-4">
              {values.studentName || 'Sample Student'}
            </span>
            has completed the prescribed course of study.
          </p>
        </section>

        {/* Student & Certificate Details — positioned cleanly below the content with generous whitespace */}
        <section className="mt-8 pt-6 pb-5 px-5 rounded-md border border-slate-200 bg-slate-50/70">
          <p className="font-sans text-[clamp(7px,1vw,9px)] font-bold uppercase tracking-[0.12em] text-slate-500 mb-4">
            Candidate &amp; Credential Details
          </p>
          <div className="grid grid-cols-2 gap-x-6 gap-y-4">
            {allDetailFields.map(({ key, label }) => (
              <div key={key} className="min-w-0 border-b border-slate-200/80 pb-2">
                <p className="font-sans text-[clamp(6px,0.95vw,9px)] uppercase tracking-wide text-slate-500">
                  {label}
                </p>
                <p className="mt-1 break-words text-[clamp(9px,1.3vw,12px)] font-semibold text-slate-900">
                  {values[key] || '—'}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Closing Text */}
        <p className="mt-7 text-[clamp(8px,1.25vw,11px)] leading-[1.7] text-slate-700 text-justify">
          {config.closingText ||
            "The certificate is issued subject to the institution's records and is verifiable using the associated digital credential."}
        </p>

        {/* Footer pushed neatly to bottom with breathing room */}
        <footer className="mt-auto pt-12 grid grid-cols-[1fr_1.3fr_1fr] items-end gap-4 text-center">
          <div className="font-sans text-[clamp(7px,1vw,10px)] text-slate-600">
            <p className="font-medium text-slate-800">{safeStudent.issueDate || 'DD/MM/YYYY'}</p>
            <p className="mt-2 border-t border-slate-500 pt-1.5">Date of Issue</p>
          </div>
          <div className="font-sans text-[clamp(7px,1vw,10px)]">
            {config.signatureImage ? (
              <CertificateImage
                src={config.signatureImage}
                alt="Authorized signature"
                className="mx-auto mb-1.5 max-h-11 max-w-full object-contain"
              />
            ) : (
              <div className="mb-2 h-9" />
            )}
            <p className="border-t border-slate-700 pt-1.5 font-bold text-slate-900">
              {config.issuerName || 'Authorized Signatory'}
            </p>
            <p className="mt-0.5 text-slate-600">
              {config.signatureLabel || config.issuerDesignation || 'Authorized Signatory'}
            </p>
          </div>
          <div className="font-sans text-[clamp(7px,1vw,10px)] text-slate-600">
            <p className="font-medium text-slate-800">{config.issuerDesignation || 'Institution Officer'}</p>
            <p className="mt-2 border-t border-slate-500 pt-1.5">Issuing Authority</p>
          </div>
        </footer>
      </div>
    </article>
  );
}
