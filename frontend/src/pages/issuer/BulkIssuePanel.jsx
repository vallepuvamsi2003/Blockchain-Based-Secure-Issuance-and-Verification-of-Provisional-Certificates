import React, { useState } from 'react';
import Papa from 'papaparse';
import { api } from '../../services/api';
import { DataTable } from '../../components/common/DataTable';
import { Modal } from '../../components/common/Modal';
import { AlertBanner } from '../../components/common/Toast';
import { CertificatePreview } from '../../components/certificates/CertificatePreview';
import { createTemplateWorkbook } from '../../utils/spreadsheetTemplate';

const WORKBOOK_FIELDS = [
  { key: 'holderEmail', label: 'Student Email' },
  { key: 'studentName', label: 'Student Name' },
  { key: 'fatherName', label: "Father's Name" },
  { key: 'motherName', label: "Mother's Name" },
  { key: 'hallTicketNumber', label: 'Hall Ticket No.' },
  { key: 'aadhaarLastFour', label: 'Aadhaar Last 4 Digits' },
  { key: 'registrationNumber', label: 'Registration Number' },
  { key: 'degree', label: 'Degree' },
  { key: 'branch', label: 'Branch' },
  { key: 'academicYear', label: 'Academic Year' },
  { key: 'graduationYear', label: 'Graduation Year' },
  { key: 'cgpa', label: 'CGPA' },
  { key: 'issueDate', label: 'Issue Date' },
  { key: 'validityMonths', label: 'Validity Months' },
  { key: 'remarks', label: 'Remarks' },
];

const HEADER_KEYS = Object.fromEntries([
  ...WORKBOOK_FIELDS.flatMap(({ key, label }) => [
    [label.replace(/[^a-z]/gi, '').toLowerCase(), key],
    [key.toLowerCase(), key],
  ]),
  ['holderemail', 'holderEmail'],
  ['rollnumber', 'hallTicketNumber'],
  ['rollno', 'hallTicketNumber'],
  ['hallticketnumber', 'hallTicketNumber'],
  ['hallticket', 'hallTicketNumber'],
  ['specialization', 'branch'],
  ['aadhaarlastdigits', 'aadhaarLastFour'],
  ['aadharlastdigits', 'aadhaarLastFour'],
  ['aadhaarlastfourdigits', 'aadhaarLastFour'],
  ['aadharlastfourdigits', 'aadhaarLastFour'],
  ['aadhaar', 'aadhaarLastFour'],
  ['aadhar', 'aadhaarLastFour'],
]);

function localId() {
  return globalThis.crypto?.randomUUID?.() || `row-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function asText(value) {
  if (value === undefined || value === null) return '';
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${value.getFullYear()}-${month}-${day}`;
  }
  return String(value).trim();
}

