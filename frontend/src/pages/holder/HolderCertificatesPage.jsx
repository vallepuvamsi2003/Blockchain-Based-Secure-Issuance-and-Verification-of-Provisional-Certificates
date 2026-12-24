import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, getApiBaseUrl } from '../../services/api';
import { DataTable } from '../../components/common/DataTable';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AlertBanner } from '../../components/common/Toast';
import { ConfirmDialog, Modal } from '../../components/common/Modal';
import { CertificatePreview } from '../../components/certificates/CertificatePreview';
import { PageHeader, SectionCard } from '../../components/common/DashboardPrimitives';
import { IconDownload, IconTrash } from '../../components/common/Icons';

export function HolderCertificatesPage() {
  const [searchParams] = useSearchParams();
  const [data, setData] = useState({ items: [], total: 0, page: 1, limit: 20 });
  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);

  const loadCertificates = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    api
      .get(`/holder/credentials?${params}`)
      .then((res) => setData(res.data))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [search]);

  useEffect(() => {
    loadCertificates();
  }, [loadCertificates]);

  const handleDeleteCertificate = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    setError('');
    try {
      await api.delete(`/holder/credentials/${deleteTarget.id}`);
      const deletedId = deleteTarget.id;
      const identifier = deleteTarget.credential_identifier;
      setData((prev) => ({
        ...prev,
        items: prev.items.filter((item) => item.id !== deletedId),
        total: Math.max(0, prev.total - 1),
      }));
      setSuccess(`Certificate ${identifier} was permanently deleted from database.`);
      setDeleteTarget(null);
      loadCertificates();
    } catch (err) {
      setError(err.message || 'Unable to delete certificate.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-[18px]">
      <PageHeader
        title="My Provisional Certificates"
        description="All academic credentials issued to your account."
      />

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}

      <div className="card-surface overflow-hidden">
        <div className="p-5 border-b border-[#D6E5E0]">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by certificate ID or degree..."
            className="pc-input px-3.5 py-2 w-full sm:w-72"
          />
        </div>
        <DataTable
          loading={loading}
          rows={data.items}
          columns={[
            {
              key: 'credential_identifier',
              label: 'Certificate ID',
              render: (c) => <span className="font-mono text-xs font-semibold">{c.credential_identifier}</span>,
            },
            { key: 'institution_name', label: 'Institution' },
            { key: 'degree', label: 'Degree', render: (c) => c.credential_claims?.degree },
            {
              key: 'issued_at',
              label: 'Issued',
              render: (c) => (c.issued_at ? new Date(c.issued_at).toLocaleDateString() : '—'),
            },
            {
              key: 'credential_status',
              label: 'Status',
              render: (c) => (
                <div className="space-y-1">
                  <StatusBadge value={c.credential_status} />
                  {c.credential_status === 'REVOKED' && (
                    <p className="text-[11px] font-semibold text-[#C2401F]">Revoked by authority</p>
                  )}
                </div>
              ),
            },
            {
              key: 'actions',
              label: 'Actions',
              render: (c) => (
                <div className="flex items-center gap-3 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setSelected(c)}
                    className="text-[#0D3B3D] hover:text-[#0B7A60] hover:underline"
                  >
                    Quick View
                  </button>
                  <Link
                    to={`/holder/certificates/${c.id}`}
                    className="text-[#5F7A78] hover:text-[#0D2B2C]"
                  >
                    Details
                  </Link>
                  <a
                    href={`${getApiBaseUrl()}/credentials/${c.id}/download`}
                    className="inline-flex items-center gap-1 text-[#0D2B2C] hover:text-[#0B7A60]"
                  >
                    <IconDownload className="w-3.5 h-3.5" /> PDF
                  </a>
                  <button
                    type="button"
                    title="Delete certificate"
                    aria-label={`Delete ${c.credential_identifier}`}
                    onClick={() => setDeleteTarget(c)}
                    className="text-[#C2401F] hover:text-[#9E3017] p-1 rounded-md"
                  >
                    <IconTrash className="w-4 h-4" />
                  </button>
                </div>
              ),
            },
          ]}
        />
      </div>

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={`Certificate ${selected?.credential_identifier || ''}`}
        maxWidth="max-w-3xl"
      >
        {selected && (
          <CertificatePreview
            config={selected.template_snapshot || {}}
            student={{
              ...(selected.credential_claims || {}),
              issueDate: selected.issued_at ? new Date(selected.issued_at).toISOString().slice(0, 10) : '',
            }}
            credentialIdentifier={selected.credential_identifier}
          />
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteCertificate}
        loading={busy}
        danger
        title="Delete Certificate"
        message={`Permanently delete ${deleteTarget?.credential_identifier || 'this certificate'} from the database? This cannot be undone.`}
        confirmLabel="Delete Permanently"
      />
    </div>
  );
}

