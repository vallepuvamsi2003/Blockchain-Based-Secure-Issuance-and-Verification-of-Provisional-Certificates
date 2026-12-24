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
import QRCode from 'qrcode';

export function IssuerCredentialsPage({ mode = 'all' }) {
  const [searchParams] = useSearchParams();
  const [data, setData] = useState({ items: [], total: 0, page: 1, limit: 10 });
  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [selected, setSelected] = useState(null);
  const [offerTarget, setOfferTarget] = useState(null);
  const [offerQr, setOfferQr] = useState('');
  const [revokeTarget, setRevokeTarget] = useState(null);
  const [revokeReason, setRevokeReason] = useState('Administrative correction');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '10' });
      if (search.trim()) params.set('search', search.trim());
      if (status) params.set('status', status);
      if (mode === 'delivery') params.set('deliveryStatus', 'PENDING');
      const res = await api.get(`/credentials?${params}`);
      setData(res.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [page, search, status, mode]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    let active = true;
    let timer;
    if (!offerTarget?.id || offerTarget.delivery_status !== 'PENDING') return undefined;

    const pollOffer = async () => {
      try {
        const res = await api.get(`/credentials/${offerTarget.id}/offer-status`);
        if (!active) return;
        setOfferTarget(res.data.credential);
        setData((current) => ({
          ...current,
          items: current.items.map((item) =>
            item.id === res.data.credential.id ? res.data.credential : item
          ),
        }));
        if (res.data.credential.delivery_status === 'PENDING') {
          timer = setTimeout(pollOffer, 3000);
        }
      } catch (err) {
        if (active) setError(err.message || 'Unable to retrieve wallet offer status.');
      }
    };

    timer = setTimeout(pollOffer, 1800);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [offerTarget?.id, offerTarget?.delivery_status]);

  const openWalletOffer = async (credential) => {
    setOfferTarget(credential);
    setOfferQr('');
    if (credential.ids_offer_short_url) {
      try {
        setOfferQr(await QRCode.toDataURL(credential.ids_offer_short_url, { width: 240, margin: 1 }));
      } catch (err) {
        setError(`Could not generate the wallet offer QR: ${err.message}`);
      }
    }
  };

  const handleRetryDelivery = async (cred) => {
    setBusy(true);
    setError('');
    try {
      await api.post(`/credentials/${cred.id}/retry-delivery`, {});
      setSuccess(`Delivery retried for ${cred.credential_identifier}.`);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeTarget) return;
    setBusy(true);
    setError('');
    try {
      await api.post(`/credentials/${revokeTarget.id}/revoke`, { reason: revokeReason });
      setSuccess(`Credential ${revokeTarget.credential_identifier} has been revoked.`);
      setRevokeTarget(null);
      load();
    } catch (err) {
      setError(err.message);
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
      await load();
    } catch (err) {
      setError(err.message || 'Unable to delete certificate.');
    } finally {
      setBusy(false);
    }
  };

  const titles = {
    all: { title: 'Issued Certificates', desc: 'View, inspect, and manage provisional credentials you issued.' },
    delivery: {
      title: 'Credential Delivery Management',
      desc: 'Monitor pending deliveries and retry failed student deliveries.',
    },
    revocation: {
      title: 'Revocation Management',
      desc: 'Revoke compromised or erroneously issued credentials via IDS infrastructure.',
    },
  };

  return (
    <div className="space-y-[18px]">
      <PageHeader title={titles[mode]?.title} description={titles[mode]?.desc} />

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
            placeholder="Search certificate ID, student, roll no..."
            className="pc-input px-3.5 py-2 w-full sm:w-72"
          />
          {mode === 'all' && (
            <select
              value={status}
              onChange={(e) => {
                setPage(1);
                setStatus(e.target.value);
              }}
              className="pc-input px-3.5 py-2"
            >
              <option value="">All Statuses</option>
              <option value="ISSUED">ISSUED</option>
              <option value="DELIVERED">DELIVERED</option>
              <option value="REVOKED">REVOKED</option>
              <option value="EXPIRED">EXPIRED</option>
            </select>
          )}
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
            { key: 'template_name', label: 'Template' },
            { key: 'credential_status', label: 'Status', render: (c) => <StatusBadge value={c.credential_status} /> },
            { key: 'delivery_status', label: 'Delivery', render: (c) => <StatusBadge value={c.delivery_status} /> },
            {
              key: 'actions',
              label: 'Actions',
              render: (c) => (
                <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setSelected(c)}
                    className="text-[#0D3B3D] hover:text-[#0B7A60] hover:underline"
                  >
                    Quick View
                  </button>
                  <Link
                    to={`/issuer/credentials/${c.id}`}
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
                  {c.delivery_status !== 'DELIVERED' && c.credential_status !== 'REVOKED' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => (c.ids_offer_short_url ? openWalletOffer(c) : handleRetryDelivery(c))}
                      className="text-[#C2401F] hover:underline"
                    >
                      {c.ids_offer_short_url ? 'View Wallet Offer' : 'Retry Delivery'}
                    </button>
                  )}
                  {c.credential_status !== 'REVOKED' && (
                    <button
                      type="button"
                      onClick={() => setRevokeTarget(c)}
                      className="text-[#9A6B00] hover:underline"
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
        title={`Credential ${selected?.credential_identifier || ''}`}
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
            <div className="bg-[#EEF5F2] border border-[#D6E5E0] rounded-[14px] p-4 text-xs font-mono space-y-1 text-[#0D2B2C]">
              <p>Credential Ref: {selected.credential_reference}</p>
              <p>Schema Ref: {selected.schema_reference}</p>
              <p>CredDef Ref: {selected.credential_definition_reference}</p>
              <p>SHA-256 Digest: {selected.credential_hash}</p>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(offerTarget)}
        onClose={() => setOfferTarget(null)}
        title={`Wallet Offer ${offerTarget?.credential_identifier || ''}`}
        maxWidth="max-w-xl"
      >
        {offerTarget && (
          <div className="flex flex-col items-center gap-4 text-center">
            {offerQr && (
              <img src={offerQr} alt="e-IDStack credential offer QR code" className="h-60 w-60 rounded-xl border border-[#D6E5E0] p-2" />
            )}
            <div className="space-y-1">
              <p className="font-semibold text-[#0D2B2C]">
                Scan this offer with the Student's e-IDStack wallet and approve the credential.
              </p>
              <p className="text-sm text-[#5F7A78]">
                Delivery status: <strong>{offerTarget.delivery_status}</strong>
                {offerTarget.ids_offer_status ? ` (${offerTarget.ids_offer_status})` : ''}
              </p>
            </div>
            <a
              href={offerTarget.ids_offer_short_url}
              target="_blank"
              rel="noreferrer"
              className="text-sm font-bold text-[#0D3B3D] hover:underline"
            >
              Open wallet offer
            </a>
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
        message={`Permanently delete ${deleteTarget?.credential_identifier || 'this certificate'} from the database? This cannot be undone, and the certificate can be re-issued if needed.`}
        confirmLabel="Delete Permanently"
      />

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={handleConfirmRevoke}
        loading={busy}
        danger
        title="Confirm Credential Revocation"
        message={
          <div className="space-y-3">
            <p>
              Revoke provisional certificate <strong>{revokeTarget?.credential_identifier}</strong>? This action
              cannot be undone and will cause future verifications to fail as REVOKED.
            </p>
            <input
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              placeholder="Revocation reason"
              className="pc-input w-full px-3.5 py-2"
            />
          </div>
        }
        confirmLabel="Revoke Credential"
      />
    </div>
  );
}