function downloadWorkbook() {
  const workbook = createTemplateWorkbook(WORKBOOK_FIELDS, 'Certificates');
  const url = URL.createObjectURL(new Blob([workbook], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'provisional-certificate-issuance-template.xlsx';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function parseSourceRow(source, rowNumber, holders, template) {
  const values = {};
  for (const [header, value] of Object.entries(source)) {
    const key = HEADER_KEYS[String(header).replace(/[^a-z]/gi, '').toLowerCase()];
    if (key) values[key] = asText(value);
  }

  const normalizedEmail = values.holderEmail?.toLowerCase();
  const lookupHallTicket = values.hallTicketNumber || values.rollNumber || '';
  const byEmail = normalizedEmail
    ? holders.find((candidate) => candidate.email.toLowerCase() === normalizedEmail)
    : null;
  const byRoll = lookupHallTicket
    ? holders.find((candidate) => String(candidate.roll_number || '').toLowerCase() === lookupHallTicket.toLowerCase())
    : null;
  const byReg = values.registrationNumber
    ? holders.find((candidate) => String(candidate.registration_number || '').toLowerCase() === values.registrationNumber.toLowerCase())
    : null;

  const matchedHolders = [byEmail, byRoll, byReg].filter(Boolean);
  const uniqueIds = new Set(matchedHolders.map((candidate) => candidate.id));
  const hasConflictingHolderMatches = uniqueIds.size > 1;
  const mismatchDetails = [];
  if (hasConflictingHolderMatches) {
    if (byEmail) mismatchDetails.push(`Email "${values.holderEmail}" → ${byEmail.full_name} (Hall Ticket: ${byEmail.roll_number || '—'}, Reg: ${byEmail.registration_number || '—'})`);
    if (byRoll && byRoll.id !== byEmail?.id) mismatchDetails.push(`Hall Ticket "${lookupHallTicket}" → ${byRoll.full_name}`);
    if (byReg && byReg.id !== byEmail?.id && byReg.id !== byRoll?.id) mismatchDetails.push(`Reg "${values.registrationNumber}" → ${byReg.full_name}`);
  }
  const holder = hasConflictingHolderMatches ? null : matchedHolders[0];
  const config = template?.template_configuration || {};
  const resolvedHallTicket = lookupHallTicket || holder?.roll_number || '';
  const record = {
    rowId: localId(),
    rowNumber,
    holderId: holder?.id || '',
    holderEmail: holder?.email || values.holderEmail || '',
    studentName: values.studentName || holder?.full_name || '',
    fatherName: values.fatherName || '',
    motherName: values.motherName || '',
    rollNumber: resolvedHallTicket,
    hallTicketNumber: resolvedHallTicket,
    aadhaarLastFour: values.aadhaarLastFour || holder?.aadhaar_last_four || '',
    registrationNumber: values.registrationNumber || holder?.registration_number || '',
    degree: values.degree || holder?.degree || '',
    branch: values.branch || holder?.branch || '',
    academicYear: values.academicYear || holder?.academic_year || '',
    graduationYear: values.graduationYear || String(holder?.graduation_year || ''),
    cgpa: values.cgpa || String(holder?.cgpa ?? ''),
    examMonthYear: '',
    classification: '',
    issueDate: values.issueDate || new Date().toISOString().slice(0, 10),
    validityMonths: values.validityMonths || String(config.validityMonths ?? 12),
    issuerName: config.issuerName || '',
    issuerDesignation: config.issuerDesignation || '',
    remarks: values.remarks || '',
    idempotencyKey: `bulk-${localId()}`,
    status: 'invalid',
    holderMatchError: hasConflictingHolderMatches
      ? `Account mismatch: ${mismatchDetails.join('; ')}. Click Edit to fix.`
      : '',
  };
  return record;
}

function validateLocally(record) {
  const errors = record.holderMatchError ? [record.holderMatchError] : [];
  const required = ['studentName', 'hallTicketNumber', 'registrationNumber', 'degree', 'branch', 'academicYear'];
  required.forEach((field) => {
    if (!String(record[field] || '').trim()) errors.push(`${WORKBOOK_FIELDS.find((item) => item.key === field)?.label || field} is required.`);
  });
  const graduationYear = Number(record.graduationYear);
  if (!Number.isInteger(graduationYear) || graduationYear < 1950 || graduationYear > 2100) {
    errors.push('Graduation year must be between 1950 and 2100.');
  }
  const cgpa = Number(record.cgpa);
  if (!Number.isFinite(cgpa) || cgpa < 0 || cgpa > 10) errors.push('CGPA must be between 0 and 10.');
  if (record.aadhaarLastFour && !/^\d{4}$/.test(record.aadhaarLastFour)) {
    errors.push('Aadhaar must contain only the last four digits.');
  }
  const validityMonths = Number(record.validityMonths);
  if (!Number.isInteger(validityMonths) || validityMonths < 0 || validityMonths > 120) {
    errors.push('Validity must be between 0 and 120 months.');
  }
  if (record.issueDate) {
    const parsedDate = new Date(`${record.issueDate}T00:00:00Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(record.issueDate) ||
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== record.issueDate
    ) errors.push('Issue date must use a valid YYYY-MM-DD date.');
  }
  if (!record.holderId) errors.push('A registered active Student is required.');
  return { ...record, status: errors.length ? 'invalid' : 'valid', errors };
}

function duplicateKey(record, templateId) {
  return [
    record.holderId,
    templateId,
    record.rollNumber,
    record.academicYear,
    record.degree,
    record.branch,
  ].map((value) => String(value || '').trim().toLowerCase()).join('|');
}

export function BulkIssuePanel({ templates, holders, selectedTemplateId, onTemplateChange }) {
  const [rows, setRows] = useState([]);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [validating, setValidating] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [editing, setEditing] = useState(null);
  const [previewing, setPreviewing] = useState(null);

  const selectedTemplate = templates.find((item) => item.id === selectedTemplateId);
  const counts = rows.reduce((summary, row) => {
    summary[row.status] = (summary[row.status] || 0) + 1;
    return summary;
  }, { valid: 0, duplicate: 0, invalid: 0, issued: 0, failed: 0, issuing: 0 });

  const validateRows = async (inputRows, templateId = selectedTemplateId) => {
    const seen = new Set();
    const normalized = inputRows.map((row) => {
      const local = validateLocally(row);
      if (local.status !== 'valid') return local;
      const key = duplicateKey(local, templateId);
      if (seen.has(key)) {
        return { ...local, status: 'duplicate', errors: ['Duplicates an earlier row in this upload.'] };
      }
      seen.add(key);
      return local;
    });

    const validRows = normalized.filter((row) => row.status === 'valid');
    if (!templateId || !validRows.length) {
      setRows(normalized);
      return;
    }

    setValidating(true);
    setError('');
    try {
      const payload = {
        templateId,
        records: validRows.map(({ rowId, rowNumber, holderEmail, holderMatchError, status, errors, ...record }) => record),
      };
      const response = await api.post('/credentials/bulk/validate', payload);
      const serverItems = response.data.items || [];
      const validatedRows = [...normalized];
      validRows.forEach((row, index) => {
        const serverResult = serverItems[index];
        if (serverResult && serverResult.status !== 'valid') {
          const currentIndex = validatedRows.findIndex((item) => item.rowId === row.rowId);
          validatedRows[currentIndex] = {
            ...row,
            status: serverResult.status,
            errors: serverResult.errors || [],
          };
        }
      });
      setRows(validatedRows);
    } catch (err) {
      setRows(normalized);
      setError(err.message || 'Unable to validate certificate records.');
    } finally {
      setValidating(false);
    }
  };

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    setSuccess('');
    setRows([]);
    setFileName(file.name);
    if (!/\.(xlsx|csv)$/i.test(file.name)) {
      setError('Choose an Excel (.xlsx) or CSV file.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('The selected file must be 5 MB or smaller.');
      return;
    }
    if (!selectedTemplateId) {
      setError('Select an active certificate template before uploading records.');
      return;
    }
    try {
      let sourceRows;
      if (/\.csv$/i.test(file.name)) {
        const parsed = Papa.parse(await file.text(), { header: true, skipEmptyLines: 'greedy' });
        if (parsed.errors.length) throw new Error(parsed.errors[0].message);
        sourceRows = parsed.data;
      } else {
        const { readSheet } = await import('read-excel-file/browser');
        const sheetRows = await readSheet(file);
        const headers = sheetRows[0] || [];
        sourceRows = sheetRows.slice(1)
          .filter((row) => row.some((value) => value !== null && value !== undefined && value !== ''))
          .map((row) => Object.fromEntries(headers.map((header, index) => [String(header ?? ''), row[index] ?? ''])));
      }
      if (!sourceRows.length) throw new Error('The selected file has no certificate records.');
      if (sourceRows.length > 100) throw new Error('Upload no more than 100 certificate records at a time.');
      const parsedRows = sourceRows.map((row, index) =>
        parseSourceRow(row, index + 2, holders, selectedTemplate)
      );
      await validateRows(parsedRows);
    } catch (err) {
      setError(err.message || 'Unable to read or validate the selected file.');
    }
  };

  const updateRow = async (rowId, changes) => {
    const updated = rows.map((row) => row.rowId === rowId ? { ...row, ...changes } : row);
    setEditing(null);
    await validateRows(updated);
  };

  const issueValidRecords = async () => {
    if (!selectedTemplateId) return;
    const validRows = rows.filter((row) => row.status === 'valid');
    if (!validRows.length) return;
    setIssuing(true);
    setError('');
    setSuccess('');
    setProgress({ done: 0, total: validRows.length });

    let issuedCount = 0;
    let failedCount = 0;
    for (const row of validRows) {
      setRows((current) => current.map((item) =>
        item.rowId === row.rowId ? { ...item, status: 'issuing', errors: [] } : item
      ));
      const {
        rowId, rowNumber, holderEmail, status, errors, ...record
      } = row;
      try {
        const response = await api.post('/credentials/issue', {
          ...record,
          rollNumber: (row.hallTicketNumber || row.rollNumber || '').trim(),
          templateId: selectedTemplateId,
          holderId: row.holderId,
          graduationYear: Number(row.graduationYear),
          cgpa: Number(row.cgpa),
          validityMonths: Number(row.validityMonths),
        });
        issuedCount += 1;
        setRows((current) => current.map((item) =>
          item.rowId === row.rowId
            ? { ...item, status: 'issued', credentialIdentifier: response.data.credential.credential_identifier }
            : item
        ));
      } catch (err) {
        failedCount += 1;
        const detailText = Array.isArray(err.details) && err.details.length > 0
          ? err.details.map((d) => (d.path ? `${d.path}: ${d.message}` : d.message)).join('; ')
          : '';
        setRows((current) => current.map((item) =>
          item.rowId === row.rowId
            ? { ...item, status: 'failed', errors: [detailText ? `${err.message}: ${detailText}` : (err.message || 'Issuance failed.')] }
            : item
        ));
      } finally {
        setProgress((current) => ({ ...current, done: current.done + 1 }));
      }
    }

    setIssuing(false);
    setSuccess(`Bulk issuance finished: ${issuedCount} issued, ${failedCount} failed.`);
  };

  const columns = [
    { key: 'rowNumber', label: 'Row' },
    { key: 'holderEmail', label: 'Student Email', render: (row) => <span className="text-xs">{row.holderEmail || '—'}</span> },
    { key: 'studentName', label: 'Student' },
    { key: 'hallTicketNumber', label: 'Hall Ticket No.', render: (row) => row.hallTicketNumber || row.rollNumber || '—' },
    { key: 'aadhaarLastFour', label: 'Aadhaar', render: (row) => row.aadhaarLastFour || '—' },
    { key: 'academicYear', label: 'Academic Year' },
    {
      key: 'status',
      label: 'Validation / Result',
      render: (row) => (
        <div>
          <span className={`font-bold ${['invalid', 'duplicate', 'failed'].includes(row.status) ? 'text-[#C2401F]' : 'text-[#0B7A60]'}`}>
            {row.status.toUpperCase()}
          </span>
          {row.credentialIdentifier && <p className="font-mono text-[10px]">{row.credentialIdentifier}</p>}
          {row.errors?.map((message) => <p key={message} className="max-w-48 text-[10px] text-[#C2401F]">{message}</p>)}
        </div>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (row) => (
        <div className="flex items-center gap-2 text-xs font-bold">
          <button type="button" disabled={issuing} onClick={() => setEditing({ ...row })} className="text-[#0D3B3D] hover:underline">Edit</button>
          <button type="button" onClick={() => setPreviewing(row)} className="text-[#5F7A78] hover:underline">Preview</button>
          <button
            type="button"
            disabled={issuing}
            onClick={() => validateRows(rows.filter((item) => item.rowId !== row.rowId))}
            className="text-[#C2401F] hover:underline"
          >
            Delete
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}

      <div className="card-surface p-5 space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_auto] md:items-end">
          <div>
            <label className="mb-1.5 block">Certificate Template</label>
            <select
              value={selectedTemplateId}
              disabled={issuing}
              onChange={(event) => {
                onTemplateChange(event.target.value);
                if (rows.length) validateRows(rows, event.target.value);
              }}
              className="pc-input w-full px-3.5 py-2"
            >
              <option value="">Select a saved template</option>
              {templates.filter((template) => template.status === 'ACTIVE').map((template) => (
                <option key={template.id} value={template.id}>{template.template_name} (v{template.version})</option>
              ))}
            </select>
          </div>
          <button type="button" onClick={downloadWorkbook} className="pc-btn pc-btn-secondary px-4 py-2.5 text-sm">
            Download Excel Template
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="pc-btn pc-btn-coral inline-flex cursor-pointer items-center px-4 py-2.5 text-sm">
            Choose Excel or CSV
            <input type="file" accept=".xlsx,.csv" onChange={handleFile} className="sr-only" disabled={issuing} />
          </label>
          <span className="text-xs text-[#5F7A78]">
            {fileName || 'Use registered Student Email or Hall Ticket No. to match PostgreSQL records. Up to 100 rows.'}
          </span>
        </div>
        <p className="text-xs text-[#5F7A78]">
          Student identity and missing academic details are loaded from registered Student records. Supplied fields can be edited before issue.
        </p>
        {holders.length > 0 && (
          <div className="rounded-[12px] bg-[#EEF5F2] border border-[#D6E5E0] px-3.5 py-2.5 text-xs text-[#0D2B2C]">
            <p className="font-semibold mb-1">Registered Students (use matching Email, Hall Ticket No., Reg No. &amp; Aadhaar):</p>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[#5F7A78]">
              {holders.map((h) => (
                <span key={h.id}>
                  <strong className="text-[#0D2B2C]">{h.full_name}</strong>: {h.email} · HT {h.roll_number || '—'} · Reg {h.registration_number || '—'}{h.aadhaar_last_four ? ` · Aadhaar ${h.aadhaar_last_four}` : ''}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {rows.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-semibold text-[#0D2B2C]">
              {validating ? 'Checking Student records and existing certificates...' : `${counts.valid} valid · ${counts.duplicate} duplicate · ${counts.invalid} invalid · ${counts.issued} issued · ${counts.failed} failed`}
            </p>
            <button
              type="button"
              onClick={issueValidRecords}
              disabled={issuing || validating || counts.valid === 0}
              className="pc-btn pc-btn-coral px-5 py-2.5 text-sm disabled:opacity-60"
            >
              {issuing ? `Issuing ${progress.done}/${progress.total}...` : 'Issue All Valid Certificates'}
            </button>
          </div>
          {issuing && (
            <div className="h-2 overflow-hidden rounded bg-[#D6E5E0]">
              <div className="h-full bg-[#0B7A60] transition-all" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
            </div>
          )}
          <div className="card-surface overflow-hidden">
            <DataTable loading={validating} rows={rows} columns={columns} />
          </div>
        </>
      )}

      <Modal open={Boolean(editing)} onClose={() => !issuing && setEditing(null)} title={`Edit Certificate Row ${editing?.rowNumber || ''}`} maxWidth="max-w-2xl">
        {editing && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block">Registered Student</label>
              <select
                value={editing.holderId}
                onChange={(event) => {
                  const holder = holders.find((item) => item.id === event.target.value);
                  setEditing((current) => ({
                    ...current,
                    holderId: holder?.id || '',
                    holderMatchError: '',
                    holderEmail: holder?.email || '',
                    studentName: holder?.full_name || '',
                    fatherName: '',
                    motherName: '',
                    rollNumber: holder?.roll_number || '',
                    hallTicketNumber: holder?.roll_number || '',
                    aadhaarLastFour: holder?.aadhaar_last_four || '',
                    registrationNumber: holder?.registration_number || '',
                    degree: holder?.degree || '',
                    branch: holder?.branch || '',
                    academicYear: holder?.academic_year || '',
                    graduationYear: String(holder?.graduation_year || ''),
                    cgpa: String(holder?.cgpa ?? ''),
                    examMonthYear: '',
                    classification: '',
                  }));
                }}
                className="pc-input w-full px-3 py-2"
              >
                <option value="">Select Student</option>
                {holders.map((holder) => <option key={holder.id} value={holder.id}>{holder.full_name} ({holder.email})</option>)}
              </select>
            </div>
            {[
              ['studentName', 'Student Name'],
              ['fatherName', "Father's Name"],
              ['motherName', "Mother's Name"],
              ['hallTicketNumber', 'Hall Ticket No.'],
              ['aadhaarLastFour', 'Aadhaar Last 4 Digits'],
              ['registrationNumber', 'Registration Number'],
              ['degree', 'Degree'],
              ['branch', 'Branch'],
              ['academicYear', 'Academic Year'],
              ['graduationYear', 'Graduation Year'],
              ['cgpa', 'CGPA'],
              ['issueDate', 'Issue Date'],
              ['validityMonths', 'Validity Months'],
              ['remarks', 'Remarks'],
              ['issuerName', 'Issuer Name'],
              ['issuerDesignation', 'Issuer Designation'],
            ].map(([key, label]) => (
              <div key={key}>
                <label className="mb-1 block">{label}</label>
                <input
                  type={key === 'issueDate' ? 'date' : key === 'graduationYear' || key === 'cgpa' || key === 'validityMonths' ? 'number' : 'text'}
                  step={key === 'cgpa' ? '0.01' : undefined}
                  maxLength={key === 'aadhaarLastFour' ? 4 : undefined}
                  value={editing[key] || ''}
                  onChange={(event) => {
                    const raw = event.target.value;
                    if (key === 'hallTicketNumber') {
                      setEditing({ ...editing, hallTicketNumber: raw, rollNumber: raw });
                    } else if (key === 'aadhaarLastFour') {
                      setEditing({ ...editing, aadhaarLastFour: raw.replace(/\D/g, '').slice(0, 4) });
                    } else {
                      setEditing({ ...editing, [key]: raw });
                    }
                  }}
                  className="pc-input w-full px-3 py-2"
                />
              </div>
            ))}
            <div className="flex justify-end gap-2 pt-2 sm:col-span-2">
              <button type="button" onClick={() => setEditing(null)} className="pc-btn pc-btn-secondary px-4 py-2 text-sm">Cancel</button>
              <button type="button" onClick={() => updateRow(editing.rowId, editing)} className="pc-btn pc-btn-coral px-4 py-2 text-sm">Save and Validate</button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={Boolean(previewing)} onClose={() => setPreviewing(null)} title={`Sample Preview — Row ${previewing?.rowNumber || ''}`} maxWidth="max-w-3xl">
        {previewing && (
          <CertificatePreview
            config={selectedTemplate?.template_configuration || {}}
            student={previewing}
          />
        )}
      </Modal>
    </div>
  );
}
