import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { formatRoleLabel } from '../../context/AuthContext';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AlertBanner } from '../../components/common/Toast';
import { PageHeader, SectionCard } from '../../components/common/DashboardPrimitives';

export function ProfilePage() {
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get('/auth/profile')
      .then((res) => setProfile(res.data.profile))
      .catch((err) => setError(err.message));
  }, []);

  return (
    <div className="max-w-3xl space-y-[18px]">
      <PageHeader
        title="Identity & Account Profile"
        description="Server-verified account details and enrolled Decentralized Identifier."
      />

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}

      {profile && (
        <SectionCard>
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#D6E5E0] pb-5 mb-5">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-full bg-[#7FD8C4] text-[#0D2B2C] font-display text-lg font-bold flex items-center justify-center">
                {profile.full_name?.charAt(0)?.toUpperCase() || 'U'}
              </div>
              <div>
                <h3 className="font-display text-[17px] font-bold text-[#0D2B2C]">{profile.full_name}</h3>
                <p className="text-xs text-[#5F7A78]">{profile.email}</p>
              </div>
            </div>
            <StatusBadge value={profile.account_status} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div className="p-4 rounded-[14px] bg-[#EEF5F2] border border-[#D6E5E0]">
              <span className="text-xs font-semibold text-[#5F7A78] block">Assigned Role</span>
              <span className="font-display font-bold text-[#0D2B2C] mt-0.5 block">{formatRoleLabel(profile.role_name)}</span>
            </div>
            <div className="p-4 rounded-[14px] bg-[#EEF5F2] border border-[#D6E5E0]">
              <span className="text-xs font-semibold text-[#5F7A78] block">Institution</span>
              <span className="font-semibold text-[#0D2B2C] mt-0.5 block">
                {profile.institution_name || 'External Organization'}
              </span>
            </div>
            <div className="sm:col-span-2 p-4 rounded-[14px] bg-[#EEF5F2] border border-[#D6E5E0]">
              <span className="text-xs font-semibold text-[#5F7A78] block">Enrolled Decentralized Identifier (DID)</span>
              <span className="font-mono text-xs text-[#0D2B2C] break-all mt-1 block">
                {profile.did || 'Not assigned'}
              </span>
            </div>
            <div className="p-4 rounded-[14px] bg-[#EEF5F2] border border-[#D6E5E0]">
              <span className="text-xs font-semibold text-[#5F7A78] block">Wallet Status</span>
              <div className="mt-1">
                <StatusBadge value={profile.wallet_status || 'PENDING'} />
              </div>
            </div>
            <div className="p-4 rounded-[14px] bg-[#EEF5F2] border border-[#D6E5E0]">
              <span className="text-xs font-semibold text-[#5F7A78] block">Last Login (UTC)</span>
              <span className="text-xs font-semibold text-[#0D2B2C] mt-0.5 block">
                {profile.last_login_at ? new Date(profile.last_login_at).toLocaleString() : 'Current session'}
              </span>
            </div>
          </div>
        </SectionCard>
      )}
    </div>
  );
}
