import React from 'react';

const STYLE_MAP = {
  VALID: 'bg-[#DCF5EE] text-[#0B7A60] border-[#7FD8C4]/60',
  VERIFIED: 'bg-[#DCF5EE] text-[#0B7A60] border-[#7FD8C4]/60',
  ACTIVE: 'bg-[#DCF5EE] text-[#0B7A60] border-[#7FD8C4]/60',
  APPROVED: 'bg-[#DCF5EE] text-[#0B7A60] border-[#7FD8C4]/60',
  ISSUED: 'bg-[#DCF5EE] text-[#0B7A60] border-[#7FD8C4]/60',
  DELIVERED: 'bg-[#DCF5EE] text-[#0B7A60] border-[#7FD8C4]/60',
  CONFIRMED: 'bg-[#DCF5EE] text-[#0B7A60] border-[#7FD8C4]/60',
  SUCCESS: 'bg-[#DCF5EE] text-[#0B7A60] border-[#7FD8C4]/60',

  PENDING: 'bg-[#FFE6DF] text-[#C2401F] border-[#FF6B4A]/35',
  REJECTED: 'bg-[#FFE6DF] text-[#C2401F] border-[#FF6B4A]/35',
  ISSUANCE_PENDING: 'bg-[#FFE6DF] text-[#C2401F] border-[#FF6B4A]/35',
  DELIVERY_PENDING: 'bg-[#FFE6DF] text-[#C2401F] border-[#FF6B4A]/35',
  SIMULATED: 'bg-[#FFE6DF] text-[#C2401F] border-[#FF6B4A]/35',
  VERIFICATION_UNAVAILABLE: 'bg-[#FFE6DF] text-[#C2401F] border-[#FF6B4A]/35',
  UNAVAILABLE: 'bg-[#FFE6DF] text-[#C2401F] border-[#FF6B4A]/35',
  SUSPENDED: 'bg-[#FFE6DF] text-[#C2401F] border-[#FF6B4A]/35',
  EXPIRED: 'bg-[#FFE6DF] text-[#C2401F] border-[#FF6B4A]/35',
  REVOKED: 'bg-[#FFE6DF] text-[#C2401F] border-[#FF6B4A]/35',
  FAILED: 'bg-[#FFE6DF] text-[#C2401F] border-[#FF6B4A]/35',
  FAILURE: 'bg-[#FFE6DF] text-[#C2401F] border-[#FF6B4A]/35',
  DENIED: 'bg-[#FFE6DF] text-[#C2401F] border-[#FF6B4A]/35',
  INVALID: 'bg-[#FFE6DF] text-[#C2401F] border-[#FF6B4A]/35',
  INVALID_TAMPERED: 'bg-[#FFE6DF] text-[#C2401F] border-[#FF6B4A]/35',
  INVALID_EXPIRED: 'bg-[#FFE6DF] text-[#C2401F] border-[#FF6B4A]/35',
  INVALID_REVOKED: 'bg-[#FFE6DF] text-[#C2401F] border-[#FF6B4A]/35',
  INVALID_NOT_FOUND: 'bg-[#FFE6DF] text-[#C2401F] border-[#FF6B4A]/35',
  INVALID_UNTRUSTED_ISSUER: 'bg-[#FFE6DF] text-[#C2401F] border-[#FF6B4A]/35',
  INVALID_INVALID_PROOF: 'bg-[#FFE6DF] text-[#C2401F] border-[#FF6B4A]/35',

  DRAFT: 'bg-[#EEF5F2] text-[#5F7A78] border-[#D6E5E0]',
  UNSUPPORTED: 'bg-[#EEF5F2] text-[#5F7A78] border-[#D6E5E0]',
  UNCHECKED: 'bg-[#EEF5F2] text-[#5F7A78] border-[#D6E5E0]',
  ARCHIVED: 'bg-[#EEF5F2] text-[#5F7A78] border-[#D6E5E0]',
  INACTIVE: 'bg-[#EEF5F2] text-[#5F7A78] border-[#D6E5E0]',
};

const DOT_MAP = {
  VALID: 'bg-[#0B7A60]',
  VERIFIED: 'bg-[#0B7A60]',
  ACTIVE: 'bg-[#0B7A60]',
  APPROVED: 'bg-[#0B7A60]',
  ISSUED: 'bg-[#0B7A60]',
  DELIVERED: 'bg-[#0B7A60]',
  CONFIRMED: 'bg-[#0B7A60]',
  SUCCESS: 'bg-[#0B7A60]',
  DRAFT: 'bg-[#5F7A78]',
  UNSUPPORTED: 'bg-[#5F7A78]',
  UNCHECKED: 'bg-[#5F7A78]',
  ARCHIVED: 'bg-[#5F7A78]',
  INACTIVE: 'bg-[#5F7A78]',
};

export function StatusBadge({ value, label }) {
  const key = String(value || '').toUpperCase();
  const classes = STYLE_MAP[key] || 'bg-[#EEF5F2] text-[#5F7A78] border-[#D6E5E0]';
  const dot = DOT_MAP[key] || 'bg-[#C2401F]';
  const text = label || String(value || 'UNKNOWN').replace(/_/g, ' ');
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border whitespace-nowrap ${classes}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
      {text}
    </span>
  );
}
