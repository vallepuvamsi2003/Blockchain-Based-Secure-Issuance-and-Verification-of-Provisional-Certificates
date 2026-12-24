import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../services/api';
import { AlertBanner } from '../../components/common/Toast';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Modal } from '../../components/common/Modal';
import { PageHeader } from '../../components/common/DashboardPrimitives';
import { IconCheck, IconDownload, IconQr, IconShield } from '../../components/common/Icons';

const FILTER_TABS = [
  { key: '', label: 'All Requests' },
  { key: 'PENDING', label: 'Pending Approval' },
  { key: 'APPROVED', label: 'Approved (Verify with ID)' },
  { key: 'REJECTED', label: 'Rejected' },
];

export function VerifierRequestsPage() {
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [credentialInputs, setCredentialInputs] = useState({});
  const [noteInputs, setNoteInputs] = useState({});
  const [qrResult, setQrResult] = useState(null);

  const load = useCallback(() => {
    setLoading(true);
    const params = filter ? `?status=${encodeURIComponent(filter)}` : '';
    api
      .get(`/verification/requests${params}`)
      .then((res) => {
        const list = res.data.items || [];
        setItems(list);
        setCredentialInputs((prev) => {
          const next = { ...prev };
          list.forEach((item) => {
            if (next[item.id] === undefined) {
              next[item.id] = item.verified_credential_identifier || item.credential_identifier || '';
            }
          });
          return next;
        });
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [filter]);

  useEffect(() => {
    load();
  }, [load]);

  const handleDecision = async (reqItem, action) => {
    setBusyId(reqItem.id);
    setError('');
    setSuccess('');
    try {
      await api.patch(`/verification/requests/${reqItem.id}/${action}`, {
        reviewerNotes: (noteInputs[reqItem.id] || '').trim(),
      });
      setSuccess(
        action === 'approve'
          ? `Approved request from ${reqItem.student_name}. You can now enter the Credential ID below to verify and generate a QR code.`
          : `Rejected request from ${reqItem.student_name}.`
      );
      load();
    } catch (err) {
      setError(err.message || `Unable to ${action} request.`);
    } finally {
      setBusyId(null);
    }
  };

  const handleVerifyAndQr = async (e, reqItem) => {
    e.preventDefault();
    const credentialIdentifier = (credentialInputs[reqItem.id] || '').trim();
    if (!credentialIdentifier) {
      setError('Please enter a Credential ID to verify.');
      return;
    }
    setBusyId(reqItem.id);
    setError('');
    setSuccess('');
    try {
      const res = await api.post(`/verification/requests/${reqItem.id}/verify-and-qr`, {
        credentialIdentifier,
      });
      setQrResult({
        request: res.data.request,
        verification: res.data.verification,
        qrDataUrl: res.data.qrDataUrl,
        qrPayload: res.data.qrPayload,
      });
      setSuccess(`Verified ${credentialIdentifier} and generated QR code from student details.`);
      load();
    } catch (err) {
      setError(err.message || 'Verification failed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-[18px]">
      <PageHeader
        title="Student Verification Requests"
        description="Review certificate details submitted by students. Approve a request to unlock Credential ID verification and QR code generation from the student's details."
      />

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}

      <div className="flex flex-wrap gap-2">
        {FILTER_TABS.map((t) => (
          <button
            key={t.key || 'all'}
            type="button"
            onClick={() => setFilter(t.key)}
            className={`px-4 py-2 rounded-[12px] text-sm font-bold transition ${
              filter === t.key
                ? 'bg-[#0D3B3D] text-white shadow-card'
                : 'bg-white border border-[#D6E5E0] text-[#0D2B2C] hover:bg-[#DCF5EE]/50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="card-surface p-8 text-sm text-[#5F7A78]">Loading verification requests...</div>
      ) : items.length === 0 ? (
        <div className="card-surface p-10 text-center space-y-2">
          <h3 className="font-display text-[17px] font-bold text-[#0D2B2C]">No Verification Requests</h3>
          <p className="text-sm text-[#5F7A78]">
            When students submit their certificate details for verification, their requests will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-[18px]">
          {items.map((item) => (
            <div key={item.id} className="card-surface p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-[18px] font-bold text-[#0D2B2C]">{item.student_name}</h3>
                    <StatusBadge value={item.status} />
                    {item.verification_status && (
                      <StatusBadge value={item.verification_status} />
                    )}
                  </div>
                  <p className="text-xs text-[#5F7A78] mt-1">
                    Submitted by {item.holder_full_name} ({item.holder_email}) • {new Date(item.created_at).toLocaleString()}
                  </p>
                </div>
                {item.credential_identifier && (
                  <span className="font-mono text-xs font-bold px-3 py-1 rounded-full bg-[#EEF5F2] border border-[#D6E5E0] text-[#0D3B3D]">
                    Ref: {item.credential_identifier}
                  </span>
                )}
              </div>

              {/* Student-filled Certificate Details */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 bg-[#EEF5F2] border border-[#D6E5E0] rounded-[16px] p-4 text-xs">
                <div>
                  <span className="text-[#5F7A78] block">Student Name</span>
                  <span className="font-bold text-[#0D2B2C]">{item.student_name}</span>
                </div>
                <div>
                  <span className="text-[#5F7A78] block">Roll Number</span>
                  <span className="font-bold text-[#0D2B2C]">{item.roll_number}</span>
                </div>
                <div>
                  <span className="text-[#5F7A78] block">Registration No.</span>
                  <span className="font-semibold text-[#0D2B2C]">{item.registration_number || '—'}</span>
                </div>
                <div>
                  <span className="text-[#5F7A78] block">Degree & Branch</span>
                  <span className="font-bold text-[#0D2B2C]">
                    {item.degree} ({item.branch})
                  </span>
                </div>
                <div>
                  <span className="text-[#5F7A78] block">CGPA</span>
                  <span className="font-display font-bold text-[#0D2B2C]">{item.cgpa ?? '—'}</span>
                </div>
                <div>
                  <span className="text-[#5F7A78] block">Academic Year</span>
                  <span className="font-semibold text-[#0D2B2C]">{item.academic_year || '—'}</span>
                </div>
                <div>
                  <span className="text-[#5F7A78] block">Graduation Year</span>
                  <span className="font-semibold text-[#0D2B2C]">{item.graduation_year || '—'}</span>
                </div>
                <div className="col-span-2">
                  <span className="text-[#5F7A78] block">Institution</span>
                  <span className="font-semibold text-[#0D2B2C]">{item.institution_name || '—'}</span>
                </div>
                <div>
                  <span className="text-[#5F7A78] block">Issue Date</span>
                  <span className="font-semibold text-[#0D2B2C]">
                    {item.issue_date ? new Date(item.issue_date).toLocaleDateString() : '—'}
                  </span>
                </div>
                {item.notes && (
                  <div className="col-span-2 sm:col-span-3 lg:col-span-5 pt-2 border-t border-[#D6E5E0]">
                    <span className="text-[#5F7A78] block">Student Notes</span>
                    <span className="text-[#0D2B2C]">{item.notes}</span>
                  </div>
                )}
              </div>

              {/* Pending Actions */}
              {item.status === 'PENDING' && (
                <div className="flex flex-col sm:flex-row sm:items-end gap-3 pt-2 border-t border-[#D6E5E0]">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-[#5F7A78] mb-1">
                      Reviewer Notes (Optional)
                    </label>
                    <input
                      value={noteInputs[item.id] || ''}
                      onChange={(e) => setNoteInputs((prev) => ({ ...prev, [item.id]: e.target.value }))}
                      placeholder="Add approval or rejection comment..."
                      className="pc-input w-full px-3.5 py-2 text-sm"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => handleDecision(item, 'approve')}
                      className="pc-btn pc-btn-teal inline-flex items-center gap-1.5 px-4 py-2.5 text-sm disabled:opacity-60"
                    >
                      <IconCheck className="w-4 h-4" /> Approve Request
                    </button>
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => handleDecision(item, 'reject')}
                      className="pc-btn px-4 py-2.5 text-sm bg-[#FFE6DF] text-[#C2401F] border border-[#FF6B4A]/40 hover:bg-[#ffd8ce] disabled:opacity-60"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              )}

              {/* Approved: Verify with Credential ID & Generate QR from Student Details */}
              {item.status === 'APPROVED' && (
                <form
                  onSubmit={(e) => handleVerifyAndQr(e, item)}
                  className="rounded-[16px] bg-[#DCF5EE]/50 border border-[#7FD8C4]/70 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-bold text-[#0D3B3D]">
                      <IconShield className="w-4 h-4 text-[#0B7A60]" />
                      <span>Approved — Verify with Credential ID &amp; Generate QR Code</span>
                    </div>
                    <Link
                      to={`/verifier/verify?requestId=${encodeURIComponent(item.id)}${
                        credentialInputs[item.id] ? `&id=${encodeURIComponent(credentialInputs[item.id])}` : ''
                      }`}
                      className="text-xs font-bold text-[#0B7A60] hover:underline"
                    >
                      Open in Verify Page →
                    </Link>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <input
                      required
                      value={credentialInputs[item.id] || ''}
                      onChange={(e) =>
                        setCredentialInputs((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      placeholder="Enter Credential ID (e.g. CERT-2026-4E9263E0)"
                      className="pc-input flex-1 px-3.5 py-2.5 font-mono text-sm bg-white"
                    />
                    <button
                      type="submit"
                      disabled={busyId === item.id}
                      className="pc-btn pc-btn-coral inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm disabled:opacity-60"
                    >
                      <IconQr className="w-4 h-4" />
                      {busyId === item.id ? 'Verifying...' : 'Verify & Generate QR'}
                    </button>
                  </div>
                  {item.verified_credential_identifier && (
                    <p className="text-xs text-[#0B7A60] font-semibold">
                      Last verified with <span className="font-mono">{item.verified_credential_identifier}</span>
                      {item.verification_status ? ` — ${item.verification_status.replace(/_/g, ' ')}` : ''}
                      {item.verified_at ? ` (${new Date(item.verified_at).toLocaleString()})` : ''}
                    </p>
                  )}
                </form>
              )}

              {item.status === 'REJECTED' && item.reviewer_notes && (
                <div className="rounded-[12px] bg-[#FFE6DF] border border-[#FF6B4A]/40 px-3.5 py-2 text-xs text-[#C2401F]">
                  <strong>Rejection reason:</strong> {item.reviewer_notes}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Generated QR Code Modal */}
      <Modal
        open={Boolean(qrResult)}
        onClose={() => setQrResult(null)}
        title="Verification Result & Generated QR Code"
        maxWidth="max-w-2xl"
      >
        {qrResult && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-[16px] bg-[#EEF5F2] border border-[#D6E5E0]">
              <div>
                <p className="text-xs font-bold uppercase text-[#5F7A78]">Verification Outcome</p>
                <p className="font-display text-lg font-bold text-[#0D2B2C]">
                  {qrResult.verification?.verificationStatus?.replace(/_/g, ' ')}
                </p>
                {qrResult.verification?.failureReason && (
                  <p className="text-xs text-[#C2401F] mt-0.5">{qrResult.verification.failureReason}</p>
                )}
              </div>
              <StatusBadge value={qrResult.verification?.verificationStatus} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 items-center">
              <div className="text-center space-y-3">
                <img
                  src={qrResult.qrDataUrl}
                  alt="Generated QR code from student details"
                  className="w-52 h-52 mx-auto border border-[#D6E5E0] rounded-[16px] p-2 bg-white"
                />
                <a
                  href={qrResult.qrDataUrl}
                  download={`verified-${qrResult.qrPayload?.credentialIdentifier || 'certificate'}-qr.png`}
                  className="pc-btn pc-btn-coral inline-flex items-center gap-2 px-4 py-2 text-xs"
                >
                  <IconDownload className="w-3.5 h-3.5" /> Download QR Code
                </a>
              </div>

              <div className="space-y-2 text-xs bg-[#EEF5F2] border border-[#D6E5E0] rounded-[16px] p-4">
                <p className="font-bold text-[#0D2B2C] uppercase tracking-wider mb-2">
                  Student Details Encoded in QR
                </p>
                <p><strong>Credential ID:</strong> <span className="font-mono">{qrResult.qrPayload?.credentialIdentifier}</span></p>
                <p><strong>Student Name:</strong> {qrResult.qrPayload?.studentName}</p>
                <p><strong>Roll Number:</strong> {qrResult.qrPayload?.rollNumber}</p>
                <p><strong>Registration No.:</strong> {qrResult.qrPayload?.registrationNumber || '—'}</p>
                <p><strong>Degree:</strong> {qrResult.qrPayload?.degree}</p>
                <p><strong>Branch:</strong> {qrResult.qrPayload?.branch}</p>
                <p><strong>CGPA:</strong> {qrResult.qrPayload?.cgpa ?? '—'}</p>
                <p><strong>Academic Year:</strong> {qrResult.qrPayload?.academicYear || '—'}</p>
                <p><strong>Graduation Year:</strong> {qrResult.qrPayload?.graduationYear || '—'}</p>
                <p><strong>Institution:</strong> {qrResult.qrPayload?.institutionName || '—'}</p>
                <p><strong>Status:</strong> {qrResult.qrPayload?.verificationStatus}</p>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
