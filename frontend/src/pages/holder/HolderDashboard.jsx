import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, getApiBaseUrl } from '../../services/api';
import { AlertBanner, StatCard } from '../../components/common/Toast';
import { DashboardHeroBanner } from '../../components/common/DashboardPrimitives';
import { StatusBadge } from '../../components/common/StatusBadge';
import { ConfirmDialog, Modal } from '../../components/common/Modal';
import { CertificatePreview } from '../../components/certificates/CertificatePreview';
import {
  IconAlert,
  IconCertificate,
  IconDocumentCheck,
  IconDownload,
  IconShare,
  IconTrash,
} from '../../components/common/Icons';

export function HolderDashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [selectedCert, setSelectedCert] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [sharingBusy, setSharingBusy] = useState(false);

  const load = () => {
    setLoading(true);
    api
      .get('/dashboard/holder')
      .then((res) => setData(res.data))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const handleDeleteCert = async () => {
    if (!deleteTarget) return;
    setSharingBusy(true);
    setError('');
    try {
      await api.delete(`/holder/credentials/${deleteTarget.id}`);
      const deletedId = deleteTarget.id;
      const identifier = deleteTarget.credential_identifier;
      setData((prev) => prev ? {
        ...prev,
        certificates: (prev.certificates || []).filter((item) => item.id !== deletedId),
      } : prev);
      setSuccess(`Certificate ${identifier} was permanently deleted from database.`);
      setDeleteTarget(null);
      load();
    } catch (err) {
      setError(err.message || 'Unable to delete certificate.');
    } finally {
      setSharingBusy(false);
    }
  };

  const stats = data?.stats || {};
  const certificates = data?.certificates || [];

  return (
    <div className="space-y-[18px]">
      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}

      <DashboardHeroBanner
        badge="Student Verifiable Credential Wallet"
        title="My Academic Credentials"
        description="View issued provisional certificates, download official PDF representations, and request verification from an authorized verifier."
        showIllustration={false}
        actions={
          <Link to="/holder/share" className="pc-btn pc-btn-coral px-5 py-2.5 text-sm inline-flex items-center">
            Share Certificate
          </Link>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-[18px]">
        <StatCard
          index={0}
          title="Total Certificates"
          value={stats.total_certificates}
          icon={<IconCertificate className="w-5 h-5" />}
          accent="teal"
        />
        <StatCard
          index={1}
          title="Active Certificates"
          value={stats.active_certificates}
          icon={<IconDocumentCheck className="w-5 h-5" />}
          accent="green"
        />
        <StatCard
          index={2}
          title="Expired Certificates"
          value={stats.expired_certificates}
          icon={<IconAlert className="w-5 h-5" />}
          accent="coral"
        />
        <StatCard
          index={3}
          title="Verification Requests"
          value={stats.verification_requests ?? 0}
          icon={<IconShare className="w-5 h-5" />}
          accent="mint"
        />
      </div>

      {loading ? (
        <div className="card-surface p-8 text-sm text-[#5F7A78]">Loading your credentials...</div>
      ) : certificates.length === 0 ? (
        <div className="card-surface p-10 text-center">
          <h3 className="font-display text-[17px] font-bold text-[#0D2B2C]">No Provisional Certificates Yet</h3>
          <p className="text-sm text-[#5F7A78] mt-1">
            Issued credentials from your examination cell will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-[18px]">
          {certificates.map((cert, idx) => {
            const claims = cert.credential_claims || {};
            return (
              <div
                key={cert.id}
                style={{ '--stagger-index': idx }}
                className="card-surface card-interactive animate-stagger p-6 flex flex-col justify-between space-y-5"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="font-mono text-xs text-[#0B7A60] font-bold">
                        {cert.credential_identifier}
                      </span>
                      <h3 className="font-display text-[17px] font-bold text-[#0D2B2C] mt-0.5">
                        {cert.template_name || 'Provisional Certificate'}
                      </h3>
                      <p className="text-xs text-[#5F7A78]">{cert.institution_name}</p>
                    </div>
                    <StatusBadge value={cert.credential_status} />
                  </div>

                  {cert.credential_status === 'REVOKED' && (
                    <div className="rounded-[12px] bg-[#FFE6DF] border border-[#FF6B4A]/40 px-3.5 py-2 text-xs font-semibold text-[#C2401F]">
                      This certificate has been revoked by the issuing authority/administrator and is no longer valid for sharing.
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3 bg-[#EEF5F2] border border-[#D6E5E0] rounded-[16px] p-4 text-xs">
                    <div>
                      <span className="text-[#5F7A78] block">Degree & Branch</span>
                      <span className="font-bold text-[#0D2B2C]">
                        {claims.degree} ({claims.branch})
                      </span>
                    </div>
                    <div>
                      <span className="text-[#5F7A78] block">CGPA</span>
                      <span className="font-display font-bold text-[#0D2B2C]">{claims.cgpa}</span>
                    </div>
                    <div>
                      <span className="text-[#5F7A78] block">Issue Date</span>
                      <span className="font-semibold text-[#0D2B2C]">
                        {cert.issued_at ? new Date(cert.issued_at).toLocaleDateString() : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#5F7A78] block">Expiration Date</span>
                      <span className="font-semibold text-[#0D2B2C]">
                        {cert.expires_at ? new Date(cert.expires_at).toLocaleDateString() : 'No Expiration'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#D6E5E0]">
                  <button
                    type="button"
                    onClick={() => setSelectedCert(cert)}
                    className="pc-btn pc-btn-coral px-3.5 py-2 text-xs"
                  >
                    View Certificate
                  </button>
                  <a
                    href={`${getApiBaseUrl()}/credentials/${cert.id}/download`}
                    className="pc-btn pc-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
                  >
                    <IconDownload className="w-3.5 h-3.5" /> Download PDF
                  </a>
                  {cert.credential_status !== 'REVOKED' && cert.ids_offer_short_url && cert.delivery_status !== 'DELIVERED' && (
                    <a
                      href={cert.ids_offer_short_url}
                      target="_blank"
                      rel="noreferrer"
                      className="pc-btn pc-btn-teal px-3.5 py-2 text-xs"
                    >
                      Accept in Wallet
                    </a>
                  )}
                  {cert.credential_status !== 'REVOKED' && (
                    <Link
                      to={`/holder/share?credentialId=${cert.id}`}
                      className="pc-btn px-3.5 py-2 text-xs bg-[#DCF5EE] text-[#0B7A60] border border-[#7FD8C4]/50 hover:bg-[#c8efe4]"
                    >
                      Request Verification
                    </Link>
                  )}
                  <Link
                    to={`/holder/certificates/${cert.id}`}
                    className="px-2.5 py-2 text-xs font-bold text-[#0D3B3D] hover:underline"
                  >
                    Details
                  </Link>
                  <button
                    type="button"
                    title="Delete certificate"
                    aria-label={`Delete ${cert.credential_identifier}`}
                    onClick={() => setDeleteTarget(cert)}
                    className="ml-auto text-[#C2401F] hover:text-[#9E3017] p-1.5 rounded-md"
                  >
                    <IconTrash className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(selectedCert)}
        onClose={() => setSelectedCert(null)}
        title={`Certificate ${selectedCert?.credential_identifier || ''}`}
        maxWidth="max-w-3xl"
      >
        {selectedCert && (
          <CertificatePreview
            config={selectedCert.template_snapshot || {}}
            student={{
              ...(selectedCert.credential_claims || {}),
              issueDate: selectedCert.issued_at ? new Date(selectedCert.issued_at).toISOString().slice(0, 10) : '',
            }}
            credentialIdentifier={selectedCert.credential_identifier}
          />
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteCert}
        loading={sharingBusy}
        danger
        title="Delete Certificate"
        message={`Permanently delete ${deleteTarget?.credential_identifier || 'this certificate'} from the database? This cannot be undone.`}
        confirmLabel="Delete Permanently"
      />
    </div>
  );
}
