import React, { useCallback, useEffect, useState } from 'react';
import Papa from 'papaparse';
import QRCode from 'qrcode';
import { api } from '../../services/api';
import { formatRoleLabel } from '../../context/AuthContext';
import { DataTable } from '../../components/common/DataTable';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AlertBanner } from '../../components/common/Toast';
import { ConfirmDialog, Modal } from '../../components/common/Modal';
import { PageHeader } from '../../components/common/DashboardPrimitives';
import { IconDownload, IconEdit, IconEye, IconEyeOff, IconQr, IconTrash } from '../../components/common/Icons';
import { createTemplateWorkbook } from '../../utils/spreadsheetTemplate';

const HOLDER_FIELDS = [
  { key: 'fullName', label: 'Full Name' },
  { key: 'email', label: 'Email' },
  { key: 'password', label: 'Password' },
  { key: 'did', label: 'DID (Optional)' },
  { key: 'rollNumber', label: 'Roll Number' },
  { key: 'registrationNumber', label: 'Registration Number' },
  { key: 'aadhaarLastFour', label: 'Aadhaar Last 4 Digits' },
  { key: 'degree', label: 'Degree' },
  { key: 'branch', label: 'Branch' },
  { key: 'academicYear', label: 'Academic Year' },
  { key: 'graduationYear', label: 'Graduation Year' },
  { key: 'cgpa', label: 'CGPA' },
];
const STANDARD_FIELDS = [
  { key: 'fullName', label: 'Full Name' },
  { key: 'email', label: 'Email' },
  { key: 'password', label: 'Password' },
  { key: 'did', label: 'DID (Optional)' },
];
const NORMALIZED_FIELDS = {
  fullname: 'fullName',
  email: 'email',
  password: 'password',
  did: 'did',
  didoptional: 'did',
  rollnumber: 'rollNumber',
  registrationnumber: 'registrationNumber',
  aadhaarlastfour: 'aadhaarLastFour',
  aadhaarlastdigits: 'aadhaarLastFour',
  aadhaarlast4digits: 'aadhaarLastFour',
  aadharlastfour: 'aadhaarLastFour',
  aadharlastdigits: 'aadhaarLastFour',
  aadharlast4digits: 'aadhaarLastFour',
  aadhaar: 'aadhaarLastFour',
  aadhar: 'aadhaarLastFour',
  degree: 'degree',
  branch: 'branch',
  academicyear: 'academicYear',
  graduationyear: 'graduationYear',
  cgpa: 'cgpa',
};

const EMPTY_NEW_USER = {
  fullName: '',
  email: '',
  password: '',
  did: '',
  roleName: 'HOLDER',
  rollNumber: '',
  registrationNumber: '',
  aadhaarLastFour: '',
  degree: 'Bachelor of Technology',
  branch: 'Computer Science & Engineering',
  academicYear: '2022-2026',
  graduationYear: 2026,
  cgpa: '8.50',
};

function parseBulkRows(rows, roleName) {
  const stringKeys = new Set([
    'fullName',
    'email',
    'password',
    'did',
    'rollNumber',
    'registrationNumber',
    'aadhaarLastFour',
    'degree',
    'branch',
    'academicYear',
  ]);
  return rows.map((row) => {
    const values = {};
    for (const [label, value] of Object.entries(row)) {
      const key = NORMALIZED_FIELDS[String(label).replace(/[^a-z]/gi, '').toLowerCase()];
      if (!key) continue;
      if (value === null || value === undefined) {
        values[key] = '';
      } else if (stringKeys.has(key)) {
        values[key] = String(value).trim();
      } else {
        values[key] = typeof value === 'string' ? value.trim() : value;
      }
    }
    if (roleName === 'HOLDER') {
      const { rollNumber, registrationNumber, aadhaarLastFour, degree, branch, academicYear, graduationYear, cgpa, ...user } = values;
      user.studentProfile = { rollNumber, registrationNumber, aadhaarLastFour, degree, branch, academicYear, graduationYear, cgpa };
      return user;
    }
    return values;
  });
}

