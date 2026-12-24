import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { api } from '../../services/api';
import { AlertBanner } from '../../components/common/Toast';
import { StatusBadge } from '../../components/common/StatusBadge';
import { PageHeader, SectionCard } from '../../components/common/DashboardPrimitives';

const DEFAULT_STEPS = [
  { key: 'resolving_credential', label: 'Resolving credential', status: 'pending' },
  { key: 'checking_issuer', label: 'Checking issuer identity', status: 'pending' },
  { key: 'validating_proof', label: 'Validating cryptographic proof', status: 'pending' },
  { key: 'checking_integrity', label: 'Checking credential integrity', status: 'pending' },
  { key: 'checking_expiration', label: 'Checking expiration', status: 'pending' },
  { key: 'checking_revocation', label: 'Checking revocation status', status: 'pending' },
];

async function applyVerificationOutcome(data, setResult, setProofRequest, setProofQr) {
  if (!data.walletProofRequest) {
    setResult(data);
    return;
  }
  setResult(null);
  setProofRequest(data.walletProofRequest);
  const qr = await QRCode.toDataURL(data.walletProofRequest.shortUrl, {
    errorCorrectionLevel: 'M',
    scale: 6,
    margin: 4,
  });
  setProofQr(qr);
}

function tryJsQrOnCanvas(ctx, width, height) {
  const imageData = ctx.getImageData(0, 0, width, height);
  return jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: 'attemptBoth',
  });
}

function createPaddedCanvas(img, scale, padding) {
  const drawW = Math.max(1, Math.round(img.width * scale));
  const drawH = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = drawW + padding * 2;
  canvas.height = drawH + padding * 2;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, padding, padding, drawW, drawH);
  return { canvas, ctx };
}

function applyThreshold(ctx, width, height, threshold) {
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const v = lum < threshold ? 0 : 255;
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = 255;
  }
  ctx.putImageData(imageData, 0, 0);
}

async function decodeQrFromImage(img) {
  // 1. Native BarcodeDetector (Chrome/Edge handle high-density QRs natively)
  if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
    try {
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      const results = await detector.detect(img);
      const hit = results.find((item) => item?.rawValue);
      if (hit?.rawValue) return hit.rawValue;
    } catch {
      // Fallback to multi-pass jsQR
    }
  }

  const maxDim = Math.max(img.width, img.height);
  const scales = maxDim > 1200 ? [1, 1000 / maxDim, 700 / maxDim] : [1, 2, 3];

  // 2. Multi-scale jsQR with solid white background & quiet-zone padding
  for (const scale of scales) {
    const padding = scale === 1 ? 0 : Math.max(24, Math.round(maxDim * scale * 0.06));
    const { canvas, ctx } = createPaddedCanvas(img, scale, padding);
    const code = tryJsQrOnCanvas(ctx, canvas.width, canvas.height);
    if (code?.data) return code.data;

    if (scale === 1) {
      const pad = Math.max(24, Math.round(maxDim * 0.08));
      const padded = createPaddedCanvas(img, 1, pad);
      const paddedCode = tryJsQrOnCanvas(padded.ctx, padded.canvas.width, padded.canvas.height);
      if (paddedCode?.data) return paddedCode.data;
    }
  }

  // 3. High-contrast binarized passes for blurry or low-resolution dense QRs
  const binScale = maxDim < 600 ? 2 : 1;
  const binPad = Math.max(24, Math.round(maxDim * binScale * 0.06));
  for (const threshold of [128, 160, 100]) {
    const { canvas, ctx } = createPaddedCanvas(img, binScale, binPad);
    applyThreshold(ctx, canvas.width, canvas.height, threshold);
    const code = tryJsQrOnCanvas(ctx, canvas.width, canvas.height);
    if (code?.data) return code.data;
  }

  return null;
}

