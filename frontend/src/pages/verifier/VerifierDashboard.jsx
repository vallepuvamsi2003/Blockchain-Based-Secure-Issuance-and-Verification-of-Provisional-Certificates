import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../services/api';
import { AlertBanner, StatCard } from '../../components/common/Toast';
import { DashboardHeroBanner } from '../../components/common/DashboardPrimitives';
import { DataTable } from '../../components/common/DataTable';
import { StatusBadge } from '../../components/common/StatusBadge';
import { ConfirmDialog } from '../../components/common/Modal';
import { IconAlert, IconDocumentCheck, IconQr, IconShare, IconShield, IconTrash } from '../../components/common/Icons';

export function VerifierDashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    api
      .get('/dashboard/verifier')
      .then((res) => setData(res.data))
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
      await api.delete(`/verification/history/${deleteTarget.id}`);
      const deletedId = deleteTarget.id;
      setData((prev) => prev ? {
        ...prev,
        recentVerifications: (prev.recentVerifications || []).filter((item) => item.id !== deletedId),
      } : prev);
      setSuccess('Verification history entry permanently deleted from database.');
      setDeleteTarget(null);
      load();
    } catch (err) {
      setError(err.message || 'Unable to delete verification entry.');
    } finally {
      setBusy(false);
    }
  };

  const stats = data?.stats || {};

  return (
    <div className="space-y-[18px]">
      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}

      <DashboardHeroBanner
        badge="Cryptographic Verification Portal • BCovrin"
        title="Verify Academic Credentials"
        description="Validate issuer DIDs, Ed25519/Indy signatures, SHA-256 digests, expiration windows, and revocation registries in real time."
        showIllustration={false}
        actions={
          <Link to="/verifier/verify" className="pc-btn pc-btn-coral px-5 py-2.5 text-sm inline-flex items-center">
            Verify Certificate
          </Link>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-[18px]">
        <StatCard
          index={0}
          title="Total Verifications"
          value={stats.total_verifications}
          icon={<IconDocumentCheck className="w-5 h-5" />}
          accent="teal"
        />
        <StatCard
          index={1}
          title="Valid Certificates"
          value={stats.valid_certificates}
          icon={<IconShield className="w-5 h-5" />}
          accent="green"
        />
        <StatCard
          index={2}
          title="Invalid Certificates"
          value={stats.invalid_certificates}
          icon={<IconAlert className="w-5 h-5" />}
          accent="coral"
        />
        <StatCard
          index={3}
          title="Unavailable Verifications"
          value={stats.unavailable_verifications}
          icon={<IconAlert className="w-5 h-5" />}
          accent="red"
        />
      </div>

      {/* Two Prominent Action Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-[18px]">
        <div className="card-surface card-interactive p-6 flex flex-col justify-between space-y-5">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-[16px] bg-[#DCF5EE] text-[#0B7A60] flex items-center justify-center shrink-0">
              <IconQr className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-display text-[17px] font-bold text-[#0D2B2C]">Scan Certificate QR Code</h3>
              <p className="text-sm text-[#5F7A78] mt-1">
                Use your device camera, upload a QR image, or paste a scanned QR payload to verify a provisional
                certificate cryptographically.
              </p>
            </div>
          </div>
          <Link to="/verifier/verify" className="pc-btn pc-btn-coral w-full text-center py-2.5 text-sm">
            Open Certificate Verifier
          </Link>
        </div>

        <div className="card-surface card-interactive p-6 flex flex-col justify-between space-y-5">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-[16px] bg-[#DCF5EE] text-[#0D3B3D] flex items-center justify-center shrink-0">
              <IconShare className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-display text-[17px] font-bold text-[#0D2B2C]">Student Verification Requests</h3>
                {stats.pending_requests > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-[#FF6B4A] text-[#0D2B2C] text-[11px] font-bold">
                    {stats.pending_requests} Pending
                  </span>
                )}
              </div>
              <p className="text-sm text-[#5F7A78] mt-1">
                Review and approve certificate details submitted by students, then verify by Credential ID to generate a
                QR code.
              </p>
            </div>
          </div>
          <Link to="/verifier/requests" className="pc-btn pc-btn-teal w-full text-center py-2.5 text-sm">
            Review Verification Requests
          </Link>
        </div>
      </div>

      {/* Recent Verification History */}
      <div className="card-surface overflow-hidden">
        <div className="px-6 py-5 border-b border-[#D6E5E0] flex items-center justify-between">
          <h3 className="font-display text-[17px] font-bold text-[#0D2B2C]">Recent Verification History</h3>
          <Link to="/verifier/history" className="text-sm font-bold text-[#0B7A60] hover:underline">
            View Full History
          </Link>
        </div>
        <DataTable
          loading={loading}
          rows={data?.recentVerifications || []}
          emptyTitle="No verifications yet"
          emptyDescription="Scan a QR code, enter a credential ID, or approve a student verification request."
          columns={[
            {
              key: 'credential_identifier',
              label: 'Certificate ID',
              render: (r) => <span className="font-mono text-xs">{r.credential_identifier || 'UNRESOLVED'}</span>,
            },
            { key: 'student_name', label: 'Student', render: (r) => r.student_name || '—' },
            { key: 'verification_method', label: 'Method' },
            {
              key: 'verification_status',
              label: 'Result',
              render: (r) => <StatusBadge value={r.verification_status} />,
            },
            {
              key: 'verified_at',
              label: 'Verified At',
              render: (r) => new Date(r.verified_at).toLocaleString(),
            },
            {
              key: 'actions',
              label: 'Actions',
              render: (r) => (
                <button
                  type="button"
                  title="Delete entry"
                  aria-label={`Delete verification ${r.credential_identifier || r.id}`}
                  onClick={() => setDeleteTarget(r)}
                  className="text-[#C2401F] hover:text-[#9E3017] p-1 rounded-md"
                >
                  <IconTrash className="w-4 h-4" />
                </button>
              ),
            },
          ]}
        />
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={busy}
        danger
        title="Delete Verification Entry"
        message={`Permanently delete this verification record for ${deleteTarget?.credential_identifier || 'UNRESOLVED'} from the database? This cannot be undone.`}
        confirmLabel="Delete Permanently"
      />
    </div>
  );
}
