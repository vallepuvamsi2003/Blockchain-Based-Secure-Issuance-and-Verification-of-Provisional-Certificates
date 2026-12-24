import React, { useCallback, useEffect, useState } from 'react';
import { api, getApiBaseUrl } from '../../services/api';
import { DataTable } from '../../components/common/DataTable';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AlertBanner } from '../../components/common/Toast';
import { ConfirmDialog, Modal } from '../../components/common/Modal';
import { PageHeader } from '../../components/common/DashboardPrimitives';
import { IconDownload, IconTrash } from '../../components/common/Icons';

export function AdminVerificationLogsPage() {
  const [data, setData] = useState({ items: [], total: 0, page: 1, limit: 15 });
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [method, setMethod] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '15' });
      if (search.trim()) params.set('search', search.trim());
      if (status) params.set('status', status);
      if (method) params.set('method', method);
      const res = await api.get(`/logs/verification?${params}`);
      setData(res.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [page, search, status, method]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const handleDeleteLog = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    setError('');
    try {
      await api.delete(`/logs/verification/${deleteTarget.id}`);
      const deletedId = deleteTarget.id;
      setData((prev) => ({
        ...prev,
        items: prev.items.filter((item) => item.id !== deletedId),
        total: Math.max(0, prev.total - 1),
      }));
      setSuccess('Verification log permanently deleted from database.');
      setDeleteTarget(null);
      await loadLogs();
    } catch (err) {
      setError(err.message || 'Unable to delete verification log.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-[18px]">
      <PageHeader
        title="Verification Logs"
        description="Complete record of certificate verification requests across the platform."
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
            placeholder="Search certificate ID or verifier..."
            className="pc-input px-3.5 py-2 w-full sm:w-64"
          />
          <select
            value={method}
            onChange={(e) => {
              setPage(1);
              setMethod(e.target.value);
            }}
            className="pc-input px-3.5 py-2"
          >
            <option value="">All Methods</option>
            <option value="QR_CODE">QR_CODE</option>
            <option value="DEEP_LINK">DEEP_LINK</option>
            <option value="PRESENTATION">PRESENTATION</option>
          </select>
          <select
            value={status}
            onChange={(e) => {
              setPage(1);
              setStatus(e.target.value);
            }}
            className="pc-input px-3.5 py-2"
          >
            <option value="">All Outcomes</option>
            <option value="VALID">VALID</option>
            <option value="INVALID_TAMPERED">INVALID_TAMPERED</option>
            <option value="INVALID_EXPIRED">INVALID_EXPIRED</option>
            <option value="INVALID_REVOKED">INVALID_REVOKED</option>
            <option value="INVALID_NOT_FOUND">INVALID_NOT_FOUND</option>
            <option value="VERIFICATION_UNAVAILABLE">VERIFICATION_UNAVAILABLE</option>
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
              render: (r) => <span className="font-mono text-xs">{r.credential_identifier || 'UNRESOLVED'}</span>,
            },
            { key: 'verifier_name', label: 'Verifier' },
            { key: 'verification_method', label: 'Method' },
            {
              key: 'verification_status',
              label: 'Result',
              render: (r) => <StatusBadge value={r.verification_status} />,
            },
            {
              key: 'signature_status',
              label: 'Signature',
              render: (r) => <StatusBadge value={r.signature_status} />,
            },
            {
              key: 'verified_at',
              label: 'Timestamp (UTC)',
              render: (r) => new Date(r.verified_at).toLocaleString(),
            },
            {
              key: 'actions',
              label: 'Actions',
              render: (r) => (
                <button
                  type="button"
                  title="Delete log"
                  aria-label={`Delete verification log ${r.credential_identifier || r.id}`}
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
        onConfirm={handleDeleteLog}
        loading={busy}
        danger
        title="Delete Verification Log"
        message={`Permanently delete this verification log for ${deleteTarget?.credential_identifier || 'UNRESOLVED'} from the database? This cannot be undone.`}
        confirmLabel="Delete Permanently"
      />
    </div>
  );
}

export function AdminFailedVerificationsPage() {
  const [data, setData] = useState({ items: [], total: 0, repeatedFailures: [], page: 1, limit: 15 });
  const [search, setSearch] = useState('');
  const [failureCategory, setFailureCategory] = useState('');
  const [verificationMethod, setVerificationMethod] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [repeatedAlert, setRepeatedAlert] = useState('');
  const [selected, setSelected] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadFailures = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '15' });
      if (search.trim()) params.set('search', search.trim());
      if (failureCategory) params.set('failureCategory', failureCategory);
      if (verificationMethod) params.set('verificationMethod', verificationMethod);
      if (fromDate) params.set('fromDate', new Date(fromDate).toISOString());
      if (toDate) params.set('toDate', new Date(toDate).toISOString());

      const res = await api.get(`/logs/failed-verifications?${params}`);
      setData(res.data);
      const repeated = res.data.repeatedFailures || [];
      if (repeated.length > 0) {
        const summary = repeated
          .map((rf) => `${rf.credential_identifier}: ${rf.attempt_count} failed attempts`)
          .join(' • ');
        setRepeatedAlert(`Repeated failure alert (last 7 days): ${summary}`);
      } else {
        setRepeatedAlert('');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [page, search, failureCategory, verificationMethod, fromDate, toDate]);

  useEffect(() => {
    loadFailures();
  }, [loadFailures]);

  const exportUrl = (() => {
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (failureCategory) params.set('failureCategory', failureCategory);
    if (verificationMethod) params.set('verificationMethod', verificationMethod);
    return `${getApiBaseUrl()}/logs/failed-verifications/export?${params}`;
  })();

  const handleDeleteFailure = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    setError('');
    try {
      await api.delete(`/logs/failed-verifications/${deleteTarget.id}`);
      const deletedId = deleteTarget.id;
      setData((prev) => ({
        ...prev,
        items: prev.items.filter((item) => item.id !== deletedId),
        total: Math.max(0, prev.total - 1),
      }));
      setSuccess('Failed verification entry deleted.');
      setDeleteTarget(null);
      await loadFailures();
    } catch (err) {
      setError(err.message || 'Unable to delete failed verification entry.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-[18px]">
      <PageHeader
        title="Failed Verification Monitoring"
        description={`Immutable audit log of unsuccessful verification attempts (${data.total} total recorded).`}
        actions={
          <a
            href={exportUrl}
            className="pc-btn pc-btn-coral inline-flex items-center gap-2 px-5 py-2.5 text-sm"
          >
            <IconDownload className="w-4 h-4" /> Export CSV Report
          </a>
        }
      />

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}
      {repeatedAlert && (
        <AlertBanner
          type="warning"
          message={repeatedAlert}
          duration={5000}
          onDismiss={() => setRepeatedAlert('')}
        />
      )}

      <div className="card-surface overflow-hidden">
        <div className="p-5 border-b border-[#D6E5E0] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search ID, reason, correlation..."
            className="pc-input px-3.5 py-2"
          />
          <select
            value={failureCategory}
            onChange={(e) => {
              setPage(1);
              setFailureCategory(e.target.value);
            }}
            className="pc-input px-3.5 py-2"
          >
            <option value="">All Failure Categories</option>
            <option value="TAMPERED_CREDENTIAL">TAMPERED_CREDENTIAL</option>
            <option value="EXPIRED_CREDENTIAL">EXPIRED_CREDENTIAL</option>
            <option value="REVOKED_CREDENTIAL">REVOKED_CREDENTIAL</option>
            <option value="UNKNOWN_CREDENTIAL">UNKNOWN_CREDENTIAL</option>
            <option value="INVALID_DIGITAL_SIGNATURE">INVALID_DIGITAL_SIGNATURE</option>
            <option value="UNTRUSTED_ISSUER">UNTRUSTED_ISSUER</option>
            <option value="EXPIRED_SHARING_LINK">EXPIRED_SHARING_LINK</option>
            <option value="INVALID_QR_CODE">INVALID_QR_CODE</option>
            <option value="BLOCKCHAIN_SERVICE_UNAVAILABLE">BLOCKCHAIN_SERVICE_UNAVAILABLE</option>
          </select>
          <select
            value={verificationMethod}
            onChange={(e) => {
              setPage(1);
              setVerificationMethod(e.target.value);
            }}
            className="pc-input px-3.5 py-2"
          >
            <option value="">All Methods</option>
            <option value="QR_CODE">QR_CODE</option>
            <option value="DEEP_LINK">DEEP_LINK</option>
            <option value="PRESENTATION">PRESENTATION</option>
          </select>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setPage(1);
              setFromDate(e.target.value);
            }}
            aria-label="From date"
            className="pc-input px-3.5 py-2"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => {
              setPage(1);
              setToDate(e.target.value);
            }}
            aria-label="To date"
            className="pc-input px-3.5 py-2"
          />
        </div>

        <DataTable
          loading={loading}
          rows={data.items}
          pagination={{ page: data.page, limit: data.limit, total: data.total }}
          onPageChange={setPage}
          columns={[
            {
              key: 'credential_identifier',
              label: 'Credential',
              render: (r) => <span className="font-mono text-xs">{r.credential_identifier || 'UNRESOLVED'}</span>,
            },
            { key: 'verification_method', label: 'Method' },
            {
              key: 'failure_category',
              label: 'Category',
              render: (r) => <StatusBadge value="FAILED" label={r.failure_category.replace(/_/g, ' ')} />,
            },
            {
              key: 'failure_reason',
              label: 'Reason',
              render: (r) => <span className="text-xs text-[#5F7A78] line-clamp-2 max-w-xs">{r.failure_reason}</span>,
            },
            {
              key: 'created_at',
              label: 'Timestamp (UTC)',
              render: (r) => new Date(r.created_at).toLocaleString(),
            },
            {
              key: 'actions',
              label: 'Actions',
              render: (r) => (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelected(r)}
                    className="text-xs font-bold text-[#0D3B3D] hover:text-[#0B7A60] hover:underline"
                  >
                    Inspect
                  </button>
                  <button
                    type="button"
                    title="Delete entry"
                    aria-label={`Delete failed verification ${r.credential_identifier || r.id}`}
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

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteFailure}
        loading={busy}
        danger
        title="Delete Failed Verification Entry"
        message={`Delete this failed verification entry for ${deleteTarget?.credential_identifier || 'UNRESOLVED'}? It will no longer be displayed.`}
        confirmLabel="Delete"
      />

      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title="Failed Verification Diagnostic Detail">
        {selected && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 bg-[#EEF5F2] p-4 rounded-[16px] border border-[#D6E5E0] text-xs">
              <div>
                <span className="text-[#5F7A78] block">Log ID</span>
                <span className="font-mono text-[#0D2B2C]">{selected.id}</span>
              </div>
              <div>
                <span className="text-[#5F7A78] block">Correlation ID</span>
                <span className="font-mono text-[#0D2B2C]">{selected.correlation_id}</span>
              </div>
              <div>
                <span className="text-[#5F7A78] block">Method</span>
                <span className="font-bold text-[#0D2B2C]">{selected.verification_method}</span>
              </div>
              <div>
                <span className="text-[#5F7A78] block">Verifier</span>
                <span className="text-[#0D2B2C]">{selected.verifier_email || selected.verifier_id || 'Unknown'}</span>
              </div>
            </div>
            <div>
              <span className="text-xs font-semibold text-[#5F7A78] block mb-1.5">Failure Reason</span>
              <p className="text-sm text-[#C2401F] bg-[#FFE6DF] border border-[#FF6B4A]/35 rounded-[12px] p-3.5 font-medium">
                {selected.failure_reason}
              </p>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
