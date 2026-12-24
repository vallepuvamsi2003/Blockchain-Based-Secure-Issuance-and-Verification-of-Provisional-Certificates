import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../services/api';
import { CertificatePreview } from '../../components/certificates/CertificatePreview';
import { AlertBanner } from '../../components/common/Toast';
import { Modal } from '../../components/common/Modal';
import { PageHeader } from '../../components/common/DashboardPrimitives';
import { useAuth } from '../../context/AuthContext';

const DEFAULT_CONFIG = {
  certificateTitle: 'Provisional Degree Certificate',
  institutionName: 'Narayana Engineering College',
  institutionSubtitle: '',
  institutionAddress: 'Narayana Avenue, AK Nagar, Muthukur Road, SPSR Nellore, Andhra Pradesh - 524004',
  institutionLogo: '',
  signatureImage: '',
  sealImage: '',
  issuerName: '',
  issuerDesignation: 'Controller of Examinations',
  signatureLabel: 'Controller of Examinations',
  validityMonths: 12,
  description:
    'This is to certify that the above-named candidate has fulfilled all academic requirements prescribed by the Senate for the award of the degree pending official convocation.',
  closingText:
    "The certificate is issued subject to the institution's records and is verifiable using the associated digital credential.",
  accentColor: '#0D3B3D',
  fields: [
    'studentName',
    'rollNumber',
    'registrationNumber',
    'degree',
    'branch',
    'academicYear',
    'graduationYear',
    'cgpa',
    'issuanceDate',
    'validityPeriod',
    'aadhaarLastFour',
  ],
};

const FIELD_OPTIONS = [
  ['rollNumber', 'Hall Ticket No.'],
  ['registrationNumber', 'Registration Number'],
  ['degree', 'Degree'],
  ['branch', 'Specialization'],
  ['academicYear', 'Academic Year'],
  ['graduationYear', 'Year of Completion'],
  ['cgpa', 'Final CGPA'],
  ['issueDate', 'Date of Issue'],
  ['validityPeriod', 'Validity'],
  ['aadhaarLastFour', 'Aadhaar Last 4 Digits'],
];

