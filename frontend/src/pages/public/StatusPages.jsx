import React from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { IconLink, IconShield } from '../../components/common/Icons';

export function DeepLinkEntryPage() {
  const [searchParams] = useSearchParams();
  const { isAuthenticated, user } = useAuth();
  const token = searchParams.get('token') || '';
  const credId = searchParams.get('id') || '';

  const targetVerifierUrl = token
    ? `/verifier/deep-link?token=${encodeURIComponent(token)}`
    : credId
    ? `/verifier/verify?id=${encodeURIComponent(credId)}`
    : '/verifier/deep-link';

  return (
    <div className="max-w-2xl mx-auto px-4 py-16">
      <div className="card-surface p-8 text-center space-y-5">
        <div className="w-14 h-14 rounded-[18px] bg-[#DCF5EE] text-[#0B7A60] flex items-center justify-center mx-auto">
          <IconLink className="w-7 h-7" />
        </div>
        <h1 className="font-display text-[26px] font-bold text-[#0D2B2C]">Certificate Deep Link Verification</h1>
        <p className="text-[15px] text-[#5F7A78]">
          Deep links do not prove authenticity by themselves. ProCertify resolves the opaque sharing token and validates
          the issuer DID, cryptographic signature, SHA-256 digest, expiration, and revocation status.
        </p>

        {token ? (
          <div className="p-3.5 rounded-[12px] bg-[#EEF5F2] border border-[#D6E5E0] text-xs font-mono text-[#0D2B2C] break-all">
            Verification Token Present ({token.slice(0, 12)}…)
          </div>
        ) : credId ? (
          <div className="p-3.5 rounded-[12px] bg-[#EEF5F2] border border-[#D6E5E0] text-xs font-mono text-[#0D2B2C]">
            Certificate Reference: {credId}
          </div>
        ) : (
          <div className="p-3.5 rounded-[12px] bg-[#FFE6DF] border border-[#FF6B4A]/40 text-xs font-semibold text-[#C2401F]">
            No sharing token was supplied in the URL.
          </div>
        )}

        {isAuthenticated && user?.role === 'VERIFIER' ? (
          <Link to={targetVerifierUrl} className="pc-btn pc-btn-coral inline-flex items-center justify-center px-6 py-3">
            Proceed to Cryptographic Verification
          </Link>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-[#5F7A78]">Verification requires an authenticated Verifier session.</p>
            <Link
              to={`/login?role=VERIFIER&next=${encodeURIComponent(targetVerifierUrl)}`}
              className="pc-btn pc-btn-coral inline-flex items-center justify-center px-6 py-3"
            >
              Sign In as Verifier to Verify
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

export function CredentialPresentationPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-16">
      <div className="card-surface p-8 space-y-5">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-[16px] bg-[#DCF5EE] text-[#0B7A60] flex items-center justify-center">
            <IconShield className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-display text-[26px] font-bold text-[#0D2B2C]">Credential Presentation Guide</h1>
            <p className="text-xs text-[#5F7A78]">Hyperledger Indy / BCovrin Proof Presentation Flow</p>
          </div>
        </div>
        <p className="text-[15px] text-[#5F7A78] leading-relaxed">
          Students can share their provisional certificates safely by submitting a verification request to an authorized
          Verifier. Once approved, the Verifier validates the Credential ID and generates the verification QR code.
        </p>
        <div className="pt-2 flex flex-wrap gap-3">
          <Link to="/login?role=HOLDER" className="pc-btn pc-btn-coral px-5 py-2.5 text-sm inline-flex items-center">
            Student Login
          </Link>
          <Link to="/login?role=VERIFIER" className="pc-btn pc-btn-secondary px-5 py-2.5 text-sm inline-flex items-center">
            Verifier Login
          </Link>
        </div>
      </div>
    </div>
  );
}

export function UnauthorizedPage() {
  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4">
      <div className="card-surface p-8 max-w-md w-full text-center space-y-4">
        <span className="inline-block px-3.5 py-1 rounded-full bg-[#FFE6DF] text-[#C2401F] text-xs font-bold">
          HTTP 403
        </span>
        <h1 className="font-display text-[26px] font-bold text-[#0D2B2C]">Unauthorized Access</h1>
        <p className="text-[15px] text-[#5F7A78]">
          Your authenticated role does not have permission to view this resource.
        </p>
        <Link to="/" className="pc-btn pc-btn-coral inline-block px-5 py-2.5 text-sm">
          Return Home
        </Link>
      </div>
    </div>
  );
}

export function NotFoundPage() {
  const location = useLocation();
  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4">
      <div className="card-surface p-8 max-w-md w-full text-center space-y-4">
        <span className="inline-block px-3.5 py-1 rounded-full bg-[#DCF5EE] text-[#0B7A60] text-xs font-bold">
          HTTP 404
        </span>
        <h1 className="font-display text-[26px] font-bold text-[#0D2B2C]">Page Not Found</h1>
        <p className="text-[15px] text-[#5F7A78]">
          The requested path <code className="font-mono text-xs text-[#0D2B2C]">{location.pathname}</code> could not be
          found.
        </p>
        <Link to="/" className="pc-btn pc-btn-coral inline-block px-5 py-2.5 text-sm">
          Go to Landing Page
        </Link>
      </div>
    </div>
  );
}

export function ServiceUnavailablePage() {
  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4">
      <div className="card-surface p-8 max-w-md w-full text-center space-y-4">
        <span className="inline-block px-3.5 py-1 rounded-full bg-[#FFE6DF] text-[#C2401F] text-xs font-bold">
          HTTP 503
        </span>
        <h1 className="font-display text-[26px] font-bold text-[#0D2B2C]">Verification Service Unavailable</h1>
        <p className="text-[15px] text-[#5F7A78]">
          The BCovrin Test Network or IDS credential infrastructure is currently unreachable. No simulated fallback is
          used in production.
        </p>
        <Link to="/" className="pc-btn pc-btn-coral inline-block px-5 py-2.5 text-sm">
          Return Home
        </Link>
      </div>
    </div>
  );
}