export function AdminUsersPage() {
  const [usersData, setUsersData] = useState({ items: [], total: 0, page: 1, limit: 10 });
  const [roles, setRoles] = useState([]);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [newUser, setNewUser] = useState(EMPTY_NEW_USER);
  const [showNewPassword, setShowNewPassword] = useState(false);

  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({ fullName: '', email: '', did: '', password: '', aadhaarLastFour: '' });
  const [showEditPassword, setShowEditPassword] = useState(false);

  const [roleModal, setRoleModal] = useState(null);
  const [statusModal, setStatusModal] = useState(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkRole, setBulkRole] = useState('');
  const [bulkRows, setBulkRows] = useState([]);
  const [bulkPreview, setBulkPreview] = useState(null);
  const [bulkFileName, setBulkFileName] = useState('');
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [walletModal, setWalletModal] = useState(null); // { user, offer, qrDataUrl, statusText }
  const [walletBusy, setWalletBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(page), limit: '10' });
      if (search.trim()) params.set('search', search.trim());
      if (roleFilter) params.set('role', roleFilter);
      if (statusFilter) params.set('status', statusFilter);

      const [uRes, rRes] = await Promise.all([api.get(`/users?${params}`), api.get('/users/roles')]);
      setUsersData(uRes.data);
      setRoles(rRes.data.items || []);
    } catch (err) {
      setError(err.message || 'Unable to fetch users.');
    } finally {
      setLoading(false);
    }
  }, [page, search, roleFilter, statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const payload = {
        fullName: newUser.fullName.trim(),
        email: newUser.email.trim(),
        password: newUser.password,
        did: newUser.did.trim() || null,
        roleName: newUser.roleName,
      };
      if (newUser.roleName === 'HOLDER') {
        payload.studentProfile = {
          rollNumber: newUser.rollNumber,
          registrationNumber: newUser.registrationNumber,
          aadhaarLastFour: newUser.aadhaarLastFour.trim(),
          degree: newUser.degree,
          branch: newUser.branch,
          academicYear: newUser.academicYear,
          graduationYear: Number(newUser.graduationYear),
          cgpa: Number(newUser.cgpa),
        };
      }
      const created = await api.post('/users', payload);
      setCreateOpen(false);
      setShowNewPassword(false);
      const assignedDid = created?.data?.user?.did;
      setSuccess(
        assignedDid
          ? `Authorized user enrolled successfully. DID: ${assignedDid}`
          : 'Authorized user enrolled successfully.'
      );
      setNewUser(EMPTY_NEW_USER);
      loadData();
    } catch (err) {
      setError(err.message || 'Failed to create user.');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (u) => {
    setEditTarget(u);
    setEditForm({
      fullName: u.full_name || '',
      email: u.email || '',
      did: u.did || '',
      password: '',
      aadhaarLastFour: u.aadhaar_last_four || '',
    });
    setShowEditPassword(false);
  };

  const handleUpdateUser = async (e) => {
    e.preventDefault();
    if (!editTarget) return;
    setSubmitting(true);
    setError('');
    try {
      const payload = {
        fullName: editForm.fullName.trim(),
        email: editForm.email.trim(),
        did: editForm.did.trim() || null,
      };
      if (editTarget.role_name === 'HOLDER') {
        payload.aadhaarLastFour = editForm.aadhaarLastFour.trim();
      }
      if (editForm.password) {
        payload.password = editForm.password;
      }
      await api.patch(`/users/${editTarget.id}`, payload);
      setEditTarget(null);
      setSuccess(`Updated account details for ${payload.fullName}.`);
      loadData();
    } catch (err) {
      setError(err.message || 'Failed to update user.');
    } finally {
      setSubmitting(false);
    }
  };

  const openWalletOfferModal = async (u, forceNew = false) => {
    setWalletBusy(true);
    setError('');
    try {
      const res = await api.post(`/users/${u.id}/wallet-offer`, { forceNew });
      const { offer, user: updatedUser } = res.data;
      const qrDataUrl = await QRCode.toDataURL(offer.shortUrl, {
        errorCorrectionLevel: 'M',
        scale: 6,
        margin: 4,
      });
      setWalletModal({
        user: updatedUser || u,
        offer,
        qrDataUrl,
        statusText: offer.status || 'OFFER_CREATED',
      });
      loadData();
    } catch (err) {
      setError(err.message || 'Unable to generate e-IDStack wallet onboarding QR.');
    } finally {
      setWalletBusy(false);
    }
  };

  useEffect(() => {
    if (!walletModal?.user?.id || walletModal.user.wallet_status === 'VERIFIED') return undefined;
    let active = true;
    let timer;

    const poll = async () => {
      try {
        const res = await api.get(`/users/${walletModal.user.id}/wallet-offer/status`);
        if (!active) return;
        const { user: updatedUser, walletStatus, offerStatus } = res.data;
        setWalletModal((prev) =>
          prev
            ? {
                ...prev,
                user: updatedUser || prev.user,
                statusText: walletStatus === 'VERIFIED' ? 'VERIFIED' : offerStatus || 'PENDING',
              }
            : null
        );
        if (walletStatus === 'VERIFIED') {
          setSuccess(`Wallet verified for ${updatedUser?.full_name || walletModal.user.full_name}. They can now sign in with e-IDStack proof requests.`);
          loadData();
          return;
        }
        timer = setTimeout(poll, 3000);
      } catch {
        if (active) timer = setTimeout(poll, 4500);
      }
    };

    timer = setTimeout(poll, 2500);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [walletModal?.user?.id, walletModal?.user?.wallet_status, loadData]);

  const handleConfirmRoleChange = async () => {
    if (!roleModal) return;
    setSubmitting(true);
    try {
      await api.patch(`/users/${roleModal.user.id}/role`, { roleName: roleModal.nextRole });
      setSuccess(`Updated role for ${roleModal.user.full_name} to ${formatRoleLabel(roleModal.nextRole)}.`);
      setRoleModal(null);
      loadData();
    } catch (err) {
      setError(err.message || 'Failed to update role.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmStatusChange = async () => {
    if (!statusModal) return;
    setSubmitting(true);
    try {
      await api.patch(`/users/${statusModal.user.id}/status`, { accountStatus: statusModal.nextStatus });
      setSuccess(`Account status updated to ${statusModal.nextStatus}.`);
      setStatusModal(null);
      loadData();
    } catch (err) {
      setError(err.message || 'Failed to update account status.');
    } finally {
      setSubmitting(false);
    }
  };

  const resetBulkUpload = () => {
    setBulkRole('');
    setBulkRows([]);
    setBulkPreview(null);
    setBulkFileName('');
    setBulkOpen(false);
  };

  const downloadBulkTemplate = () => {
    const fields = bulkRole === 'HOLDER' ? HOLDER_FIELDS : STANDARD_FIELDS;
    const workbook = createTemplateWorkbook(fields);
    const url = URL.createObjectURL(new Blob([workbook], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${formatRoleLabel(bulkRole).toLowerCase()}-users-template.xlsx`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const handleBulkFile = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setError('');
    setBulkPreview(null);
    setBulkRows([]);
    setBulkFileName(file.name);
    if (!/\.(xlsx|csv)$/i.test(file.name)) {
      setError('Choose an Excel (.xlsx) or CSV file.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('The selected file must be 5 MB or smaller.');
      return;
    }
    try {
      let sourceRows;
      if (/\.csv$/i.test(file.name)) {
        const parsed = Papa.parse(await file.text(), { header: true, skipEmptyLines: 'greedy' });
        if (parsed.errors.length) throw new Error(parsed.errors[0].message);
        sourceRows = parsed.data;
      } else {
        const { readSheet } = await import('read-excel-file/browser');
        const sheetRows = await readSheet(file);
        const headers = sheetRows[0] || [];
        sourceRows = sheetRows.slice(1)
          .filter((row) => row.some((value) => value !== null && value !== undefined && value !== ''))
          .map((row) => Object.fromEntries(headers.map((header, index) => [String(header ?? ''), row[index] ?? ''])));
      }
      if (sourceRows.length === 0) throw new Error('The selected file has no user rows.');
      if (sourceRows.length > 500) throw new Error('Upload no more than 500 users at a time.');
      const users = parseBulkRows(sourceRows, bulkRole);
      setBulkRows(users);
      const result = await api.post('/users/bulk/validate', { roleName: bulkRole, users });
      setBulkPreview(result.data);
    } catch (err) {
      setError(err.message || 'Unable to read or validate the selected file.');
    }
  };

  const handleBulkRegister = async () => {
    setSubmitting(true);
    setError('');
    try {
      const result = await api.post('/users/bulk', { roleName: bulkRole, users: bulkRows });
      const { registered, duplicate, invalid } = result.data.counts;
      setSuccess(`Bulk enrollment complete: ${registered} registered, ${duplicate} duplicates, ${invalid} invalid.`);
      setBulkConfirmOpen(false);
      resetBulkUpload();
      await loadData();
    } catch (err) {
      setError(err.message || 'Bulk enrollment failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!deleteTarget) return;
    setSubmitting(true);
    setError('');
    try {
      await api.delete(`/users/${deleteTarget.id}`);
      const deletedId = deleteTarget.id;
      const deletedName = deleteTarget.full_name;
      setUsersData((prev) => ({
        ...prev,
        items: prev.items.filter((u) => u.id !== deletedId),
        total: Math.max(0, prev.total - 1),
      }));
      setSuccess(`User ${deletedName} was permanently deleted from the database.`);
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      setError(err.message || 'Unable to delete user.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-[18px]">
      <PageHeader
        title="Users & Role Management"
        description="Enroll users with email and password (DID optional), assign RBAC roles, and manage accounts."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="pc-btn pc-btn-coral px-5 py-2.5 text-sm"
            >
              + Enroll User
            </button>
            <button
              type="button"
              onClick={() => setBulkOpen(true)}
              className="pc-btn pc-btn-secondary px-5 py-2.5 text-sm"
            >
              Bulk Upload
            </button>
          </div>
        }
      />

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}

      {/* Role summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-[18px]">
        {roles.map((r, idx) => (
          <div
            key={r.id}
            style={{ '--stagger-index': idx }}
            className="card-surface card-interactive animate-stagger p-6"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold px-3 py-1 rounded-full bg-[#DCF5EE] text-[#0B7A60]">
                {formatRoleLabel(r.role_name)}
              </span>
              <span className="font-display text-2xl font-bold text-[#0D2B2C]">{r.user_count}</span>
            </div>
            <p className="text-xs text-[#5F7A78] mt-3 line-clamp-2">{r.description}</p>
          </div>
        ))}
      </div>

      {/* Filters & table */}
      <div className="card-surface overflow-hidden">
        <div className="p-5 border-b border-[#D6E5E0] flex flex-wrap items-center gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search by name, email, or DID..."
            className="pc-input px-3.5 py-2 w-full sm:w-64"
          />
          <select
            value={roleFilter}
            onChange={(e) => {
              setPage(1);
              setRoleFilter(e.target.value);
            }}
            className="pc-input px-3.5 py-2"
          >
            <option value="">All Roles</option>
            <option value="ADMIN">ADMIN</option>
            <option value="ISSUER">ISSUER</option>
            <option value="HOLDER">STUDENT</option>
            <option value="VERIFIER">VERIFIER</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
            className="pc-input px-3.5 py-2"
          >
            <option value="">All Statuses</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="INACTIVE">INACTIVE</option>
            <option value="SUSPENDED">SUSPENDED</option>
          </select>
        </div>

        <DataTable
          loading={loading}
          rows={usersData.items}
          pagination={{ page: usersData.page, limit: usersData.limit, total: usersData.total }}
          onPageChange={setPage}
          columns={[
            {
              key: 'full_name',
              label: 'User',
              render: (u) => (
                <div>
                  <p className="font-semibold text-[#0D2B2C]">{u.full_name}</p>
                  <p className="text-xs text-[#5F7A78]">{u.email}</p>
                </div>
              ),
            },
            {
              key: 'did',
              label: 'DID (Optional)',
              render: (u) => (
                <span className="font-mono text-xs text-[#5F7A78] break-all max-w-[200px] block">
                  {u.did || '—'}
                </span>
              ),
            },
            {
              key: 'role_name',
              label: 'Role',
              render: (u) => (
                <select
                  aria-label={`Change role for ${u.full_name}`}
                  value={u.role_name}
                  onChange={(e) => setRoleModal({ user: u, nextRole: e.target.value })}
                  className="pc-input px-2.5 py-1.5 text-xs font-bold"
                >
                  <option value="ADMIN">ADMIN</option>
                  <option value="ISSUER">ISSUER</option>
                  <option value="HOLDER">STUDENT</option>
                  <option value="VERIFIER">VERIFIER</option>
                </select>
              ),
            },
            {
              key: 'wallet_status',
              label: 'Wallet Status',
              render: (u) => <StatusBadge value={u.wallet_status || 'PENDING'} />,
            },
            {
              key: 'account_status',
              label: 'Status',
              render: (u) => <StatusBadge value={u.account_status} />,
            },
            {
              key: 'actions',
              label: 'Actions',
              render: (u) => (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={walletBusy}
                    title={u.wallet_status === 'VERIFIED' ? 'View / Re-issue Wallet Credential QR' : 'Generate Wallet Onboarding QR'}
                    aria-label={`Wallet QR for ${u.full_name}`}
                    onClick={() => openWalletOfferModal(u, false)}
                    className="text-[#0B7A60] hover:text-[#0D3B3D] p-1 rounded-md disabled:opacity-50"
                  >
                    <IconQr className="w-4 h-4" />
                  </button>
                  {u.account_status === 'ACTIVE' ? (
                    <button
                      type="button"
                      onClick={() => setStatusModal({ user: u, nextStatus: 'INACTIVE' })}
                      className="text-xs font-bold text-[#C2401F] hover:underline"
                    >
                      Deactivate
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setStatusModal({ user: u, nextStatus: 'ACTIVE' })}
                      className="text-xs font-bold text-[#0B7A60] hover:underline"
                    >
                      Activate
                    </button>
                  )}
                  <button
                    type="button"
                    title="Edit user / reset password"
                    aria-label={`Edit ${u.full_name}`}
                    onClick={() => openEditModal(u)}
                    className="text-[#0D3B3D] hover:text-[#0B7A60] p-1 rounded-md"
                  >
                    <IconEdit className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    title="Delete user"
                    aria-label={`Delete ${u.full_name}`}
                    onClick={() => setDeleteTarget(u)}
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

      {/* Create User Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Enroll Authorized User" maxWidth="max-w-xl">
        <form onSubmit={handleCreateUser} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block mb-1.5">Full Name</label>
              <input
                required
                value={newUser.fullName}
                onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })}
                className="pc-input w-full px-3.5 py-2"
              />
            </div>
            <div>
              <label className="block mb-1.5">Email Address</label>
              <input
                type="email"
                required
                value={newUser.email}
                onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                className="pc-input w-full px-3.5 py-2"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block mb-1.5">Password</label>
              <div className="relative">
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={newUser.password}
                  onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                  placeholder="Minimum 8 characters"
                  className="pc-input w-full px-3.5 py-2 pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((prev) => !prev)}
                  aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#5F7A78] hover:text-[#0D2B2C]"
                >
                  {showNewPassword ? <IconEyeOff className="w-4 h-4" /> : <IconEye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <div>
              <label className="block mb-1.5">Assigned Role</label>
              <select
                value={newUser.roleName}
                onChange={(e) => setNewUser({ ...newUser, roleName: e.target.value })}
                className="pc-input w-full px-3.5 py-2"
              >
                <option value="HOLDER">STUDENT</option>
                <option value="ISSUER">ISSUER (Exam Cell)</option>
                <option value="VERIFIER">VERIFIER (External)</option>
                <option value="ADMIN">ADMIN</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block mb-1.5">
              Decentralized Identifier (DID){' '}
              <span className="text-xs font-normal text-[#5F7A78]">
                (Optional — auto-generated if empty for Issuer/Student/Verifier)
              </span>
            </label>
            <input
              value={newUser.did}
              onChange={(e) => setNewUser({ ...newUser, did: e.target.value })}
              placeholder="Leave blank to auto-generate unique DID"
              className="pc-input w-full px-3.5 py-2 font-mono"
            />
          </div>

          {newUser.roleName === 'HOLDER' && (
            <div className="p-4 bg-[#EEF5F2] border border-[#D6E5E0] rounded-[16px] space-y-3">
              <p className="text-xs font-bold text-[#0D2B2C] uppercase tracking-wider">Student Academic Profile</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  required
                  placeholder="Roll Number"
                  value={newUser.rollNumber}
                  onChange={(e) => setNewUser({ ...newUser, rollNumber: e.target.value })}
                  className="pc-input px-3.5 py-2"
                />
                <input
                  required
                  placeholder="Registration Number"
                  value={newUser.registrationNumber}
                  onChange={(e) => setNewUser({ ...newUser, registrationNumber: e.target.value })}
                  className="pc-input px-3.5 py-2"
                />
                <input
                  maxLength={4}
                  pattern="\d{4}"
                  placeholder="Aadhaar Last 4 Digits (Optional)"
                  value={newUser.aadhaarLastFour}
                  onChange={(e) =>
                    setNewUser({
                      ...newUser,
                      aadhaarLastFour: e.target.value.replace(/\D/g, '').slice(0, 4),
                    })
                  }
                  className="pc-input px-3.5 py-2 sm:col-span-2"
                />
                <input
                  required
                  placeholder="Degree"
                  value={newUser.degree}
                  onChange={(e) => setNewUser({ ...newUser, degree: e.target.value })}
                  className="pc-input px-3.5 py-2"
                />
                <input
                  required
                  placeholder="Branch"
                  value={newUser.branch}
                  onChange={(e) => setNewUser({ ...newUser, branch: e.target.value })}
                  className="pc-input px-3.5 py-2"
                />
                <input
                  required
                  placeholder="Academic Year (e.g. 2022-2026)"
                  value={newUser.academicYear}
                  onChange={(e) => setNewUser({ ...newUser, academicYear: e.target.value })}
                  className="pc-input px-3.5 py-2"
                />
                <div className="flex gap-2">
                  <input
                    required
                    type="number"
                    placeholder="Grad Year"
                    value={newUser.graduationYear}
                    onChange={(e) => setNewUser({ ...newUser, graduationYear: e.target.value })}
                    className="pc-input w-1/2 px-3 py-2"
                  />
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="0"
                    max="10"
                    placeholder="CGPA"
                    value={newUser.cgpa}
                    onChange={(e) => setNewUser({ ...newUser, cgpa: e.target.value })}
                    className="pc-input w-1/2 px-3 py-2"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="pc-btn pc-btn-secondary px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="pc-btn pc-btn-coral px-5 py-2 text-sm disabled:opacity-60"
            >
              {submitting ? 'Enrolling...' : 'Create User'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit User / Set Password Modal */}
      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={`Edit User — ${editTarget?.full_name || ''}`}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleUpdateUser} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block mb-1.5">Full Name</label>
              <input
                required
                value={editForm.fullName}
                onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                className="pc-input w-full px-3.5 py-2"
              />
            </div>
            <div>
              <label className="block mb-1.5">Email Address</label>
              <input
                type="email"
                required
                value={editForm.email}
                onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                className="pc-input w-full px-3.5 py-2"
              />
            </div>
          </div>

          <div>
            <label className="block mb-1.5">
              New Password <span className="text-xs font-normal text-[#5F7A78]">(Optional — leave blank to keep current)</span>
            </label>
            <div className="relative">
              <input
                type={showEditPassword ? 'text' : 'password'}
                minLength={8}
                autoComplete="new-password"
                value={editForm.password}
                onChange={(e) => setEditForm({ ...editForm, password: e.target.value })}
                placeholder="Minimum 8 characters"
                className="pc-input w-full px-3.5 py-2 pr-10"
              />
              <button
                type="button"
                onClick={() => setShowEditPassword((prev) => !prev)}
                aria-label={showEditPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#5F7A78] hover:text-[#0D2B2C]"
              >
                {showEditPassword ? <IconEyeOff className="w-4 h-4" /> : <IconEye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block mb-1.5">
              Decentralized Identifier (DID){' '}
              <span className="text-xs font-normal text-[#5F7A78]">
                (Optional — auto-generated if empty for Issuer/Student/Verifier)
              </span>
            </label>
            <input
              value={editForm.did}
              onChange={(e) => setEditForm({ ...editForm, did: e.target.value })}
              placeholder="Leave blank to auto-generate unique DID"
              className="pc-input w-full px-3.5 py-2 font-mono"
            />
          </div>

          {editTarget?.role_name === 'HOLDER' && (
            <div>
              <label className="block mb-1.5">
                Aadhaar Last 4 Digits{' '}
                <span className="text-xs font-normal text-[#5F7A78]">
                  (Auto-fills on Issue Certificate)
                </span>
              </label>
              <input
                maxLength={4}
                pattern="\d{4}"
                value={editForm.aadhaarLastFour}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    aadhaarLastFour: e.target.value.replace(/\D/g, '').slice(0, 4),
                  })
                }
                placeholder="e.g. 1234"
                className="pc-input w-full px-3.5 py-2 font-mono"
              />
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setEditTarget(null)}
              className="pc-btn pc-btn-secondary px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="pc-btn pc-btn-coral px-5 py-2 text-sm disabled:opacity-60"
            >
              {submitting ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={bulkOpen} onClose={resetBulkUpload} title="Bulk User Upload" maxWidth="max-w-3xl">
        <div className="space-y-4">
          <div>
            <label htmlFor="bulk-role" className="block mb-1.5">Select user role first</label>
            <select
              id="bulk-role"
              value={bulkRole}
              onChange={(event) => {
                setBulkRole(event.target.value);
                setBulkRows([]);
                setBulkPreview(null);
                setBulkFileName('');
              }}
              className="pc-input w-full px-3.5 py-2"
            >
              <option value="">Choose a role</option>
              <option value="ADMIN">Admin</option>
              <option value="ISSUER">Issuer</option>
              <option value="HOLDER">Student</option>
              <option value="VERIFIER">Verifier</option>
            </select>
          </div>
          {bulkRole && (
            <>
              <button
                type="button"
                onClick={downloadBulkTemplate}
                className="pc-btn pc-btn-secondary inline-flex items-center gap-2 px-4 py-2 text-sm"
              >
                <IconDownload /> Download {formatRoleLabel(bulkRole).toLowerCase()} template
              </button>
              <div>
                <label htmlFor="bulk-file" className="block mb-1.5">Upload Excel (.xlsx) or CSV file</label>
                <input
                  id="bulk-file"
                  key={bulkRole}
                  type="file"
                  accept=".xlsx,.csv"
                  onChange={handleBulkFile}
                  className="pc-input w-full px-3.5 py-2"
                />
                {bulkFileName && <p className="mt-1 text-xs text-[#5F7A78]">{bulkFileName}</p>}
              </div>
            </>
          )}
          {bulkPreview && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-3 text-center text-sm">
                <p className="rounded-xl bg-[#DCF5EE] p-3 text-[#0B7A60]">Valid: {bulkPreview.counts.valid}</p>
                <p className="rounded-xl bg-[#EEF5F2] p-3 text-[#5F7A78]">Duplicates: {bulkPreview.counts.duplicate}</p>
                <p className="rounded-xl bg-[#FFE6DF] p-3 text-[#C2401F]">Invalid: {bulkPreview.counts.invalid}</p>
              </div>
              <div className="max-h-64 overflow-auto rounded-xl border border-[#D6E5E0]">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[#EEF5F2]">
                    <tr><th className="p-2">Row</th><th className="p-2">User</th><th className="p-2">Status / details</th></tr>
                  </thead>
                  <tbody>
                    {bulkPreview.rows.map((row) => (
                      <tr key={row.rowNumber} className="border-t border-[#D6E5E0]">
                        <td className="p-2">{row.rowNumber}</td>
                        <td className="p-2">{bulkRows[row.rowNumber - 2]?.fullName || bulkRows[row.rowNumber - 2]?.email || '—'}</td>
                        <td className={`p-2 ${row.status === 'invalid' ? 'text-[#C2401F]' : row.status === 'duplicate' ? 'text-[#9A6B00]' : 'text-[#0B7A60]'}`}>
                          {row.status}{row.errors?.length ? ` — ${row.errors.map((item) => typeof item === 'string' ? item : `${item.path ? `${item.path}: ` : ''}${item.message}`).join('; ')}` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={resetBulkUpload} className="pc-btn pc-btn-secondary px-4 py-2 text-sm">Cancel</button>
            <button
              type="button"
              disabled={!bulkPreview?.counts.valid || submitting}
              onClick={() => setBulkConfirmOpen(true)}
              className="pc-btn pc-btn-coral px-5 py-2 text-sm disabled:opacity-60"
            >
              Register {bulkPreview?.counts.valid || 0} valid users
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(roleModal)}
        onClose={() => setRoleModal(null)}
        onConfirm={handleConfirmRoleChange}
        loading={submitting}
        title="Confirm Role Assignment"
        message={
          roleModal
            ? `Change role for ${roleModal.user.full_name} from ${roleModal.user.role_name} to ${roleModal.nextRole}? Active sessions for this user will be revoked.`
            : ''
        }
        confirmLabel="Update Role"
      />

      <ConfirmDialog
        open={bulkConfirmOpen}
        onClose={() => setBulkConfirmOpen(false)}
        onConfirm={handleBulkRegister}
        loading={submitting}
        title="Confirm Bulk Enrollment"
        message={`Register ${bulkPreview?.counts.valid || 0} valid ${bulkRole.toLowerCase()} records? Duplicate and invalid rows will be skipped.`}
        confirmLabel="Register Users"
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteUser}
        loading={submitting}
        danger
        title="Delete User"
        message={`Permanently delete ${deleteTarget?.full_name || 'this user'} from the database? This cannot be undone, and their details can be enrolled again later.`}
        confirmLabel="Delete Permanently"
      />

      <Modal
        open={Boolean(walletModal)}
        onClose={() => setWalletModal(null)}
        title={`e-IDStack Wallet Onboarding — ${walletModal?.user?.full_name || ''}`}
        maxWidth="max-w-md"
      >
        {walletModal && (
          <div className="space-y-4 text-center">
            <div className="flex items-center justify-between text-xs bg-[#EEF5F2] border border-[#D6E5E0] rounded-[12px] px-3.5 py-2.5">
              <div className="text-left">
                <p className="font-bold text-[#0D2B2C]">{walletModal.user.full_name}</p>
                <p className="text-[#5F7A78]">{walletModal.user.email} • {formatRoleLabel(walletModal.user.role_name)}</p>
              </div>
              <StatusBadge value={walletModal.user.wallet_status || 'PENDING'} />
            </div>

            {walletModal.qrDataUrl && (
              <img
                src={walletModal.qrDataUrl}
                alt="e-IDStack wallet onboarding QR code"
                className="w-56 h-56 mx-auto rounded-[16px] border border-[#D6E5E0] p-2 bg-white"
              />
            )}

            <p className="text-xs text-[#5F7A78]">
              Scan with the user&apos;s e-IDStack mobile app to store their ProCertify identity credential. Once accepted,
              every future login uses a fresh single-use proof request QR.
            </p>
            <p className="text-xs font-semibold text-[#0B7A60]">Status: {walletModal.statusText}</p>

            {walletModal.offer?.shortUrl && (
              <a
                href={walletModal.offer.shortUrl}
                target="_blank"
                rel="noreferrer"
                className="pc-btn pc-btn-teal w-full py-2.5 text-xs inline-flex items-center justify-center"
              >
                Open in e-IDStack Wallet
              </a>
            )}

            <div className="flex justify-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={walletBusy}
                onClick={() => openWalletOfferModal(walletModal.user, true)}
                className="pc-btn pc-btn-secondary px-4 py-2 text-xs disabled:opacity-60"
              >
                {walletBusy ? 'Issuing...' : 'Re-issue QR'}
              </button>
              <button
                type="button"
                onClick={() => setWalletModal(null)}
                className="pc-btn pc-btn-coral px-4 py-2 text-xs"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(statusModal)}
        onClose={() => setStatusModal(null)}
        onConfirm={handleConfirmStatusChange}
        loading={submitting}
        danger={statusModal?.nextStatus !== 'ACTIVE'}
        title="Confirm Account Status Change"
        message={
          statusModal
            ? `Set account status for ${statusModal.user.full_name} to ${statusModal.nextStatus}?`
            : ''
        }
        confirmLabel="Confirm Status"
      />
    </div>
  );
}
