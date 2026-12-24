import React from 'react';
import { Link } from 'react-router-dom';
import { BlockchainCertificateIllustration } from '../../components/common/BlockchainIllustration';
import {
  IconAlert,
  IconArrowRight,
  IconCertificate,
  IconDocumentCheck,
  IconKey,
  IconShield,
  IconUsers,
} from '../../components/common/Icons';

const FEATURES = [
  {
    title: 'Blockchain-Based Credential Integrity',
    description:
      'Anchors trusted DIDs, credential schemas, and credential definitions on the BCovrin Test Network using Hyperledger Indy.',
    icon: IconShield,
  },
  {
    title: 'Passwordless Authentication',
    description:
      'Eliminates passwords using cryptographic challenge-response and Verifiable Credential presentation proof verification.',
    icon: IconKey,
  },
  {
    title: 'Digital Credential Issuance',
    description:
      'Authorized examination cell officers issue tamper-evident, digitally signed provisional certificates from versioned templates.',
    icon: IconCertificate,
  },
  {
    title: 'Instant Certificate Verification',
    description:
      'Employers and admission officers validate authenticity, integrity, expiration, and revocation via QR code or deep link.',
    icon: IconDocumentCheck,
  },
  {
    title: 'Role-Based Access Control',
    description:
      'Strict server-side RBAC separation across Admin, Issuer, Student, and Verifier portals with ownership checks.',
    icon: IconUsers,
  },
  {
    title: 'Failed Verification Monitoring',
    description:
      'Automatically records invalid, tampered, expired, revoked, or unavailable verification attempts for institutional audit.',
    icon: IconAlert,
  },
];

const WORKFLOW_STEPS = [
  { step: '01', title: 'Create Certificate Template', desc: 'Institution defines reusable, versioned certificate templates.' },
  { step: '02', title: 'Issue Digital Credential', desc: 'Authorized issuer enters student records and signs the credential.' },
  { step: '03', title: 'Receive Provisional Certificate', desc: 'Graduating student receives the credential in their student wallet.' },
  { step: '04', title: 'Share QR Code or Deep Link', desc: 'Student generates a high-entropy, revocable sharing link or QR code.' },
  { step: '05', title: 'Validate Credential Proof', desc: 'Verifier checks issuer DID, cryptographic signature, SHA-256 hash, and status.' },
  { step: '06', title: 'Display Verification Result', desc: 'System presents clear Valid, Invalid, or Service Unavailable outcomes.' },
];

export function LandingPage() {
  return (
    <div>
      {/* Hero Section */}
      <section className="relative overflow-hidden bg-white border-b border-[#D6E5E0]">
        <div
          className="pointer-events-none absolute -top-24 -right-24 w-80 h-80 rounded-full bg-[#7FD8C4]/20 animate-float-slow"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-24 -left-16 w-64 h-64 rounded-full bg-[#FF6B4A]/12 animate-float-slow-reverse"
          aria-hidden="true"
        />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-20 grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
          <div className="space-y-6">
            <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#DCF5EE] text-[#0B7A60] border border-[#7FD8C4]/60 text-xs font-semibold">
              <span className="w-2 h-2 rounded-full bg-[#0B7A60]" />
              Powered by BCovrin Test Network & Hyperledger Indy
            </span>
            <h1 className="font-display text-[36px] sm:text-[44px] lg:text-[50px] font-bold text-[#0D2B2C] leading-[1.12] tracking-[-0.02em]">
              Secure Academic Credentials Powered by Blockchain
            </h1>
            <p className="text-[15px] sm:text-base text-[#5F7A78] leading-relaxed max-w-xl">
              Issue, manage and verify provisional certificates securely using decentralized identity and verifiable
              credential technology.
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <Link
                to="/login"
                className="pc-btn pc-btn-coral px-6 py-3.5 inline-flex items-center gap-2"
              >
                Get Started <IconArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/how-it-works"
                className="pc-btn pc-btn-secondary px-6 py-3.5 inline-flex items-center"
              >
                Learn More
              </Link>
            </div>
            <div className="grid grid-cols-3 gap-4 pt-5 border-t border-[#D6E5E0] max-w-md text-xs">
              <div>
                <p className="font-display font-bold text-[#0D2B2C] text-sm">DID Auth</p>
                <p className="text-[#5F7A78]">Passwordless VC Login</p>
              </div>
              <div>
                <p className="font-display font-bold text-[#0D2B2C] text-sm">SHA-256</p>
                <p className="text-[#5F7A78]">Canonical Integrity</p>
              </div>
              <div>
                <p className="font-display font-bold text-[#0D2B2C] text-sm">Zero-PII</p>
                <p className="text-[#5F7A78]">Off-Ledger Privacy</p>
              </div>
            </div>
          </div>

          <div className="flex justify-center">
            <div className="card-surface p-6 bg-[#EEF5F2]/60 w-full max-w-lg flex justify-center">
              <BlockchainCertificateIllustration className="w-full max-w-md" />
            </div>
          </div>
        </div>
      </section>

      {/* Features Section */}
      <section id="features" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <span className="inline-block px-3 py-1 rounded-full bg-[#DCF5EE] text-[#0B7A60] text-xs font-semibold mb-3">
            Cryptographic Trust Layer
          </span>
          <h2 className="font-display text-[28px] sm:text-[32px] font-bold text-[#0D2B2C] tracking-[-0.02em]">
            Enterprise Credential Security
          </h2>
          <p className="text-[15px] text-[#5F7A78] mt-2">
            Built for universities, examination cells, graduating students, and external verification organizations.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-[18px]">
          {FEATURES.map((f, idx) => {
            const Icon = f.icon;
            return (
              <div
                key={f.title}
                style={{ '--stagger-index': idx }}
                className="card-surface card-interactive animate-stagger p-6"
              >
                <div className="w-12 h-12 rounded-[16px] bg-[#DCF5EE] text-[#0B7A60] flex items-center justify-center mb-4">
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="font-display text-[17px] font-bold text-[#0D2B2C]">{f.title}</h3>
                <p className="text-[15px] text-[#5F7A78] mt-2 leading-relaxed">{f.description}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* How It Works Section */}
      <section className="bg-white border-y border-[#D6E5E0] py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <h2 className="font-display text-[28px] sm:text-[32px] font-bold text-[#0D2B2C] tracking-[-0.02em]">
              How ProCertify Works
            </h2>
            <p className="text-[15px] text-[#5F7A78] mt-2">
              End-to-end verifiable academic credential lifecycle from template authoring to instant verification.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-[18px]">
            {WORKFLOW_STEPS.map((item, idx) => (
              <div
                key={item.step}
                style={{ '--stagger-index': idx }}
                className="p-6 rounded-[22px] bg-[#EEF5F2] border border-[#D6E5E0] card-interactive animate-stagger"
              >
                <span className="inline-block font-display text-xs font-bold px-3 py-1 rounded-full bg-[#0D3B3D] text-[#7FD8C4] mb-3">
                  Step {item.step}
                </span>
                <h3 className="font-display text-[17px] font-bold text-[#0D2B2C]">{item.title}</h3>
                <p className="text-sm text-[#5F7A78] mt-1.5 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