export function HolderSharePage() {
  const [searchParams] = useSearchParams();
  const [certs, setCerts] = useState([]);
  const [verifiers, setVerifiers] = useState([]);
  const [recentRequests, setRecentRequests] = useState([]);
  const [selectedCertId, setSelectedCertId] = useState('');
  const [form, setForm] = useState({
    verifierId: '',
    credentialIdentifier: '',
    studentName: '',
    rollNumber: '',
    registrationNumber: '',
    degree: '',
    branch: '',
    academicYear: '',
    graduationYear: '',
    cgpa: '',
    institutionName: '',
    issueDate: '',
    notes: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const applyCertToForm = useCallback((cert) => {
    if (!cert) return;
    const claims = cert.credential_claims || {};
    setForm((prev) => ({
      ...prev,
      credentialIdentifier: cert.credential_identifier || prev.credentialIdentifier,
      studentName: claims.studentName || cert.holder_name || prev.studentName,
      rollNumber: claims.rollNumber || prev.rollNumber,
      registrationNumber: claims.registrationNumber || prev.registrationNumber,
      degree: claims.degree || prev.degree,
      branch: claims.branch || prev.branch,
      academicYear: claims.academicYear || prev.academicYear,
      graduationYear: claims.graduationYear ? String(claims.graduationYear) : prev.graduationYear,
      cgpa: claims.cgpa !== undefined && claims.cgpa !== null ? String(claims.cgpa) : prev.cgpa,
      institutionName: claims.institutionName || cert.institution_name || prev.institutionName,
      issueDate: cert.issued_at ? new Date(cert.issued_at).toISOString().slice(0, 10) : prev.issueDate,
    }));
  }, []);

  const loadRequests = useCallback(() => {
    api
      .get('/holder/verification-requests')
      .then((res) => setRecentRequests(res.data.items || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const queryCredId = searchParams.get('credentialId') || '';
    Promise.all([
      api.get('/holder/credentials'),
      api.get('/holder/verifiers'),
      api.get('/holder/verification-requests'),
    ])
      .then(([certRes, verifierRes, reqRes]) => {
        const list = (certRes.data.items || []).filter((c) => ['ISSUED', 'DELIVERED'].includes(c.credential_status));
        setCerts(list);
        const vList = verifierRes.data.items || [];
        setVerifiers(vList);
        setRecentRequests(reqRes.data.items || []);

        if (vList.length > 0) {
          setForm((prev) => ({ ...prev, verifierId: prev.verifierId || vList[0].id }));
        }
        const preselect = queryCredId ? list.find((c) => c.id === queryCredId) : null;
        if (preselect) {
          setSelectedCertId(preselect.id);
          applyCertToForm(preselect);
        }
      })
      .catch((err) => setError(err.message));
  }, [searchParams, applyCertToForm]);

  const handleCertSelect = (certId) => {
    setSelectedCertId(certId);
    const cert = certs.find((c) => c.id === certId);
    if (cert) applyCertToForm(cert);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await api.post('/holder/verification-requests', {
        verifierId: form.verifierId,
        credentialId: selectedCertId || null,
        credentialIdentifier: form.credentialIdentifier.trim(),
        studentName: form.studentName.trim(),
        rollNumber: form.rollNumber.trim(),
        registrationNumber: form.registrationNumber.trim(),
        degree: form.degree.trim(),
        branch: form.branch.trim(),
        academicYear: form.academicYear.trim(),
        graduationYear: form.graduationYear ? Number(form.graduationYear) : null,
        cgpa: form.cgpa ? Number(form.cgpa) : null,
        institutionName: form.institutionName.trim(),
        issueDate: form.issueDate || null,
        notes: form.notes.trim(),
      });
      setSuccess('Verification request sent to the verifier. Once approved, the verifier can verify it using your Credential ID and generate the QR code.');
      setForm((prev) => ({ ...prev, notes: '' }));
      loadRequests();
    } catch (err) {
      const detailText = Array.isArray(err.details) && err.details.length > 0
        ? err.details.map((d) => (d.path ? `${d.path}: ${d.message}` : d.message)).join('; ')
        : '';
      setError(detailText ? `${err.message}: ${detailText}` : err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-[18px] max-w-6xl">
      <PageHeader
        title="Request Certificate Verification"
        description="Fill in your provisional certificate details and send a verification request to a verifier. After approval, the verifier validates your Credential ID and generates the QR code."
      />

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-[18px] items-start">
        <form onSubmit={handleSubmit} className="xl:col-span-2 card-surface p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block mb-1.5">Select Verifier</label>
              <select
                required
                value={form.verifierId}
                onChange={(e) => setForm({ ...form, verifierId: e.target.value })}
                className="pc-input w-full px-3.5 py-2"
              >
                {verifiers.length === 0 && <option value="">No active verifiers available</option>}
                {verifiers.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.full_name} ({v.email})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block mb-1.5">Auto-Fill from My Certificate (Optional)</label>
              <select
                value={selectedCertId}
                onChange={(e) => handleCertSelect(e.target.value)}
                className="pc-input w-full px-3.5 py-2"
              >
                <option value="">Enter details manually</option>
                {certs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.credential_identifier} — {c.credential_claims?.degree}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block mb-1.5">Credential / Certificate ID (Optional)</label>
              <input
                value={form.credentialIdentifier}
                onChange={(e) => setForm({ ...form, credentialIdentifier: e.target.value })}
                placeholder="e.g. CERT-2026-4E9263E0"
                className="pc-input w-full px-3.5 py-2 font-mono"
              />
            </div>

            <div>
              <label className="block mb-1.5">Student Name</label>
              <input
                required
                value={form.studentName}
                onChange={(e) => setForm({ ...form, studentName: e.target.value })}
                placeholder="Full student name"
                className="pc-input w-full px-3.5 py-2"
              />
            </div>

            <div>
              <label className="block mb-1.5">Roll Number</label>
              <input
                required
                value={form.rollNumber}
                onChange={(e) => setForm({ ...form, rollNumber: e.target.value })}
                placeholder="e.g. 22X51A0501"
                className="pc-input w-full px-3.5 py-2"
              />
            </div>

            <div>
              <label className="block mb-1.5">Registration Number</label>
              <input
                value={form.registrationNumber}
                onChange={(e) => setForm({ ...form, registrationNumber: e.target.value })}
                placeholder="e.g. REG-2022-88410"
                className="pc-input w-full px-3.5 py-2"
              />
            </div>

            <div>
              <label className="block mb-1.5">Degree</label>
              <input
                required
                value={form.degree}
                onChange={(e) => setForm({ ...form, degree: e.target.value })}
                placeholder="e.g. B.Tech"
                className="pc-input w-full px-3.5 py-2"
              />
            </div>

            <div>
              <label className="block mb-1.5">Branch / Specialization</label>
              <input
                required
                value={form.branch}
                onChange={(e) => setForm({ ...form, branch: e.target.value })}
                placeholder="e.g. CSE-AIML"
                className="pc-input w-full px-3.5 py-2"
              />
            </div>

            <div>
              <label className="block mb-1.5">Academic Year</label>
              <input
                value={form.academicYear}
                onChange={(e) => setForm({ ...form, academicYear: e.target.value })}
                placeholder="e.g. 2022-2026"
                className="pc-input w-full px-3.5 py-2"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block mb-1.5">Graduation Year</label>
                <input
                  type="number"
                  min="1950"
                  max="2100"
                  value={form.graduationYear}
                  onChange={(e) => setForm({ ...form, graduationYear: e.target.value })}
                  placeholder="2026"
                  className="pc-input w-full px-3.5 py-2"
                />
              </div>
              <div>
                <label className="block mb-1.5">CGPA</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="10"
                  value={form.cgpa}
                  onChange={(e) => setForm({ ...form, cgpa: e.target.value })}
                  placeholder="9.00"
                  className="pc-input w-full px-3.5 py-2"
                />
              </div>
            </div>

            <div>
              <label className="block mb-1.5">Institution Name</label>
              <input
                value={form.institutionName}
                onChange={(e) => setForm({ ...form, institutionName: e.target.value })}
                placeholder="College / University name"
                className="pc-input w-full px-3.5 py-2"
              />
            </div>

            <div>
              <label className="block mb-1.5">Issue Date</label>
              <input
                type="date"
                value={form.issueDate}
                onChange={(e) => setForm({ ...form, issueDate: e.target.value })}
                className="pc-input w-full px-3.5 py-2"
              />
            </div>
          </div>

          <div>
            <label className="block mb-1.5">Notes / Message to Verifier (Optional)</label>
            <textarea
              rows={3}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Include any additional context for the verifier..."
              className="pc-input w-full px-3.5 py-2"
            />
          </div>

          <button
            type="submit"
            disabled={busy || !form.verifierId}
            className="pc-btn pc-btn-coral w-full py-2.5 text-sm disabled:opacity-60"
          >
            {busy ? 'Sending Request...' : 'Send Verification Request'}
          </button>
        </form>

        <SectionCard title="Recent Verification Requests" subtitle="Track verifier approval status">
          {recentRequests.length === 0 ? (
            <p className="text-sm text-[#5F7A78]">
              You have not sent any verification requests yet. Fill the form to submit one.
            </p>
          ) : (
            <div className="space-y-3">
              {recentRequests.slice(0, 5).map((req) => (
                <div
                  key={req.id}
                  className="p-3.5 rounded-[14px] bg-[#EEF5F2] border border-[#D6E5E0] space-y-1.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-bold text-[#0D2B2C] truncate">{req.verifier_name}</span>
                    <StatusBadge value={req.status} />
                  </div>
                  <p className="text-[#5F7A78]">
                    {req.degree} ({req.branch}) • Roll {req.roll_number}
                  </p>
                  {req.verified_credential_identifier && (
                    <p className="font-mono text-[#0B7A60] font-semibold">
                      Verified: {req.verified_credential_identifier}
                    </p>
                  )}
                  <p className="text-[11px] text-[#5F7A78]">
                    {new Date(req.created_at).toLocaleString()}
                  </p>
                </div>
              ))}
              <Link
                to="/holder/shares"
                className="block text-center text-xs font-bold text-[#0B7A60] hover:underline pt-1"
              >
                View All Requests
              </Link>
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}

export function HolderSharesPage() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    api
      .get('/holder/verification-requests')
      .then((res) => setItems(res.data.items || []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    setError('');
    try {
      await api.delete(`/holder/verification-requests/${deleteTarget.id}`);
      const deletedId = deleteTarget.id;
      setItems((prev) => prev.filter((item) => item.id !== deletedId));
      setSuccess('Verification request deleted.');
      setDeleteTarget(null);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-[18px]">
      <PageHeader
        title="Verification Request History"
        description="Track all certificate verification requests sent to verifiers and their approval status."
        actions={
          <Link to="/holder/share" className="pc-btn pc-btn-coral px-4 py-2 text-sm inline-flex items-center">
            New Verification Request
          </Link>
        }
      />

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}

      <div className="card-surface overflow-hidden">
        <DataTable
          loading={loading}
          rows={items}
          emptyTitle="No verification requests yet"
          emptyDescription="Submit certificate details from Share Certificate to send a request to a verifier."
          columns={[
            {
              key: 'verifier_name',
              label: 'Verifier',
              render: (r) => (
                <div>
                  <p className="font-semibold text-[#0D2B2C]">{r.verifier_name}</p>
                  <p className="text-xs text-[#5F7A78]">{r.verifier_email}</p>
                </div>
              ),
            },
            {
              key: 'credential_identifier',
              label: 'Certificate ID',
              render: (r) => (
                <span className="font-mono text-xs font-semibold">
                  {r.verified_credential_identifier || r.credential_identifier || '—'}
                </span>
              ),
            },
            {
              key: 'degree',
              label: 'Degree & Branch',
              render: (r) => `${r.degree} (${r.branch})`,
            },
            {
              key: 'status',
              label: 'Approval Status',
              render: (r) => (
                <div className="space-y-1">
                  <StatusBadge value={r.status} />
                  {r.verification_status && (
                    <p className="text-[11px] font-semibold text-[#0B7A60]">
                      Check: {r.verification_status.replace(/_/g, ' ')}
                    </p>
                  )}
                </div>
              ),
            },
            {
              key: 'created_at',
              label: 'Requested At',
              render: (r) => new Date(r.created_at).toLocaleString(),
            },
            {
              key: 'actions',
              label: 'Actions',
              render: (r) => (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSelected(r)}
                    className="text-xs font-bold text-[#0D3B3D] hover:text-[#0B7A60] hover:underline"
                  >
                    Details
                  </button>
                  <button
                    type="button"
                    title="Delete request"
                    aria-label={`Delete verification request for ${r.roll_number}`}
                    onClick={() => setDeleteTarget(r)}
                    className="text-[#C2401F] hover:text-[#9E3017] p-1 rounded-md"
                  >
                    <IconTrash className="w-4 h-4" />
                  </button>
                </div>
              ),
            },
          ]}
        />
      </div>

      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title="Verification Request Details">
        {selected && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#5F7A78]">Status</span>
              <StatusBadge value={selected.status} />
            </div>
            <div className="grid grid-cols-2 gap-3 bg-[#EEF5F2] border border-[#D6E5E0] rounded-[16px] p-4">
              <div><span className="text-[#5F7A78] block">Student Name</span><span className="font-bold text-[#0D2B2C]">{selected.student_name}</span></div>
              <div><span className="text-[#5F7A78] block">Roll Number</span><span className="font-bold text-[#0D2B2C]">{selected.roll_number}</span></div>
              <div><span className="text-[#5F7A78] block">Registration No.</span><span className="font-semibold text-[#0D2B2C]">{selected.registration_number || '—'}</span></div>
              <div><span className="text-[#5F7A78] block">Certificate ID</span><span className="font-mono font-semibold text-[#0D2B2C]">{selected.credential_identifier || '—'}</span></div>
              <div><span className="text-[#5F7A78] block">Degree & Branch</span><span className="font-semibold text-[#0D2B2C]">{selected.degree} ({selected.branch})</span></div>
              <div><span className="text-[#5F7A78] block">CGPA</span><span className="font-semibold text-[#0D2B2C]">{selected.cgpa ?? '—'}</span></div>
              <div><span className="text-[#5F7A78] block">Academic Year</span><span className="font-semibold text-[#0D2B2C]">{selected.academic_year || '—'}</span></div>
              <div><span className="text-[#5F7A78] block">Graduation Year</span><span className="font-semibold text-[#0D2B2C]">{selected.graduation_year || '—'}</span></div>
              <div className="col-span-2"><span className="text-[#5F7A78] block">Institution</span><span className="font-semibold text-[#0D2B2C]">{selected.institution_name || '—'}</span></div>
              {selected.notes && (
                <div className="col-span-2"><span className="text-[#5F7A78] block">Your Notes</span><span className="text-[#0D2B2C]">{selected.notes}</span></div>
              )}
              {selected.reviewer_notes && (
                <div className="col-span-2"><span className="text-[#5F7A78] block">Verifier Notes</span><span className="text-[#0D2B2C]">{selected.reviewer_notes}</span></div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={busy}
        danger
        title="Delete Verification Request"
        message="Permanently delete this verification request?"
        confirmLabel="Delete"
      />
    </div>
  );
}
