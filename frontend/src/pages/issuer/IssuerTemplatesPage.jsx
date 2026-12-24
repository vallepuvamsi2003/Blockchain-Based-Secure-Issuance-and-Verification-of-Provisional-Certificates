import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../services/api';
import { DataTable } from '../../components/common/DataTable';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AlertBanner } from '../../components/common/Toast';
import { ConfirmDialog, Modal } from '../../components/common/Modal';
import { CertificatePreview } from '../../components/certificates/CertificatePreview';
import { PageHeader } from '../../components/common/DashboardPrimitives';
import { IconTrash } from '../../components/common/Icons';

export function IssuerTemplatesPage() {
  const [data, setData] = useState({ items: [], total: 0, page: 1, limit: 20 });
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [previewTpl, setPreviewTpl] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (status) params.set('status', status);
      const res = await api.get(`/templates?${params}`);
      setData(res.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [search, status]);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  const handleDuplicate = async (tpl) => {
    setBusy(true);
    setError('');
    try {
      await api.post(`/templates/${tpl.id}/duplicate`, {});
      setSuccess(`Duplicated template "${tpl.template_name}".`);
      loadTemplates();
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
      await api.delete(`/templates/${deleteTarget.id}`);
      const deletedId = deleteTarget.id;
      const deletedName = deleteTarget.template_name;
      setData((prev) => ({
        ...prev,
        items: prev.items.filter((item) => item.id !== deletedId),
        total: Math.max(0, prev.total - 1),
      }));
      setSuccess(`Permanently deleted template "${deletedName}" from database.`);
      setDeleteTarget(null);
      await loadTemplates();
    } catch (err) {
      setError(err.message || 'Unable to delete template.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-[18px]">
      <PageHeader
        title="Certificate Templates"
        description="Reusable, versioned certificate layouts. Editing creates a new version without altering past certificates."
        actions={
          <Link to="/issuer/templates/new" className="pc-btn pc-btn-coral px-5 py-2.5 text-sm">
            + Create Template
          </Link>
        }
      />

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}

      <div className="card-surface overflow-hidden">
        <div className="p-5 border-b border-[#D6E5E0] flex flex-wrap gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search templates..."
            className="pc-input px-3.5 py-2 w-full sm:w-64"
          />
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="pc-input px-3.5 py-2"
          >
            <option value="">All Statuses</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="DRAFT">DRAFT</option>
            <option value="ARCHIVED">ARCHIVED</option>
          </select>
        </div>

        <DataTable
          loading={loading}
          rows={data.items}
          columns={[
            {
              key: 'template_name',
              label: 'Template Name',
              render: (t) => (
                <div>
                  <p className="font-semibold text-[#0D2B2C]">{t.template_name}</p>
                  <p className="text-xs text-[#5F7A78] line-clamp-1">{t.description}</p>
                </div>
              ),
            },
            { key: 'version', label: 'Version', render: (t) => `v${t.version}` },
            { key: 'status', label: 'Status', render: (t) => <StatusBadge value={t.status} /> },
            {
              key: 'updated_at',
              label: 'Last Updated',
              render: (t) => new Date(t.updated_at).toLocaleDateString(),
            },
            {
              key: 'actions',
              label: 'Actions',
              render: (t) => (
                <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setPreviewTpl(t)}
                    className="text-[#0D3B3D] hover:text-[#0B7A60] hover:underline"
                  >
                    Preview
                  </button>
                  <Link to={`/issuer/templates/${t.id}/edit`} className="text-[#0D2B2C] hover:text-[#0B7A60]">
                    Edit
                  </Link>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDuplicate(t)}
                    className="text-[#5F7A78] hover:text-[#0D2B2C]"
                  >
                    Duplicate
                  </button>
                  <button
                    type="button"
                    title="Delete template"
                    aria-label={`Delete ${t.template_name}`}
                    onClick={() => setDeleteTarget(t)}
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
        open={Boolean(previewTpl)}
        onClose={() => setPreviewTpl(null)}
        title={`Template Preview — ${previewTpl?.template_name || ''}`}
        maxWidth="max-w-3xl"
      >
        {previewTpl && <CertificatePreview config={previewTpl.template_configuration || {}} />}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={busy}
        danger
        title="Delete Certificate Template"
        message={`Permanently delete "${deleteTarget?.template_name || 'this template'}" from the database? This cannot be undone. Issued certificates retain their snapshot.`}
        confirmLabel="Delete Permanently"
      />
    </div>
  );
}