function extractCredentialFromQr(rawPayload) {
  if (typeof rawPayload !== 'string') return null;
  const trimmed = rawPayload.trim();
  if (!trimmed) return null;

  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object') {
      if (parsed.shareToken || parsed.token) return null;
      if (parsed.verificationUrl && String(parsed.verificationUrl).includes('token=')) return null;
      if (parsed.credentialIdentifier && typeof parsed.credentialIdentifier === 'string') {
        return {
          credentialIdentifier: parsed.credentialIdentifier.trim(),
          details: parsed,
        };
      }
    }
  } catch {
    if (trimmed.includes('token=')) return null;
    if (/^CERT-/i.test(trimmed)) {
      return {
        credentialIdentifier: trimmed,
        details: null,
      };
    }
  }
  return null;
}

export function VerifierVerifyPage({ defaultTab = 'qr' }) {
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState(defaultTab === 'link' ? 'presentation' : defaultTab);
  const [qrPayload, setQrPayload] = useState('');
  const [credentialIdInput, setCredentialIdInput] = useState(searchParams.get('id') || '');
  const [activeRequest, setActiveRequest] = useState(null);
  const [decodedQrDetails, setDecodedQrDetails] = useState(null);
  const [infoMessage, setInfoMessage] = useState('');
  const [generatedQr, setGeneratedQr] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState(null);
  const [proofRequest, setProofRequest] = useState(null);
  const [proofQr, setProofQr] = useState('');
  const [error, setError] = useState('');

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const executeQrVerification = useCallback(async (payloadValue) => {
    setVerifying(true);
    setError('');
    setInfoMessage('');
    setResult(null);
    setGeneratedQr('');
    setProofRequest(null);
    setProofQr('');
    try {
      const res = await api.post('/verification/qr', { qrPayload: payloadValue });
      await applyVerificationOutcome(res.data, setResult, setProofRequest, setProofQr);
    } catch (err) {
      setError(err.message || 'Verification failed.');
    } finally {
      setVerifying(false);
    }
  }, []);

  const runCredentialIdVerification = useCallback(async (rawCredentialId, { useApprovedRequest = null } = {}) => {
    const enteredId = String(rawCredentialId || '').trim();
    if (!enteredId) {
      setError('Please enter a Credential ID to verify.');
      return;
    }
    setVerifying(true);
    setError('');
    setResult(null);
    setGeneratedQr('');
    setProofRequest(null);
    setProofQr('');
    try {
      if (useApprovedRequest && useApprovedRequest.status === 'APPROVED') {
        const res = await api.post(`/verification/requests/${useApprovedRequest.id}/verify-and-qr`, {
          credentialIdentifier: enteredId,
        });
        setActiveRequest(res.data.request);
        setResult(res.data.verification);
        setGeneratedQr(res.data.qrDataUrl || '');
        return;
      }

      const res = await api.post('/verification/proof-requests', {
        credentialIdentifier: enteredId,
      });
      if (res.data.completed) {
        const verification = res.data.result;
        setResult(verification);
        const cred = verification?.credential || {};
        const payload = JSON.stringify({
          type: 'PROCERTIFY_VERIFIED_CREDENTIAL',
          credentialIdentifier: cred.credentialIdentifier || enteredId,
          studentName: cred.studentName || '',
          rollNumber: cred.rollNumber || '',
          degree: cred.degree || '',
          branch: cred.branch || '',
          cgpa: cred.cgpa ?? null,
          institutionName: cred.institutionName || '',
          verificationStatus: verification?.verificationStatus || 'UNVERIFIED',
          verifiedAt: verification?.verifiedAt || new Date().toISOString(),
        });
        const qr = await QRCode.toDataURL(payload, {
          errorCorrectionLevel: 'M',
          scale: 6,
          margin: 4,
        });
        setGeneratedQr(qr);
      } else {
        setProofRequest(res.data.request);
        const qr = await QRCode.toDataURL(res.data.request.shortUrl, {
          errorCorrectionLevel: 'M',
          scale: 6,
          margin: 4,
        });
        setProofQr(qr);
      }
    } catch (err) {
      setError(err.message || 'Unable to verify credential.');
    } finally {
      setVerifying(false);
    }
  }, []);

  const processQrPayload = useCallback(async (rawPayload) => {
    const extracted = extractCredentialFromQr(rawPayload);
    if (extracted) {
      setActiveRequest(null);
      setDecodedQrDetails(extracted.details);
      setCredentialIdInput(extracted.credentialIdentifier);
      setTab('presentation');
      setInfoMessage(`Credential ID ${extracted.credentialIdentifier} extracted from QR code. Verifying via wallet proof request...`);
      await runCredentialIdVerification(extracted.credentialIdentifier, { useApprovedRequest: null });
      return;
    }
    setDecodedQrDetails(null);
    await executeQrVerification(rawPayload);
  }, [executeQrVerification, runCredentialIdVerification]);

  useEffect(() => {
    const idParam = searchParams.get('id');
    const requestIdParam = searchParams.get('requestId');
    if (requestIdParam) {
      setTab('presentation');
      api
        .get(`/verification/requests/${encodeURIComponent(requestIdParam)}`)
        .then((res) => {
          const req = res.data.request;
          setActiveRequest(req);
          if (idParam) {
            setCredentialIdInput(idParam);
          } else if (req?.verified_credential_identifier || req?.credential_identifier) {
            setCredentialIdInput(req.verified_credential_identifier || req.credential_identifier);
          }
        })
        .catch((err) => setError(err.message || 'Unable to load approved verification request.'));
    } else if (idParam) {
      setTab('presentation');
      setCredentialIdInput(idParam);
    }
  }, [searchParams]);

  const startCamera = async () => {
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is not supported in this browser. Upload a QR image or paste payload instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
          scanFrame();
        }
      }, 100);
    } catch (err) {
      setCameraError(`Camera permission denied or unavailable: ${err.message}`);
    }
  };

  const scanFrame = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !streamRef.current) return;
    if (video.readyState === video.HAVE_ENOUGH_DATA) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(imageData.data, imageData.width, imageData.height);
      if (code?.data) {
        setQrPayload(code.data);
        stopCamera();
        processQrPayload(code.data);
        return;
      }
    }
    rafRef.current = requestAnimationFrame(scanFrame);
  };

  const handleQrImageUpload = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setInfoMessage('');
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = async () => {
      try {
        const decoded = await decodeQrFromImage(img);
        if (decoded) {
          setQrPayload(decoded);
          await processQrPayload(decoded);
        } else {
          setError('Could not decode a valid QR code from the uploaded image.');
        }
      } catch (err) {
        setError(err.message || 'Could not decode a valid QR code from the uploaded image.');
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setError('Could not read the selected image file.');
    };
    img.src = url;
  };

  const handlePresentationSubmit = async (e) => {
    e.preventDefault();
    setInfoMessage('');
    await runCredentialIdVerification(credentialIdInput, { useApprovedRequest: activeRequest });
  };

  useEffect(() => {
    if (!proofRequest?.id || ['VALID', 'INVALID', 'EXPIRED'].includes(proofRequest.status)) return undefined;

    let active = true;
    let timer;
    const pollStatus = async () => {
      try {
        const res = await api.get(`/verification/proof-requests/${proofRequest.id}/status`);
        if (!active) return;
        const status = res.data.status;
        setProofRequest((current) => ({ ...current, ...res.data }));
        if (status === 'VALID' || status === 'INVALID') {
          const isValid = status === 'VALID' && res.data.verified === true && res.data.issuerTrusted === true;
          const verificationStatus =
            res.data.verificationStatus ||
            (isValid
              ? 'VALID'
              : res.data.issuerTrusted === false
              ? 'INVALID_UNTRUSTED_ISSUER'
              : 'INVALID_INVALID_PROOF');
          setResult({
            verificationStatus,
            signatureStatus: res.data.verified === true ? 'VALID' : 'INVALID',
            integrityStatus: res.data.integrityStatus || 'UNCHECKED',
            expirationStatus: res.data.expirationStatus || 'UNCHECKED',
            revocationStatus: res.data.revocationStatus || 'UNSUPPORTED',
            failureReason:
              res.data.failureReason ||
              (isValid
                ? null
                : res.data.issuerTrusted === false
                ? 'The presented credential was not issued by a trusted issuer.'
                : 'The presented credential proof did not verify.'),
            verifiedAt: new Date().toISOString(),
            credential: res.data.credential || null,
            steps: [
              { key: 'resolving_credential', label: 'Resolving credential', status: 'done' },
              {
                key: 'checking_issuer',
                label: 'Checking issuer identity',
                status: res.data.issuerTrusted === true ? 'done' : 'failed',
              },
              {
                key: 'validating_proof',
                label: 'Validating cryptographic proof',
                status: res.data.verified === true ? 'done' : 'failed',
              },
              {
                key: 'checking_integrity',
                label: 'Checking credential integrity',
                status: res.data.integrityStatus === 'VALID' ? 'done' : 'failed',
              },
              {
                key: 'checking_expiration',
                label: 'Checking expiration',
                status: res.data.expirationStatus === 'EXPIRED' ? 'failed' : 'done',
              },
              {
                key: 'checking_revocation',
                label: 'Checking revocation status',
                status: res.data.revocationStatus === 'REVOKED' ? 'failed' : 'unsupported',
              },
            ],
          });
          return;
        }
        if (status !== 'EXPIRED') timer = setTimeout(pollStatus, 3000);
      } catch (err) {
        if (active) setError(err.message || 'Unable to retrieve the e-IDStack proof status.');
      }
    };

    timer = setTimeout(pollStatus, 1800);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [proofRequest?.id, proofRequest?.status]);

  const steps = result?.steps || (proofRequest
    ? DEFAULT_STEPS.map((s) =>
        s.key === 'resolving_credential' ? { ...s, status: 'done' } : s
      )
    : DEFAULT_STEPS);
  const resultTone = !result
    ? null
    : result.verificationStatus === 'VALID'
    ? { bg: 'bg-[#DCF5EE] border-[#7FD8C4]', text: 'text-[#0B7A60]', title: 'Valid Credential' }
    : result.verificationStatus === 'VERIFICATION_UNAVAILABLE'
    ? { bg: 'bg-[#FFE6DF] border-[#FF6B4A]', text: 'text-[#C2401F]', title: 'Verification Unavailable' }
    : {
        bg: 'bg-[#FFE6DF] border-[#FF6B4A]',
        text: 'text-[#C2401F]',
        title:
          result.verificationStatus === 'INVALID_INVALID_PROOF'
            ? 'Invalid Proof'
            : result.verificationStatus.replace(/_/g, ' '),
      };

  return (
    <div className="space-y-[18px]">
      <PageHeader
        title="Certificate Verification"
        description="Validate issuer DID, digital signature, SHA-256 integrity, expiration, and revocation status."
      />

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {infoMessage && <AlertBanner type="success" message={infoMessage} onDismiss={() => setInfoMessage('')} />}

      {/* Method Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'qr', label: 'Scan / Upload QR Code' },
          { key: 'presentation', label: 'Verify by Credential ID' },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
              stopCamera();
              setTab(t.key);
            }}
            className={`px-4 py-2.5 rounded-[12px] text-sm font-bold transition-all duration-300 ease-[cubic-bezier(.22,.8,.24,1)] ${
              tab === t.key
                ? 'bg-[#0D3B3D] text-white shadow-card'
                : 'bg-white border border-[#D6E5E0] text-[#0D2B2C] hover:bg-[#DCF5EE]/50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-[18px] items-start">
        <div className="xl:col-span-2 card-surface p-6 space-y-5">
          {tab === 'qr' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                {!cameraActive ? (
                  <button type="button" onClick={startCamera} className="pc-btn pc-btn-coral px-4 py-2.5 text-sm">
                    Start Camera Scanner
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="pc-btn px-4 py-2.5 text-sm bg-[#FFE6DF] text-[#C2401F] border border-[#FF6B4A]/40"
                  >
                    Stop Camera
                  </button>
                )}
                <label className="pc-btn pc-btn-secondary px-4 py-2.5 text-sm cursor-pointer mb-0">
                  Upload QR Image
                  <input type="file" accept="image/*" onChange={handleQrImageUpload} className="hidden" />
                </label>
              </div>

              {cameraError && <AlertBanner type="warning" message={cameraError} />}

              {cameraActive && (
                <div className="rounded-[16px] overflow-hidden border border-[#D6E5E0] bg-[#0D2B2C] max-w-md">
                  <video ref={videoRef} className="w-full" muted playsInline />
                  <canvas ref={canvasRef} className="hidden" />
                </div>
              )}

              <div className="space-y-2">
                <label className="block">Or Paste QR Code Payload / Verification URL</label>
                <textarea
                  rows={3}
                  value={qrPayload}
                  onChange={(e) => setQrPayload(e.target.value)}
                  placeholder="Paste scanned QR JSON payload or credential ID..."
                  className="pc-input w-full px-3.5 py-2.5 font-mono"
                />
                <button
                  type="button"
                  disabled={verifying || !qrPayload.trim()}
                  onClick={() => processQrPayload(qrPayload)}
                  className="pc-btn pc-btn-coral px-5 py-2.5 text-sm disabled:opacity-60"
                >
                  {verifying ? 'Verifying...' : 'Verify QR Payload'}
                </button>
              </div>
            </div>
          )}

          {tab === 'presentation' && (
            <form onSubmit={handlePresentationSubmit} className="space-y-4">
              {activeRequest && (
                <div className="rounded-[16px] bg-[#DCF5EE]/50 border border-[#7FD8C4]/70 p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-[#0D3B3D] uppercase tracking-wider">
                      Approved Student Details
                    </p>
                    <StatusBadge value={activeRequest.status} />
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <div><span className="text-[#5F7A78] block">Student Name</span><span className="font-bold text-[#0D2B2C]">{activeRequest.student_name}</span></div>
                    <div><span className="text-[#5F7A78] block">Roll Number</span><span className="font-bold text-[#0D2B2C]">{activeRequest.roll_number}</span></div>
                    <div><span className="text-[#5F7A78] block">Degree & Branch</span><span className="font-semibold text-[#0D2B2C]">{activeRequest.degree} ({activeRequest.branch})</span></div>
                    <div><span className="text-[#5F7A78] block">CGPA</span><span className="font-semibold text-[#0D2B2C]">{activeRequest.cgpa ?? '—'}</span></div>
                    <div><span className="text-[#5F7A78] block">Graduation Year</span><span className="font-semibold text-[#0D2B2C]">{activeRequest.graduation_year || '—'}</span></div>
                    <div><span className="text-[#5F7A78] block">Institution</span><span className="font-semibold text-[#0D2B2C]">{activeRequest.institution_name || '—'}</span></div>
                  </div>
                </div>
              )}
              {!activeRequest && decodedQrDetails && (
                <div className="rounded-[16px] bg-[#DCF5EE]/50 border border-[#7FD8C4]/70 p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-[#0D3B3D] uppercase tracking-wider">
                      Details Extracted from QR Code
                    </p>
                    <StatusBadge value="ACTIVE" label="QR Decoded" />
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <div><span className="text-[#5F7A78] block">Student Name</span><span className="font-bold text-[#0D2B2C]">{decodedQrDetails.studentName || '—'}</span></div>
                    <div><span className="text-[#5F7A78] block">Roll Number</span><span className="font-bold text-[#0D2B2C]">{decodedQrDetails.rollNumber || '—'}</span></div>
                    <div><span className="text-[#5F7A78] block">Degree & Branch</span><span className="font-semibold text-[#0D2B2C]">{decodedQrDetails.degree || '—'}{decodedQrDetails.branch ? ` (${decodedQrDetails.branch})` : ''}</span></div>
                    <div><span className="text-[#5F7A78] block">CGPA</span><span className="font-semibold text-[#0D2B2C]">{decodedQrDetails.cgpa ?? '—'}</span></div>
                    <div><span className="text-[#5F7A78] block">Graduation Year</span><span className="font-semibold text-[#0D2B2C]">{decodedQrDetails.graduationYear || '—'}</span></div>
                    <div><span className="text-[#5F7A78] block">Institution</span><span className="font-semibold text-[#0D2B2C]">{decodedQrDetails.institutionName || '—'}</span></div>
                  </div>
                </div>
              )}
              <div>
                <label className="block mb-1.5">Credential Identifier</label>
                <input
                  required
                  value={credentialIdInput}
                  onChange={(e) => setCredentialIdInput(e.target.value)}
                  placeholder="e.g. CERT-2026-A1B2C3D4"
                  className="pc-input w-full px-3.5 py-2.5 font-mono"
                />
              </div>
              <button
                type="submit"
                disabled={verifying}
                className="pc-btn pc-btn-coral px-5 py-2.5 text-sm disabled:opacity-60"
              >
                {verifying ? 'Verifying Credential...' : 'Verify Credential & Generate QR'}
              </button>
            </form>
          )}

          {proofRequest && (
            <div className="flex flex-col sm:flex-row items-center gap-5 rounded-[16px] border border-[#D6E5E0] bg-white p-4">
              {proofQr && (
                <img
                  src={proofQr}
                  alt="e-IDStack wallet proof request QR"
                  className="h-40 w-40 shrink-0 rounded-[12px] border border-[#D6E5E0] p-2 bg-white"
                />
              )}
              <div className="space-y-1.5 text-sm text-center sm:text-left">
                <p className="font-bold text-[#0D2B2C]">Scan with the student's wallet</p>
                <p className="text-[#5F7A78]">
                  The result is accepted only when e-IDStack reports both a valid proof and a trusted issuer.
                </p>
                <p className="font-semibold text-[#0B7A60]">Status: {proofRequest.status}</p>
                <p className="text-xs text-[#5F7A78]">
                  Expires {new Date(proofRequest.expiresAt).toLocaleTimeString()}
                </p>
                {proofRequest.shortUrl && (
                  <a
                    href={proofRequest.shortUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-block text-xs font-bold text-[#0D3B3D] hover:underline pt-1"
                  >
                    Open Wallet Verification Link →
                  </a>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: 6-Step Progress Indicator */}
        <SectionCard title="Verification Pipeline">
          <ol className="space-y-3">
            {steps.map((s, idx) => {
              const badge =
                s.status === 'done'
                  ? 'bg-[#DCF5EE] text-[#0B7A60]'
                  : s.status === 'failed'
                  ? 'bg-[#FFE6DF] text-[#C2401F]'
                  : s.status === 'unavailable' || s.status === 'unsupported'
                  ? 'bg-[#FFE6DF] text-[#C2401F]'
                  : 'bg-[#EEF5F2] text-[#5F7A78]';
              return (
                <li key={s.key} className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#0D2B2C]">
                    {idx + 1}. {s.label}
                  </span>
                  <span className={`px-2.5 py-0.5 rounded-full font-bold uppercase ${badge}`}>{s.status}</span>
                </li>
              );
            })}
          </ol>
        </SectionCard>
      </div>

      {/* Verification Result Display */}
      {result && resultTone && (
        <div className={`animate-toast rounded-[22px] border-2 p-6 space-y-5 ${resultTone.bg}`}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-[#5F7A78]">Verification Outcome</span>
              <h3 className={`font-display text-2xl font-bold mt-0.5 ${resultTone.text}`}>{resultTone.title}</h3>
              {result.failureReason && <p className="text-sm text-[#0D2B2C] mt-1 font-medium">{result.failureReason}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {result.simulated && <StatusBadge value="SIMULATED" label="Simulated Dev Adapter" />}
              <StatusBadge value={result.verificationStatus} />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-white rounded-[16px] p-4 border border-[#D6E5E0] text-xs">
            <div>
              <span className="text-[#5F7A78] block mb-1">Digital Signature</span>
              <StatusBadge value={result.signatureStatus} />
            </div>
            <div>
              <span className="text-[#5F7A78] block mb-1">Credential Integrity</span>
              <StatusBadge value={result.integrityStatus} />
            </div>
            <div>
              <span className="text-[#5F7A78] block mb-1">Expiration Status</span>
              <StatusBadge value={result.expirationStatus} />
            </div>
            <div>
              <span className="text-[#5F7A78] block mb-1">Revocation Status</span>
              <StatusBadge value={result.revocationStatus} />
            </div>
          </div>

          {result.credential && (
            <div className="bg-white rounded-[16px] p-5 border border-[#D6E5E0] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
              <div>
                <span className="text-xs text-[#5F7A78] block">Credential ID</span>
                <span className="font-mono font-bold text-[#0D2B2C]">{result.credential.credentialIdentifier}</span>
              </div>
              <div>
                <span className="text-xs text-[#5F7A78] block">Student Name</span>
                <span className="font-bold text-[#0D2B2C]">{result.credential.studentName}</span>
              </div>
              <div>
                <span className="text-xs text-[#5F7A78] block">Institution</span>
                <span className="font-bold text-[#0D2B2C]">{result.credential.institutionName}</span>
              </div>
              <div>
                <span className="text-xs text-[#5F7A78] block">Degree & Branch</span>
                <span className="text-[#0D2B2C]">
                  {result.credential.degree} — {result.credential.branch}
                </span>
              </div>
              <div>
                <span className="text-xs text-[#5F7A78] block">Issued / Expires (UTC)</span>
                <span className="text-[#0D2B2C]">
                  {result.credential.issuedAt ? new Date(result.credential.issuedAt).toLocaleDateString() : '—'} /{' '}
                  {result.credential.expiresAt ? new Date(result.credential.expiresAt).toLocaleDateString() : 'None'}
                </span>
              </div>
              <div>
                <span className="text-xs text-[#5F7A78] block">Verification Timestamp</span>
                <span className="text-[#0D2B2C]">{new Date(result.verifiedAt).toLocaleString()}</span>
              </div>
              <div className="sm:col-span-2 lg:col-span-3 font-mono text-xs text-[#5F7A78] break-all pt-2 border-t border-[#D6E5E0]">
                Issuer DID: {result.credential.issuerDid} • Schema: {result.credential.schemaReference}
              </div>
            </div>
          )}

          {generatedQr && (
            <div className="bg-white rounded-[16px] p-5 border border-[#D6E5E0] flex flex-col sm:flex-row items-center gap-5">
              <img
                src={generatedQr}
                alt="Generated QR code from student details"
                className="w-40 h-40 border border-[#D6E5E0] rounded-[14px] p-2 bg-white shrink-0"
              />
              <div className="space-y-2 text-sm text-center sm:text-left">
                <p className="font-display font-bold text-[#0D2B2C]">
                  QR Code Generated from Student Details
                </p>
                <p className="text-xs text-[#5F7A78]">
                  Contains the verified Credential ID and student academic details. Can be downloaded or scanned using
                  the Verifier QR scanner.
                </p>
                <a
                  href={generatedQr}
                  download={`verified-${result.credential?.credentialIdentifier || credentialIdInput || 'credential'}-qr.png`}
                  className="pc-btn pc-btn-coral inline-flex items-center px-4 py-2 text-xs"
                >
                  Download QR Code
                </a>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