export function TemplateEditorPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const { user } = useAuth();

  const [templateName, setTemplateName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [config, setConfig] = useState({ ...DEFAULT_CONFIG, issuerName: user?.fullName || '' });
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    if (!isEdit) return;
    api
      .get(`/templates/${id}`)
      .then((res) => {
        const t = res.data.template;
        setTemplateName(t.template_name || '');
        setDescription(t.description || '');
        setStatus(t.status || 'ACTIVE');
        const loadedCfg = { ...(t.template_configuration || {}) };
        delete loadedCfg.templateBackground;
        delete loadedCfg.layoutMode;
        setConfig({
          ...DEFAULT_CONFIG,
          ...loadedCfg,
        });
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [id, isEdit]);

  useEffect(() => {
    if (isEdit) return;
    api.get('/users/institution')
      .then((res) => {
        const institution = res.data.institution;
        if (!institution) return;
        setConfig((current) => ({
          ...current,
          institutionName: current.institutionName || institution.institution_name || '',
          institutionAddress: current.institutionAddress || institution.address || '',
        }));
      })
      .catch((err) => setError(err.message || 'Unable to load institution details.'));
  }, [isEdit]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = {
        templateName,
        description,
        status,
        templateConfiguration: {
          ...config,
          validityMonths: Number(config.validityMonths),
        },
      };
      if (isEdit) {
        await api.put(`/templates/${id}`, payload);
      } else {
        await api.post('/templates', payload);
      }
      navigate('/issuer/templates');
    } catch (err) {
      setError(err.message || 'Unable to save template.');
    } finally {
      setSaving(false);
    }
  };

  const handleAssetUpload = (event, key) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      setError('Upload a PNG or JPEG image.');
      event.target.value = '';
      return;
    }
    if (file.size > 120 * 1024) {
      setError('Each image must be 120 KB or smaller.');
      event.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        setError('Unable to read the selected image.');
        return;
      }
      setConfig((current) => ({ ...current, [key]: reader.result }));
      setError('');
    };
    reader.onerror = () => setError('Unable to read the selected image.');
    reader.readAsDataURL(file);
    event.target.value = '';
  };

  const assetFields = [
    { key: 'institutionLogo', label: 'Institution Logo' },
    { key: 'signatureImage', label: 'Authorized Signature' },
    { key: 'sealImage', label: 'Institution Seal' },
  ];

  if (loading) {
    return <div className="card-surface p-8 text-sm text-[#5F7A78]">Loading template editor...</div>;
  }

  return (
    <div className="space-y-[18px]">
      <PageHeader
        title={isEdit ? 'Edit Certificate Template' : 'Create Certificate Template'}
        description="Configure academic fields, branding, and logos on the left while inspecting the live certificate preview on the right."
      />

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}

      <form onSubmit={handleSubmit} className="grid grid-cols-1 xl:grid-cols-2 gap-[18px] items-start">
        <div className="card-surface p-6 space-y-5">
          <div className="space-y-4">
            <h3 className="font-display text-[17px] font-bold text-[#0D2B2C] border-b border-[#D6E5E0] pb-2">
              Template Configuration
            </h3>
            <div>
              <label className="block mb-1.5">Template Name</label>
              <input
                required
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                placeholder="e.g. B.Tech Provisional Degree Certificate"
                className="pc-input w-full px-3.5 py-2"
              />
            </div>
            <div>
              <label className="block mb-1.5">Template Description</label>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Internal description for examination cell staff"
                className="pc-input w-full px-3.5 py-2"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block mb-1.5">Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  className="pc-input w-full px-3.5 py-2"
                >
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="DRAFT">DRAFT</option>
                </select>
              </div>
              <div>
                <label className="block mb-1.5">Validity Period (Months)</label>
                <input
                  type="number"
                  min="0"
                  max="120"
                  value={config.validityMonths}
                  onChange={(e) => setConfig({ ...config, validityMonths: e.target.value })}
                  className="pc-input w-full px-3.5 py-2"
                />
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <h3 className="font-display text-[17px] font-bold text-[#0D2B2C] border-b border-[#D6E5E0] pb-2">
              Branding & Institutional Details
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block mb-1.5">Institution Name</label>
                <input
                  required
                  value={config.institutionName}
                  onChange={(e) => setConfig({ ...config, institutionName: e.target.value })}
                  className="pc-input w-full px-3.5 py-2"
                />
              </div>
              <div>
                <label className="block mb-1.5">Accent Color</label>
                <input
                  type="color"
                  value={config.accentColor}
                  onChange={(e) => setConfig({ ...config, accentColor: e.target.value })}
                  className="pc-input w-full h-10 p-1"
                />
              </div>
            </div>
            <div>
              <label className="block mb-1.5">Signature Label</label>
              <input
                value={config.signatureLabel || ''}
                onChange={(e) => setConfig({ ...config, signatureLabel: e.target.value })}
                className="pc-input w-full px-3.5 py-2"
              />
            </div>
            <div>
              <label className="block mb-1.5">Institution Subtitle</label>
              <input
                value={config.institutionSubtitle || ''}
                onChange={(e) => setConfig({ ...config, institutionSubtitle: e.target.value })}
                placeholder="Optional department or affiliation"
                className="pc-input w-full px-3.5 py-2"
              />
            </div>
            <div>
              <label className="block mb-1.5">Institution Address</label>
              <input
                value={config.institutionAddress}
                onChange={(e) => setConfig({ ...config, institutionAddress: e.target.value })}
                className="pc-input w-full px-3.5 py-2"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {assetFields.map(({ key, label }) => (
                <div key={key} className="rounded-xl border border-[#D6E5E0] p-3 space-y-2">
                  <label className="block text-xs font-semibold">{label}</label>
                  <input
                    type="file"
                    accept="image/png,image/jpeg"
                    onChange={(event) => handleAssetUpload(event, key)}
                    className="block w-full text-xs text-[#5F7A78] file:mr-2 file:rounded-md file:border-0 file:bg-[#EEF5F2] file:px-2 file:py-1 file:text-xs"
                  />
                  {config[key] && (
                    <div className="flex items-center justify-between gap-2">
                      <img src={config[key]} alt={label} className="h-10 max-w-24 object-contain" />
                      <button
                        type="button"
                        onClick={() => setConfig({ ...config, [key]: '' })}
                        className="text-xs font-semibold text-[#C2401F] hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
            <p className="text-xs text-[#5F7A78]">PNG/JPEG only; each image is limited to 120 KB.</p>
          </div>

          <div className="space-y-4">
            <h3 className="font-display text-[17px] font-bold text-[#0D2B2C] border-b border-[#D6E5E0] pb-2">
              Certificate Content & Signatory
            </h3>
            <div>
              <label className="block mb-1.5">Certificate Title</label>
              <input
                required
                value={config.certificateTitle}
                onChange={(e) => setConfig({ ...config, certificateTitle: e.target.value })}
                className="pc-input w-full px-3.5 py-2"
              />
            </div>
            <div>
              <label className="block mb-1.5">Certificate Declaration Text</label>
              <textarea
                rows={3}
                required
                value={config.description}
                onChange={(e) => setConfig({ ...config, description: e.target.value })}
                className="pc-input w-full px-3.5 py-2"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block mb-1.5">Issuer Name</label>
                <input
                  required
                  value={config.issuerName}
                  onChange={(e) => setConfig({ ...config, issuerName: e.target.value })}
                  className="pc-input w-full px-3.5 py-2"
                />
              </div>
              <div>
                <label className="block mb-1.5">Issuer Designation</label>
                <input
                  required
                  value={config.issuerDesignation}
                  onChange={(e) => setConfig({ ...config, issuerDesignation: e.target.value })}
                  className="pc-input w-full px-3.5 py-2"
                />
              </div>
            </div>
            <div>
              <label className="block mb-1.5">Certificate Closing Text</label>
              <textarea
                rows={2}
                value={config.closingText || ''}
                onChange={(e) => setConfig({ ...config, closingText: e.target.value })}
                className="pc-input w-full px-3.5 py-2"
              />
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="font-display text-[17px] font-bold text-[#0D2B2C] border-b border-[#D6E5E0] pb-2">
              Fields Shown on Certificate
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {FIELD_OPTIONS.map(([key, label]) => {
                const checked = config.fields?.includes(key) ?? true;
                return (
                  <label key={key} className="flex items-center gap-2 text-sm text-[#0D2B2C]">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(event) => {
                        const fields = config.fields || DEFAULT_CONFIG.fields;
                        setConfig({
                          ...config,
                          fields: event.target.checked
                            ? [...new Set([...fields, key])]
                            : fields.filter((field) => field !== key),
                        });
                      }}
                    />
                    {label}
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="pc-btn pc-btn-coral px-5 py-2.5 text-sm disabled:opacity-60"
            >
              {saving ? 'Saving...' : isEdit ? 'Save Changes' : 'Save Template'}
            </button>
            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              className="pc-btn pc-btn-secondary px-4 py-2.5 text-sm"
            >
              Preview
            </button>
            <button
              type="button"
              onClick={() => navigate('/issuer/templates')}
              className="px-4 py-2.5 text-sm font-semibold text-[#5F7A78] hover:text-[#0D2B2C]"
            >
              Cancel
            </button>
          </div>
        </div>

        {/* Right: Live Certificate Preview */}
        <div className="space-y-3 xl:sticky xl:top-24">
          <div className="flex items-center justify-between px-1">
            <span className="font-display text-sm font-bold text-[#0D2B2C]">Live Certificate Preview</span>
            <span className="text-xs text-[#5F7A78]">Sample Student Data</span>
          </div>
          <CertificatePreview config={config} />
        </div>
      </form>

      <Modal open={previewOpen} onClose={() => setPreviewOpen(false)} title="Full Certificate Preview" maxWidth="max-w-3xl">
        <CertificatePreview config={config} />
      </Modal>
    </div>
  );
}
