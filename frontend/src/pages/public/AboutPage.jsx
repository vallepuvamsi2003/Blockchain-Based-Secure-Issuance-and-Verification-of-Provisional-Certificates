import React from 'react';
import { Link } from 'react-router-dom';

export function AboutPage() {
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-[18px]">
      <div className="card-surface p-8 space-y-4">
        <span className="inline-block px-3 py-1 rounded-full bg-[#DCF5EE] text-[#0B7A60] text-xs font-semibold">
          About ProCertify
        </span>
        <h1 className="font-display text-[30px] sm:text-[34px] font-bold text-[#0D2B2C] leading-tight">
          Eliminating Academic Credential Forgery with Decentralized Identity
        </h1>
        <p className="text-[15px] text-[#5F7A78] leading-relaxed">
          ProCertify is a three-tier academic credential management platform designed for educational institutions to
          issue, manage, and verify provisional degree certificates using Hyperledger Indy, Decentralized Identifiers
          (DIDs), Verifiable Credentials (VCs), and the BCovrin Test Network.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-[18px]">
        <div className="card-surface card-interactive p-6 space-y-3">
          <h2 className="font-display text-[17px] font-bold text-[#0D2B2C]">Privacy-First Architecture</h2>
          <p className="text-[15px] text-[#5F7A78] leading-relaxed">
            Student academic records and personal information are never published onto the public distributed ledger.
            BCovrin stores only cryptographic trust anchors (DIDs, schemas, credential definitions, and revocation
            registries), while operational records remain secured in PostgreSQL.
          </p>
        </div>

        <div className="card-surface card-interactive p-6 space-y-3">
          <h2 className="font-display text-[17px] font-bold text-[#0D2B2C]">Four Isolated Portals</h2>
          <p className="text-[15px] text-[#5F7A78] leading-relaxed">
            Strict Role-Based Access Control separates Institution Administrators, Examination Cell Issuers, Students,
            and External Verifiers. Every API endpoint enforces session authentication, CSRF protection, and
            server-side role and ownership validation.
          </p>
        </div>
      </div>

      <div className="flex justify-center pt-4">
        <Link to="/login" className="pc-btn pc-btn-coral px-6 py-3">
          Access Credential Portal
        </Link>
      </div>
    </div>
  );
}

export function HowItWorksPage() {
  const steps = [
    {
      title: '1. Passwordless VC Authentication',
      detail:
        'Every Admin, Issuer, Student, and Verifier authenticates without passwords by signing a single-use cryptographic challenge from the backend.',
    },
    {
      title: '2. Reusable Versioned Certificate Templates',
      detail:
        'Issuers design standardized certificate layouts with live preview. Updating a template creates a new version without altering previously issued credentials.',
    },
    {
      title: '3. Digitally Signed Credential Issuance',
      detail:
        'Student academic claims are canonically hashed with SHA-256, signed via the IDS credential infrastructure, and anchored against BCovrin schema and credential definition references.',
    },
    {
      title: '4. Student Wallet & Verification Requests',
      detail:
        'Students download human-readable PDFs or generate time-limited, revocable QR codes and deep links containing opaque tokens with zero PII in the URL.',
    },
    {
      title: '5. Multi-Check Automated Verification',
      detail:
        'Verifiers scan QR codes or open deep links to verify issuer trust, cryptographic proof, SHA-256 integrity, expiration, and revocation status.',
    },
    {
      title: '6. Failed Verification Logging & Monitoring',
      detail:
        'Every unsuccessful verification (tampered, expired, revoked, untrusted, or service unavailable) is immutably logged for Admin monitoring and CSV export.',
    },
  ];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-8">
      <div className="text-center max-w-2xl mx-auto">
        <h1 className="font-display text-[30px] sm:text-[34px] font-bold text-[#0D2B2C]">How ProCertify Works</h1>
        <p className="text-[15px] text-[#5F7A78] mt-2">
          A complete cryptographic workflow connecting institutions, graduates, and verifying organizations.
        </p>
      </div>

      <div className="space-y-[18px]">
        {steps.map((s, idx) => (
          <div
            key={s.title}
            style={{ '--stagger-index': idx }}
            className="card-surface card-interactive animate-stagger p-6"
          >
            <h2 className="font-display text-[17px] font-bold text-[#0D2B2C]">{s.title}</h2>
            <p className="text-[15px] text-[#5F7A78] mt-1.5 leading-relaxed">{s.detail}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
