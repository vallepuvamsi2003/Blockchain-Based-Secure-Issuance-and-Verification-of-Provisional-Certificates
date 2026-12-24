import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, getApiBaseUrl } from '../../services/api';
import { DataTable } from '../../components/common/DataTable';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AlertBanner } from '../../components/common/Toast';
import { ConfirmDialog, Modal } from '../../components/common/Modal';
import { CertificatePreview } from '../../components/certificates/CertificatePreview';
import { PageHeader } from '../../components/common/DashboardPrimitives';
import { IconDownload, IconTrash } from '../../components/common/Icons';

export function AdminCertificatesPage() {
  const [searchParams] = useSearchParams();
  const [data, setData] = useState({ items: [], total: 0, page: 1, limit: 10 });
  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [selected, setSelected] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [revokeTarget, setRevokeTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadCredentials = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(page), limit: '10' });
      if (search.trim()) params.set('search', search.trim());
      if (status) params.set('status', status);
      const res = await api.get(`/credentials?${params}`);
      setData(res.data);
    } catch (err) {
      setError(err.message || 'Unable to load certificates.');
    } finally {
      setLoading(false);
    }
  }, [page, search, status]);

  useEffect(() => {
    loadCredentials();
  }, [loadCredentials]);

  const handleRevoke = async () => {
    if (!revokeTarget) return;
    setBusy(true);
    setError('');
    try {
      await api.post(`/credentials/${revokeTarget.id}/revoke`, { reason: 'Administrative revocation' });
      setSuccess(`Credential ${revokeTarget.credential_identifier} was revoked.`);
      setRevokeTarget(null);
      await loadCredentials();
    } catch (err) {
      setError(err.message || 'Unable to revoke certificate.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    setError('');
    try {
      await api.delete(`/credentials/${deleteTarget.id}`);
      const deletedId = deleteTarget.id;
      const identifier = deleteTarget.credential_identifier;
      setData((prev) => ({
        ...prev,
        items: prev.items.filter((item) => item.id !== deletedId),
        total: Math.max(0, prev.total - 1),
      }));
      setSuccess(`Certificate ${identifier} was permanently deleted from database.`);
      setDeleteTarget(null);
      await loadCredentials();
    } catch (err) {
      setError(err.message || 'Unable to delete certificate.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-[18px]">
      <PageHeader
        title="Certificate Monitoring"
        description="Monitor all issued provisional credentials across the institution."
      />

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}

      <div className="card-surface overflow-hidden">
        <div className="p-5 border-b border-[#D6E5E0] flex flex-wrap gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search certificate ID, student, degree..."
            className="pc-input px-3.5 py-2 w-full sm:w-72"
          />
          <select
            value={status}
            onChange={(e) => {
              setPage(1);
              setStatus(e.target.value);
            }}
            className="pc-input px-3.5 py-2"
          >
            <option value="">All Credential Statuses</option>
            <option value="ISSUED">ISSUED</option>
            <option value="DELIVERED">DELIVERED</option>
            <option value="EXPIRED">EXPIRED</option>
            <option value="REVOKED">REVOKED</option>
            <option value="FAILED">FAILED</option>
          </select>
        </div>

        <DataTable
          loading={loading}
          rows={data.items}
          pagination={{ page: data.page, limit: data.limit, total: data.total }}
          onPageChange={setPage}
          columns={[
            {
              key: 'credential_identifier',
              label: 'Certificate ID',
              render: (c) => <span className="font-mono text-xs font-semibold">{c.credential_identifier}</span>,
            },
            {
              key: 'holder_name',
              label: 'Student',
              render: (c) => (
                <div>
                  <p className="font-semibold">{c.credential_claims?.studentName || c.holder_name}</p>
                  <p className="text-xs text-[#5F7A78]">{c.credential_claims?.rollNumber}</p>
                </div>
              ),
            },
            {
              key: 'degree',
              label: 'Degree',
              render: (c) => c.credential_claims?.degree || '—',
            },
            { key: 'issuer_name', label: 'Issuer' },
            {
              key: 'credential_status',
              label: 'Status',
              render: (c) => <StatusBadge value={c.credential_status} />,
            },
            {
              key: 'delivery_status',
              label: 'Delivery',
              render: (c) => <StatusBadge value={c.delivery_status} />,
            },
            {
              key: 'actions',
              label: 'Actions',
              render: (c) => (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSelected(c)}
                    className="text-xs font-bold text-[#0D3B3D] hover:text-[#0B7A60] hover:underline"
                  >
                    Quick View
                  </button>
                  <Link
                    to={`/admin/certificates/${c.id}`}
                    className="text-xs font-semibold text-[#5F7A78] hover:text-[#0D2B2C]"
                  >
                    Details
                  </Link>
                  <a
                    href={`${getApiBaseUrl()}/credentials/${c.id}/download`}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D2B2C] hover:text-[#0B7A60]"
                  >
                    <IconDownload className="w-3.5 h-3.5" /> PDF
                  </a>
                  {c.credential_status !== 'REVOKED' && (
                    <button
                      type="button"
                      onClick={() => setRevokeTarget(c)}
                      className="text-xs font-semibold text-[#9A6B00] hover:underline"
                    >
                      Revoke
                    </button>
                  )}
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
          <div className="space-y-4">
            <CertificatePreview
              config={selected.template_snapshot || {}}
              student={{
                ...(selected.credential_claims || {}),
                issueDate: selected.issued_at ? new Date(selected.issued_at).toISOString().slice(0, 10) : '',
              }}
              credentialIdentifier={selected.credential_identifier}
            />
            <div className="bg-[#EEF5F2] border border-[#D6E5E0] rounded-[14px] p-4 text-xs space-y-1 font-mono text-[#0D2B2C]">
              <p>Issuer DID: {selected.issuer_did}</p>
              <p>Schema Ref: {selected.schema_reference}</p>
              <p>SHA-256 Digest: {selected.credential_hash}</p>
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
        title="Delete Certificate"
        message={`Permanently delete ${deleteTarget?.credential_identifier || 'this certificate'} from the database? This cannot be undone.`}
        confirmLabel="Delete Permanently"
      />

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={handleRevoke}
        loading={busy}
        danger
        title="Confirm Certificate Revocation"
        message={`Revoke ${revokeTarget?.credential_identifier || 'this certificate'}?`}
        confirmLabel="Revoke Certificate"
      />
    </div>
  );
}
