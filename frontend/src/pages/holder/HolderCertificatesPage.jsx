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
  const [certs, setCerts] = useState([]);
  const [credentialId, setCredentialId] = useState('');
  const [sharingMethod, setSharingMethod] = useState('QR_CODE');
  const [expiresInMinutes, setExpiresInMinutes] = useState(60);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    api
      .get('/holder/credentials')
      .then((res) => {
        const list = (res.data.items || []).filter((c) => ['ISSUED', 'DELIVERED'].includes(c.credential_status));
        setCerts(list);
        if (list.length > 0) setCredentialId(list[0].id);
      })
      .catch((err) => setError(err.message));
  }, []);

  const handleGenerate = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const res = await api.post(`/holder/credentials/${credentialId}/share`, {
        sharingMethod,
        expiresInMinutes: Number(expiresInMinutes),
      });
      setResult(res.data);
      setSuccess('High-entropy sharing token generated.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-[18px] max-w-4xl">
      <PageHeader
        title="Share Provisional Certificate"
        description="Create time-limited QR codes or deep links without embedding personal data inside the URL."
      />

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-[18px]">
        <form onSubmit={handleGenerate} className="card-surface p-6 space-y-4">
          <div>
            <label className="block mb-1.5">Select Active Certificate</label>
            <select
              required
              value={credentialId}
              onChange={(e) => setCredentialId(e.target.value)}
              className="pc-input w-full px-3.5 py-2"
            >
              {certs.length === 0 && <option value="">No shareable certificates available</option>}
              {certs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.credential_identifier} — {c.credential_claims?.degree}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block mb-1.5">Sharing Method</label>
            <select
              value={sharingMethod}
              onChange={(e) => setSharingMethod(e.target.value)}
              className="pc-input w-full px-3.5 py-2"
            >
              <option value="QR_CODE">QR Code & Deep Link</option>
              <option value="DEEP_LINK">Deep Link Only</option>
            </select>
          </div>

          <div>
            <label className="block mb-1.5">Expiration Window (Minutes)</label>
            <input
              type="number"
              min="5"
              max="43200"
              value={expiresInMinutes}
              onChange={(e) => setExpiresInMinutes(e.target.value)}
              className="pc-input w-full px-3.5 py-2"
            />
          </div>

          <button
            type="submit"
            disabled={busy || !credentialId}
            className="pc-btn pc-btn-coral w-full py-2.5 text-sm disabled:opacity-60"
          >
            {busy ? 'Generating...' : 'Generate Secure Share'}
          </button>
        </form>

        <SectionCard className="flex flex-col items-center justify-center text-center">
          {result ? (
            <div className="space-y-4 w-full">
              <img
                src={result.qrDataUrl}
                alt="Generated certificate QR code"
                className="w-48 h-48 mx-auto border border-[#D6E5E0] rounded-[16px] p-2 bg-white"
              />
              <div className="p-3.5 rounded-[12px] bg-[#EEF5F2] border border-[#D6E5E0] text-xs font-mono break-all text-left text-[#0D2B2C]">
                {result.deepLink}
              </div>
              <div className="flex justify-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(result.deepLink);
                    setSuccess('Deep link copied to clipboard.');
                  }}
                  className="pc-btn pc-btn-coral px-4 py-2 text-xs"
                >
                  Copy Deep Link
                </button>
                <a
                  href={result.qrDataUrl}
                  download="certificate-qr.png"
                  className="pc-btn pc-btn-secondary px-4 py-2 text-xs"
                >
                  Download QR
                </a>
              </div>
            </div>
          ) : (
            <p className="text-sm text-[#5F7A78]">
              Select a certificate and generate a QR code or deep link to display it here.
            </p>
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
  const [revokeTarget, setRevokeTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    api
      .get('/holder/shares')
      .then((res) => setItems(res.data.items || []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleRevoke = async () => {
    if (!revokeTarget) return;
    setBusy(true);
    setError('');
    try {
      await api.delete(`/holder/shares/${revokeTarget.id}`);
      const deletedId = revokeTarget.id;
      setItems((prev) => prev.filter((item) => item.id !== deletedId));
      setSuccess('Sharing link deleted.');
      setRevokeTarget(null);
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
        title="Sharing History & Permissions"
        description="Monitor and revoke active QR codes and deep links."
      />

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}

      <div className="card-surface overflow-hidden">
        <DataTable
          loading={loading}
          rows={items}
          columns={[
            {
              key: 'credential_identifier',
              label: 'Certificate ID',
              render: (s) => <span className="font-mono text-xs font-semibold">{s.credential_identifier}</span>,
            },
            { key: 'sharing_method', label: 'Method' },
            {
              key: 'expires_at',
              label: 'Expires (UTC)',
              render: (s) => new Date(s.expires_at).toLocaleString(),
            },
            {
              key: 'is_active',
              label: 'Status',
              render: (s) =>
                !s.is_active ? (
                  <StatusBadge value="REVOKED" />
                ) : new Date(s.expires_at) <= new Date() ? (
                  <StatusBadge value="EXPIRED" />
                ) : (
                  <StatusBadge value="ACTIVE" />
                ),
            },
            {
              key: 'actions',
              label: 'Actions',
              render: (s) => (
                <button
                  type="button"
                  title="Delete share link"
                  aria-label={`Delete share link for ${s.credential_identifier}`}
                  onClick={() => setRevokeTarget(s)}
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
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={handleRevoke}
        loading={busy}
        danger
        title="Delete Sharing Link"
        message="Delete this sharing link? It will be permanently removed and will no longer be displayed."
        confirmLabel="Delete"
      />
    </div>
  );
}
