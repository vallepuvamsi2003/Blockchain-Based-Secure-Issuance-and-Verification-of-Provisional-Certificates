import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../services/api';
import { AlertBanner, StatCard } from '../../components/common/Toast';
import { DashboardHeroBanner, SectionCard } from '../../components/common/DashboardPrimitives';
import { DataTable } from '../../components/common/DataTable';
import { StatusBadge } from '../../components/common/StatusBadge';
import { ConfirmDialog } from '../../components/common/Modal';
import { IssuanceTrendChart } from '../../components/charts/Charts';
import { IconAlert, IconCertificate, IconDocumentCheck, IconShare, IconTrash } from '../../components/common/Icons';

export function IssuerDashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteTemplateTarget, setDeleteTemplateTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/dashboard/issuer');
      setData(res.data);
    } catch (err) {
      setError(err.message || 'Unable to load issuer dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    setError('');
    try {
      await api.delete(`/credentials/${deleteTarget.id}`);
      const deletedId = deleteTarget.id;
      const identifier = deleteTarget.credential_identifier;
      setData((prev) => prev ? {
        ...prev,
        recentCertificates: (prev.recentCertificates || []).filter((item) => item.id !== deletedId),
      } : prev);
      setSuccess(`Certificate ${identifier} was permanently deleted from database.`);
      setDeleteTarget(null);
      await loadDashboard();
    } catch (err) {
      setError(err.message || 'Unable to delete certificate.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTemplate = async () => {
    if (!deleteTemplateTarget) return;
    setBusy(true);
    setError('');
    try {
      await api.delete(`/templates/${deleteTemplateTarget.id}`);
      const deletedId = deleteTemplateTarget.id;
      const name = deleteTemplateTarget.template_name;
      setData((prev) => prev ? {
        ...prev,
        recentTemplates: (prev.recentTemplates || []).filter((item) => item.id !== deletedId),
      } : prev);
      setSuccess(`Permanently deleted template "${name}" from database.`);
      setDeleteTemplateTarget(null);
      await loadDashboard();
    } catch (err) {
      setError(err.message || 'Unable to delete template.');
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
        badge="Examination Cell Issuance Portal • Hyperledger Indy"
        title="Issue & Manage Provisional Certificates"
        description="Author versioned certificate templates, digitally sign student credentials, and track delivery status."
        actions={
          <>
            <Link to="/issuer/issue" className="pc-btn pc-btn-coral px-5 py-2.5 text-sm inline-flex items-center">
              + Issue Certificate
            </Link>
            <Link
              to="/issuer/templates/new"
              className="pc-btn px-5 py-2.5 text-sm bg-[#145457] text-[#CFE9E2] border border-[#7FD8C4]/30 hover:bg-[#196669] inline-flex items-center"
            >
              Create Template
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-[18px]">
        <StatCard
          index={0}
          title="Total Issued"
          value={stats.total_issued}
          subtitle="Authorized credentials issued"
          icon={<IconCertificate className="w-5 h-5" />}
          accent="teal"
        />
        <StatCard
          index={1}
          title="Active Credentials"
          value={stats.active_credentials}
          subtitle="Valid issued & delivered"
          icon={<IconDocumentCheck className="w-5 h-5" />}
          accent="green"
        />
        <StatCard
          index={2}
          title="Pending Delivery"
          value={stats.pending_delivery}
          subtitle="Awaiting student delivery"
          icon={<IconShare className="w-5 h-5" />}
          accent="coral"
        />
        <StatCard
          index={3}
          title="Expired or Revoked"
          value={stats.expired_or_revoked}
          subtitle="No longer active"
          icon={<IconAlert className="w-5 h-5" />}
          accent="red"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-[18px]">
        <SectionCard className="lg:col-span-2" title="14-Day Issuance Analytics">
          <IssuanceTrendChart data={data?.issuanceTrend || []} />
        </SectionCard>

        <SectionCard
          title="Recent Templates"
          action={
            <Link to="/issuer/templates" className="text-xs font-bold text-[#0B7A60] hover:underline">
              View All
            </Link>
          }
        >
          <div className="space-y-2.5">
            {(data?.recentTemplates || []).length === 0 ? (
              <p className="text-xs text-[#5F7A78]">No templates created yet.</p>
            ) : (
              data.recentTemplates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="p-3.5 rounded-[14px] bg-[#EEF5F2]/60 border border-[#D6E5E0] hover:bg-[#DCF5EE]/50 transition flex items-center justify-between gap-2"
                >
                  <Link
                    to={`/issuer/templates/${tpl.id}/edit`}
                    className="min-w-0 flex-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold text-[#0D2B2C] truncate">{tpl.template_name}</p>
                      <StatusBadge value={tpl.status} />
                    </div>
                    <p className="text-xs text-[#5F7A78] mt-1">Version {tpl.version}</p>
                  </Link>
                  <button
                    type="button"
                    title="Delete template"
                    aria-label={`Delete ${tpl.template_name}`}
                    onClick={() => setDeleteTemplateTarget(tpl)}
                    className="text-[#C2401F] hover:text-[#9E3017] p-1 rounded-md shrink-0"
                  >
                    <IconTrash className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </SectionCard>
      </div>

      <div className="card-surface overflow-hidden">
        <div className="px-6 py-5 border-b border-[#D6E5E0] flex items-center justify-between">
          <h3 className="font-display text-[17px] font-bold text-[#0D2B2C]">Recently Issued Certificates</h3>
          <Link to="/issuer/credentials" className="text-sm font-bold text-[#0B7A60] hover:underline">
            Manage All
          </Link>
        </div>
        <DataTable
          loading={loading}
          rows={data?.recentCertificates || []}
          emptyTitle="No issued certificates yet"
          emptyDescription="Use Issue Certificate to sign and deliver your first provisional certificate."
          columns={[
            {
              key: 'credential_identifier',
              label: 'Certificate ID',
              render: (r) => <span className="font-mono text-xs font-semibold">{r.credential_identifier}</span>,
            },
            { key: 'student_name', label: 'Student' },
            { key: 'roll_number', label: 'Roll No' },
            { key: 'degree', label: 'Degree' },
            { key: 'credential_status', label: 'Status', render: (r) => <StatusBadge value={r.credential_status} /> },
            { key: 'delivery_status', label: 'Delivery', render: (r) => <StatusBadge value={r.delivery_status} /> },
            {
              key: 'actions',
              label: 'Actions',
              render: (r) => (
                <button
                  type="button"
                  title="Delete certificate"
                  aria-label={`Delete ${r.credential_identifier}`}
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
        title="Delete Certificate"
        message={`Permanently delete ${deleteTarget?.credential_identifier || 'this certificate'} from the database? This cannot be undone.`}
        confirmLabel="Delete Permanently"
      />
      <ConfirmDialog
        open={Boolean(deleteTemplateTarget)}
        onClose={() => setDeleteTemplateTarget(null)}
        onConfirm={handleDeleteTemplate}
        loading={busy}
        danger
        title="Delete Certificate Template"
        message={`Permanently delete "${deleteTemplateTarget?.template_name || 'this template'}" from the database? This cannot be undone. Issued certificates retain their snapshot.`}
        confirmLabel="Delete Permanently"
      />
    </div>
  );
}
