import React, { useState, useCallback, useEffect, useRef } from 'react';
import { useDropzone } from 'react-dropzone';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import api from '../services/api';
import BackButton from '../components/BackButton';
import { WhyList, WhyLine } from '../components/ScanUI';
import { mediaReasons } from '../utils/resultReasons';
import InfoSection from '../components/InfoSection';
import VerificationStack from '../components/VerificationStack';
import { takePendingUpload } from '../utils/pendingUpload';

// ===== Wizard steps =====
const STEP = { TYPE: 0, UPLOAD: 1, SCANNING: 2, RESULT: 3 };

// ===== Media type options =====
const MEDIA_TYPES = [
  {
    id: 'image',
    label: 'Image',
    icon: '🖼️',
    desc: 'Photos, screenshots, generated art',
    accepts: {
      'image/jpeg': ['.jpg', '.jpeg'],
      'image/png': ['.png'],
      'image/webp': ['.webp'],
    },
    endpoint: '/detect/image',
    modelNote: 'Sightengine + Sentinel model (v3)',
    stages: [
      'Hashing file (SHA-256)',
      'Checking for face swaps',
      'Checking for AI generators',
      'Running Sentinel model (v3)',
      'Combining results',
      'Generating case ID',
    ],
  },
  {
    id: 'video',
    label: 'Video',
    icon: '🎬',
    desc: 'MP4, MOV, WebM clips',
    accepts: {
      'video/mp4': ['.mp4'],
      'video/quicktime': ['.mov'],
      'video/webm': ['.webm'],
      'video/x-msvideo': ['.avi'],
    },
    endpoint: '/detect/video',
    modelNote: 'Frame-by-frame · Sightengine + Sentinel model',
    stages: [
      'Extracting frames (FFmpeg)',
      'Running Sentinel model per frame',
      'Checking frames for face swaps',
      'Checking frames for AI generators',
      'Extracting audio track',
      'Zooming in on the face and hands: twitching, flicker, lip-sync',
      'Building timeline',
    ],
  },
];

const ALL_ACCEPTS = { ...MEDIA_TYPES[0].accepts, ...MEDIA_TYPES[1].accepts };
const ACCEPTED_MIME = Object.keys(ALL_ACCEPTS);
const isVideoFile = (f) =>
  (f.type || '').startsWith('video/') || /\.(mp4|mov|webm|avi)$/i.test(f.name || '');
const isAcceptedFile = (f) =>
  ACCEPTED_MIME.includes(f.type) || /\.(jpe?g|png|webp|mp4|mov|webm|avi)$/i.test(f.name || '');

export default function DeepfakePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [step, setStep] = useState(STEP.UPLOAD);
  const [mediaType, setMediaType] = useState(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [activeStage, setActiveStage] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const abortRef = useRef(null);

  // ===== Autostart from query params =====
  useEffect(() => {
    const autostart = searchParams.get('autostart') === 'true';
    const typeParam = searchParams.get('type');

    if (!autostart) return;

    if (typeParam === 'image' || typeParam === 'video') {
      const t = MEDIA_TYPES.find((m) => m.id === typeParam);
      if (t) {
        setMediaType(t);
        setStep(STEP.UPLOAD);
        return;
      }
    }
    setStep(STEP.UPLOAD);
  }, [searchParams]);

  // Cleanup
  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
      if (abortRef.current) abortRef.current.abort();
    };
  }, [preview]);

  // ===== Step 1: drop =====
  const onDrop = useCallback((accepted) => {
    if (!accepted.length) return;
    const f = accepted[0];
    setMediaType(MEDIA_TYPES.find((m) => m.id === (isVideoFile(f) ? 'video' : 'image')));
    setStep(STEP.UPLOAD);
    setFile(f);
    setError('');
    setResult(null);
    setPreview(URL.createObjectURL(f));
  }, []);

  const { getRootProps, getInputProps, isDragActive, open: openFilePicker } = useDropzone({
    onDrop,
    accept: ALL_ACCEPTS,
    noClick: Boolean(file),
    noKeyboard: true,
    maxFiles: 1,
    maxSize: 100 * 1024 * 1024,
    onDropRejected: (rejections) => {
      setError(rejections[0]?.errors?.[0]?.message || 'File rejected. Check type and size.');
    },
  });

  // ===== Paste with Ctrl+V (type or upload step) =====
  useEffect(() => {
    if (step !== STEP.TYPE && step !== STEP.UPLOAD) return undefined;
    const onPaste = (e) => {
      const f = e.clipboardData?.files?.[0];
      if (!f) return;
      e.preventDefault();
      if (!isAcceptedFile(f)) {
        setError('Only images (JPG, PNG, WebP) or videos (MP4, MOV, WebM, AVI) can be pasted.');
        return;
      }
      if (f.size > 100 * 1024 * 1024) {
        setError('File is larger than 100 MB.');
        return;
      }
      onDrop([f]);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [step, onDrop]);

  // ===== "Paste" button (reads an image from the clipboard) =====
  const pasteFromClipboard = async () => {
    try {
      if (!navigator.clipboard?.read) throw new Error('unsupported');
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find((t) => ACCEPTED_MIME.includes(t));
        if (type) {
          const blob = await item.getType(type);
          onDrop([new File([blob], `pasted-image.${type.split('/')[1]}`, { type })]);
          return;
        }
      }
      setError('No image found on the clipboard. Copy an image first, or press Ctrl+V.');
    } catch {
      setError('Your browser blocked clipboard access. Press Ctrl+V instead.');
    }
  };

  // ===== Step 1 → 2 → 3 =====
  const handleScan = async () => {
    if (!file || !mediaType) {
      setError('No file selected.');
      return;
    }
    setError('');
    setResult(null);
    setStep(STEP.SCANNING);
    setActiveStage(0);

    const stageCount = mediaType.stages.length;
    const stageDuration = mediaType.id === 'video' ? 4000 : 500;
    const stageTimer = setInterval(() => {
      setActiveStage((s) => Math.min(s + 1, stageCount - 1));
    }, stageDuration);

    const formData = new FormData();
    formData.append('file', file);

    try {
      const res = await api.post(mediaType.endpoint, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 600000, // 10 minutes — video pipeline is CPU-heavy
      });
      clearInterval(stageTimer);
      setActiveStage(stageCount);
      setTimeout(() => {
        setResult(res.data);
        setStep(STEP.RESULT);
      }, 400);
    } catch (err) {
      clearInterval(stageTimer);
      const msg =
        err.response?.data?.message ||
        err.response?.data?.error ||
        err.message ||
        'Analysis could not be completed.';
      setError(msg);
      setStep(STEP.UPLOAD);
    }
  };

  // ===== Enter or Space starts the analysis once a file is chosen =====
  useEffect(() => {
    if (!(file && mediaType && step === STEP.UPLOAD)) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      // Leave keys alone while typing in a field or when a button/link has focus
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName))) return;
      e.preventDefault();
      handleScan();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, mediaType, step]);

  // ===== File handed over from the home page Quick Scan =====
  useEffect(() => {
    const f = takePendingUpload();
    if (f && isAcceptedFile(f)) onDrop([f]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ===== Reset =====
  const resetToType = () => {
    if (preview) URL.revokeObjectURL(preview);
    setFile(null);
    setPreview(null);
    setMediaType(null);
    setResult(null);
    setError('');
    setActiveStage(0);
    setStep(STEP.UPLOAD);
  };

  const effectiveStep = step === STEP.TYPE ? STEP.UPLOAD : step;

  return (
    <div style={{ padding: '48px 0' }}>
      <div style={{ maxWidth: '1000px', margin: '0 auto', padding: '0 24px' }}>
        <BackButton />

        <h1
          style={{
            color: 'var(--text-primary)',
            fontSize: '32px',
            fontWeight: 700,
            marginBottom: '12px',
            textAlign: 'center',
            letterSpacing: '-0.02em',
          }}
        >
          Deepfake Detection
        </h1>
        <p
          style={{
            color: 'var(--text-secondary)',
            textAlign: 'center',
            marginBottom: '40px',
            fontSize: '15px',
            maxWidth: '640px',
            margin: '0 auto 40px',
          }}
        >
          Analyze images and videos for face swaps and AI-generated content, using Sightengine's detector together with Sentinel's own trained model.
        </p>

        <StepIndicator step={effectiveStep - 1} />

        {error && (
          <div
            style={{
              padding: '14px 18px',
              background: 'rgba(239, 68, 68, 0.12)',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              borderRadius: '10px',
              color: '#fca5a5',
              marginBottom: '20px',
              fontSize: '14px',
            }}
          >
            {error}
          </div>
        )}

        <AnimatePresence mode="wait">
          <motion.div
            key={effectiveStep}
            initial={{ opacity: 0, x: 40 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -40 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          >
            {effectiveStep === STEP.UPLOAD && (
              <UploadStep
                mediaType={mediaType}
                file={file}
                preview={preview}
                isDragActive={isDragActive}
                getRootProps={getRootProps}
                getInputProps={getInputProps}
                onBrowse={openFilePicker}
                onPasteClick={pasteFromClipboard}
                onScan={handleScan}
                onClear={resetToType}
              />
            )}

            {effectiveStep === STEP.SCANNING && mediaType && (
              <ScanningStep mediaType={mediaType} activeStage={activeStage} />
            )}

            {effectiveStep === STEP.RESULT && result && mediaType && (
              <ResultStep
                result={result}
                mediaType={mediaType}
                preview={preview}
                onReset={resetToType}
                onHistory={() => navigate('/history')}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      <InfoSection
        title="Understanding Deepfakes"
        subtitle="What they are, why they matter, and how modern detection works"
        cards={[
          { icon: 'face', title: 'What Are Deepfakes?', desc: 'Deepfakes are media where a person\'s face, voice, or actions are replaced or manipulated using AI. Modern generators such as GANs and diffusion models can make content that is very hard to tell from real footage.' },
          { icon: 'alert', title: 'Why This Matters', desc: 'Deepfakes have been used for CEO fraud (a US$25 million case in Hong Kong in 2024), revenge media, election misinformation, and impersonation of public figures. In the UAE, altering someone\'s photos or recordings to harm them can be a crime under Federal Decree-Law No. 34 of 2021.' },
          { icon: 'scan', title: 'How We Detect Them', desc: 'Each file is checked by Sightengine, a commercial detector for face swaps and AI generators, and by Sentinel\'s own Vision Transformer, trained on deepfake video frames and real/fake face images.' },
          { icon: 'video', title: 'Video Analysis', desc: 'For video, we take 20 to 48 frames across the whole clip and score each one. The timeline graph shows where the video looks manipulated, and the verdict is based on its most suspicious moments. The voice and the way the face moves are checked too.' },
          { icon: 'lock', title: 'Privacy Protected', desc: 'Your files are hashed with SHA-256 and kept encrypted for 30 days, so only you can view them again, then deleted. To check them, the image (or 10 to 18 moments of a video) is sent to Sightengine\'s detection service, or to Reality Defender as a backup.' },
          { icon: 'scale', title: 'Legal Framework', desc: 'Results are probabilistic assessments, not legal determinations. For formal reporting, consult official UAE authorities under Federal Decree-Law No. 34 of 2021.' },
        ]}
        tips={[
          'Verify the original source — where did this file come from?',
          'Check for unnatural lighting, inconsistent shadows, or mismatched reflections.',
          'Look for strange edges around the face, hair, or teeth.',
          'Listen for audio-visual mismatches — lip movements out of sync.',
          'Cross-reference with a reverse image search on Google or TinEye.',
          'When in doubt, contact the person through a known channel to confirm.',
        ]}
        faqs={[
          { q: 'How accurate is the detection?', a: 'No detector is perfect. In our own tests, Sentinel\'s model was right on 95% of 40 unseen videos and 92.5% of 200 unseen images, but it is weaker on new face-swap apps. So results also use Sightengine\'s commercial detector, with Reality Defender as a backup. If they cannot be used, the score comes from Sentinel\'s own checks only and is less certain. Treat a result as a strong hint, not proof; "Uncertain" means manual checking is needed.' },
          { q: 'What file formats are supported?', a: 'Images: JPG, PNG, WebP. Videos: MP4, MOV, WebM, AVI. Maximum file size is 100 MB.' },
          { q: 'How long does analysis take?', a: 'Images typically complete in a few seconds. Videos usually take about 30-90 seconds, and longer for long clips.' },
          { q: 'Is my uploaded content stored?', a: 'Your file is kept privately with your case for 30 days so you can view it again in Case history, then deleted automatically (or straight away if you delete the case). Only you can open it: not other users and not admins. During analysis the image, or 10 to 18 moments of a video, is sent to Sightengine (or Reality Defender as a backup) to be checked.' },
          { q: 'Can I download a forensic report?', a: 'Yes. Every scan generates a case ID. Go to History, click Report, and download a Word document that includes the SHA-256 file hash.' },
          { q: 'What if the verdict is inconclusive?', a: 'Inconclusive means the model detected signals but with low confidence. We recommend manual review and cross-verification via other sources.' },
        ]}
      />
    </div>
  );
}

// ============================================================
// STEP INDICATOR
// ============================================================
function StepIndicator({ step }) {
  const labels = ['Upload', 'Analyse', 'Result'];
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '32px' }}>
      {labels.map((label, i) => {
        const isActive = i === step;
        const isDone = i < step;
        return (
          <React.Fragment key={label}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div
                style={{
                  width: '24px',
                  height: '24px',
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '11px',
                  fontWeight: 800,
                  fontFamily: 'monospace',
                  background: isDone ? 'var(--success, #10b981)' : isActive ? 'var(--accent)' : 'var(--input-bg, var(--bg-input))',
                  color: isDone || isActive ? '#fff' : 'var(--text-muted)',
                  border: isActive ? '1px solid var(--accent)' : '1px solid var(--border)',
                  boxShadow: isActive ? '0 0 12px var(--accent-glow)' : 'none',
                  transition: 'all 0.25s ease',
                  flexShrink: 0,
                }}
              >
                {isDone ? '✓' : i + 1}
              </div>
              <span
                style={{
                  fontSize: '11px',
                  letterSpacing: '0.6px',
                  textTransform: 'uppercase',
                  fontWeight: 700,
                  color: isActive ? 'var(--accent)' : 'var(--text-muted)',
                  whiteSpace: 'nowrap',
                }}
              >
                {label}
              </span>
            </div>
            {i < labels.length - 1 && (
              <div
                style={{
                  flex: 1,
                  height: '1px',
                  background: isDone ? 'var(--success, #10b981)' : 'var(--border)',
                  transition: 'background 0.3s ease',
                  minWidth: '20px',
                }}
              />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}

// ============================================================
// STEP 1 — UPLOAD (drop, browse, or paste with Ctrl+V)
// ============================================================
const GENERATOR_CHIPS = ['Midjourney', 'GPT', 'DALL-E', 'Nano Banana', 'Flux', 'Seedream', 'Stable Diffusion', 'Kling', 'Firefly', 'StyleGAN'];

function UploadStep({
  mediaType,
  file,
  preview,
  isDragActive,
  getRootProps,
  getInputProps,
  onBrowse,
  onPasteClick,
  onScan,
  onClear,
}) {
  return (
    <div>
      <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap', alignItems: 'stretch', marginBottom: '20px' }}>
        {/* ---------- drop zone ---------- */}
        <div
          {...getRootProps()}
          className="glass-panel"
          style={{
            flex: '1.6 1 380px',
            padding: '14px',
            cursor: file ? 'default' : 'pointer',
          }}
        >
          <input {...getInputProps()} />
          <div
            style={{
              height: '100%',
              minHeight: '240px',
              border: `2px dashed ${isDragActive ? 'var(--accent)' : 'var(--border-strong, var(--border))'}`,
              borderRadius: '16px',
              padding: '22px 20px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              textAlign: 'center',
              background: isDragActive
                ? 'var(--accent-subtle)'
                : 'radial-gradient(circle at 50% 25%, var(--accent-subtle), transparent 65%)',
              transition: 'all 0.25s ease',
            }}
          >
            {!file ? (
              <>
                <div
                  style={{
                    width: '60px',
                    height: '60px',
                    borderRadius: '50%',
                    background: 'var(--bg-elevated, var(--bg-input))',
                    boxShadow: 'var(--shadow-md)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: '14px',
                    color: 'var(--accent)',
                  }}
                >
                  <UploadIcon size={26} />
                </div>
                <div style={{ color: 'var(--text-primary)', fontSize: '19px', fontWeight: 700, marginBottom: '12px' }}>
                  {isDragActive ? 'Release to upload' : 'Drop an image or video here'}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', width: '100%', maxWidth: '420px', marginBottom: '12px' }}>
                  <div style={{ flex: 1, height: '1px', background: 'var(--border)' }} />
                  <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>or</span>
                  <div style={{ flex: 1, height: '1px', background: 'var(--border)' }} />
                </div>

                <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center', marginBottom: '12px' }}>
                  <ActionTile
                    icon={<UploadIcon size={18} />}
                    title="Upload file"
                    sub="Browse your files"
                    onClick={(e) => {
                      e.stopPropagation();
                      onBrowse();
                    }}
                  />
                  <ActionTile
                    icon={<ClipboardIcon size={18} />}
                    title="Paste"
                    sub={
                      <>
                        or press <Kbd>Ctrl+V</Kbd>
                      </>
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      onPasteClick();
                    }}
                  />
                </div>

                <div style={{ color: 'var(--text-muted)', fontSize: '12px' }}>
                  <strong style={{ color: 'var(--text-secondary)' }}>Images</strong> JPG, PNG, WebP ·{' '}
                  <strong style={{ color: 'var(--text-secondary)' }}>Videos</strong> MP4, MOV, WebM, AVI · up to 100 MB
                </div>
              </>
            ) : (
              <div style={{ width: '100%' }}>
                {mediaType?.id === 'image' && preview && (
                  <img
                    src={preview}
                    alt="preview"
                    style={{ maxWidth: '100%', maxHeight: '320px', borderRadius: '12px', boxShadow: 'var(--shadow-md)' }}
                  />
                )}
                {mediaType?.id === 'video' && preview && (
                  <video
                    src={preview}
                    controls
                    muted
                    onClick={(e) => e.stopPropagation()}
                    style={{ maxWidth: '100%', maxHeight: '320px', borderRadius: '12px', boxShadow: 'var(--shadow-md)' }}
                  />
                )}
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '16px', textAlign: 'left' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        color: 'var(--text-primary)',
                        fontSize: '13px',
                        fontWeight: 700,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {file.name}
                    </div>
                    <div style={{ color: 'var(--text-muted)', fontSize: '11px', fontFamily: 'monospace', marginTop: '4px' }}>
                      {(file.size / 1024 / 1024).toFixed(2)} MB · {file.type || 'unknown'}
                    </div>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onClear();
                    }}
                    style={{
                      background: 'transparent',
                      border: '1px solid var(--border)',
                      color: 'var(--text-secondary)',
                      width: '32px',
                      height: '32px',
                      borderRadius: '50%',
                      cursor: 'pointer',
                      fontSize: '14px',
                      flexShrink: 0,
                    }}
                    aria-label="Remove file"
                  >
                    ✕
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ---------- what gets checked ---------- */}
        <div className="glass-panel" style={{ flex: '1 1 280px', padding: '20px 22px' }}>
          <div
            style={{
              color: 'var(--accent)',
              fontSize: '12px',
              fontWeight: 700,
              letterSpacing: '1.4px',
              textTransform: 'uppercase',
              marginBottom: '14px',
            }}
          >
            What gets checked
          </div>
          <CheckItem icon={<SparkleIcon />} title="AI-generated content" desc="Images created with diffusion models or GANs" />
          <CheckItem icon={<PersonIcon />} title="Deepfakes" desc="Face swaps and face manipulations in images and videos" />
          <CheckItem icon={<TrendIcon />} title="Videos, frame by frame" desc="See how the scores change along the video" />
          <div style={{ borderTop: '1px solid var(--border)', margin: '12px 0 10px' }} />
          <div style={{ color: 'var(--text-muted)', fontSize: '12px', marginBottom: '10px' }}>Spots AI-generated images from tools such as</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {GENERATOR_CHIPS.map((g) => (
              <span
                key={g}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: '999px',
                  padding: '4px 10px',
                  fontSize: '11px',
                  fontWeight: 600,
                  color: 'var(--text-secondary)',
                }}
              >
                {g}
              </span>
            ))}
            <span style={{ border: '1px solid var(--border)', borderRadius: '999px', padding: '4px 10px', fontSize: '11px', color: 'var(--text-muted)' }}>
              and more
            </span>
          </div>
        </div>
      </div>

      {file && (
        <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', marginBottom: '24px' }}>
          <button className="btn-primary" onClick={onScan} style={{ minWidth: '180px' }}>
            Run Analysis
          </button>
        </div>
      )}
    </div>
  );
}

function ActionTile({ icon, title, sub, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        padding: '10px 16px',
        minWidth: '180px',
        background: 'var(--bg-elevated, var(--bg-input))',
        border: '1px solid var(--border)',
        borderRadius: '12px',
        cursor: 'pointer',
        textAlign: 'left',
        fontFamily: 'inherit',
        transition: 'border-color 0.2s ease, box-shadow 0.2s ease',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.borderColor = 'var(--accent)';
        e.currentTarget.style.boxShadow = '0 4px 18px var(--accent-glow)';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.borderColor = 'var(--border)';
        e.currentTarget.style.boxShadow = 'none';
      }}
    >
      <span
        style={{
          width: '32px',
          height: '32px',
          borderRadius: '10px',
          background: 'var(--accent-subtle)',
          color: 'var(--accent)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        {icon}
      </span>
      <span>
        <span style={{ display: 'block', color: 'var(--text-primary)', fontWeight: 700, fontSize: '14px' }}>{title}</span>
        <span style={{ display: 'block', color: 'var(--text-muted)', fontSize: '12px', marginTop: '2px' }}>{sub}</span>
      </span>
    </button>
  );
}

function CheckItem({ icon, title, desc }) {
  return (
    <div style={{ display: 'flex', gap: '12px', marginBottom: '12px' }}>
      <span
        style={{
          width: '34px',
          height: '34px',
          borderRadius: '10px',
          background: 'var(--accent-subtle)',
          color: 'var(--accent)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        {icon}
      </span>
      <div>
        <div style={{ color: 'var(--text-primary)', fontWeight: 700, fontSize: '14px' }}>{title}</div>
        <div style={{ color: 'var(--text-secondary)', fontSize: '13px', marginTop: '3px', lineHeight: 1.45 }}>{desc}</div>
      </div>
    </div>
  );
}

function Kbd({ children }) {
  return (
    <span
      style={{
        border: '1px solid var(--border)',
        borderRadius: '4px',
        padding: '0 5px',
        fontSize: '11px',
        fontFamily: 'monospace',
        color: 'var(--text-secondary)',
      }}
    >
      {children}
    </span>
  );
}

const svgProps = (size) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
});
function UploadIcon({ size = 20 }) {
  return (
    <svg {...svgProps(size)}>
      <path d="M12 15V3" />
      <path d="M7 8l5-5 5 5" />
      <path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
    </svg>
  );
}
function ClipboardIcon({ size = 20 }) {
  return (
    <svg {...svgProps(size)}>
      <rect x="8" y="2" width="8" height="4" rx="1" />
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
    </svg>
  );
}
function SparkleIcon({ size = 20 }) {
  return (
    <svg {...svgProps(size)}>
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
      <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
    </svg>
  );
}
function PersonIcon({ size = 20 }) {
  return (
    <svg {...svgProps(size)}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 4-6 8-6s8 2 8 6" />
    </svg>
  );
}
function TrendIcon({ size = 20 }) {
  return (
    <svg {...svgProps(size)}>
      <path d="M3 17l6-6 4 4 8-8" />
      <path d="M15 7h6v6" />
    </svg>
  );
}

// ============================================================
// STEP 2 — SCANNING (compact + elapsed timer)
// ============================================================
function ScanningStep({ mediaType, activeStage }) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const expected = mediaType.id === 'video' ? '30–90s' : '2–4s';

  return (
    <div className="glass-panel" style={{ padding: '24px 20px', textAlign: 'center', maxWidth: '520px', margin: '0 auto' }}>
      <div style={{ width: '48px', height: '48px', margin: '0 auto 16px', position: 'relative' }}>
        <span
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: '50%',
            border: '3px solid var(--border)',
          }}
        />
        <span
          className="theme-loader-arc"
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: '50%',
            border: '3px solid transparent',
            borderTopColor: 'var(--accent)',
            boxShadow: '0 0 20px var(--accent-glow)',
          }}
        />
      </div>

      <div
        style={{
          color: 'var(--text-primary)',
          fontSize: '15px',
          fontWeight: 700,
          marginBottom: '4px',
        }}
      >
        Analyzing…
      </div>
      <div style={{ color: 'var(--text-secondary)', fontSize: '12px', marginBottom: '4px' }}>
        {mediaType.label} scan · {mediaType.modelNote}
      </div>
      <div
        style={{
          color: 'var(--text-muted)',
          fontSize: '11px',
          fontFamily: 'monospace',
          marginBottom: '20px',
        }}
      >
        Elapsed: {elapsed}s · Expected: {expected}
      </div>

      <div style={{ maxWidth: '360px', margin: '0 auto', textAlign: 'left' }}>
        <VerificationStack activeStage={activeStage} stages={mediaType.stages} />
      </div>
    </div>
  );
}

// ============================================================
// STEP 3 — RESULT (verdict, score bars, generators, video timeline)
// ============================================================
function ResultStep({ result, mediaType, preview, onReset, onHistory }) {
  const [copied, setCopied] = useState(null);
  const videoRef = useRef(null);

  const copy = (text, key) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 1800);
  };

  const caseId = result.caseId || result._id || null;
  const hash = result.fileHash || result.hash || null;
  const d = result.details || {};
  const a = d.analysis || null;
  const isVideo = mediaType.id === 'video';
  const premiumName = a?.premiumName || 'Sightengine';
  const noFullCheck = !!a?.premiumUnavailable && result.verdict === 'inconclusive'; // only Sentinel's own checks ran
  const premium = !!a?.engine && a.engine !== 'sentinel-v3' && !noFullCheck && !(isVideo && a?.localAi?.sure);
  const aiChecked = premium && a.aiChecked !== false;

  const mainScore = Math.round(
    isVideo ? a?.visualScore ?? d.fusedFakeScore ?? d.avgFakeScore ?? 0 : d.fakeScore ?? 0
  );
  const aiLead = premium && (a.aiGenerated ?? 0) > (a.deepfake ?? 0);
  const part = isVideo && result.verdict === 'fake' ? a?.partFake : null;
  const warns = isVideo && result.verdict === 'inconclusive' && !noFullCheck ? a?.warnings || [] : [];
  const voice = isVideo ? a?.voice : null; // short pieces of talking checked across the soundtrack
  const fakeVoice = voice?.status === 'fake';
  const aiSure = isVideo && result.verdict === 'fake' && !!a?.localAi?.sure; // every frame looks AI-made to the backup model
  const localAi = noFullCheck || aiSure ? a?.localAi : null; // backup model on this computer, when the outside detectors did not run
  // Our own model sometimes flips between low and high on real people (glasses, headscarves, movement).
  const steadier =
    noFullCheck && isVideo && !(a?.behaviourScore >= 25) && !['fake', 'unsure'].includes(voice?.status) && !localAi?.strong
      ? steadyScore((a?.timeline || []).map((p) => p?.sentinel))
      : null;
  const ownScore = steadier ?? a?.sentinelScore ?? mainScore;
  // Final score from our own checks: the strongest one decides, and odd movement can raise it a little.
  const score = noFullCheck
    ? Math.min(99, Math.round(Math.max(localAi?.score ?? 0, ownScore, fakeVoice ? voice.peakScore ?? 0 : 0) + 0.15 * (isVideo ? a?.behaviourScore ?? 0 : 0)))
    : mainScore;
  // None of our own checks found much. NOT the same as "real", so it never says so.
  const quietResult =
    noFullCheck && score < 40 &&
    !(a?.behaviourScore >= 25) && voice?.status !== 'fake' && voice?.status !== 'unsure';
  const peak = quietResult && isVideo && steadier == null ? (a?.timeline || []).reduce((m, x) => ((x?.sentinel ?? x?.score ?? 0) > (m?.score ?? 0) ? { t: x.t, score: x.sentinel ?? x.score } : m), null) : null;
  const spots = isVideo && result.verdict === 'fake' && !part ? a?.spots || [] : [];
  const headline =
    aiSure
      ? 'Likely AI-generated'
      : part
      ? 'Part of this video looks manipulated'
      : spots.length
      ? 'Likely manipulated'
      : result.verdict === 'fake'
      ? aiLead
        ? 'Likely AI-generated'
        : 'Likely Deepfake'
      : result.verdict === 'real'
      ? 'No manipulation detected'
      : localAi?.strong
      ? isVideo ? 'Suspicious: this video looks AI-made' : 'Suspicious: this picture looks AI-made'
      : fakeVoice
      ? 'Suspicious: the voice sounds AI-made'
      : quietResult
      ? 'No strong signs of manipulation found'
      : noFullCheck
      ? score >= 60
        ? 'Suspicious: possible manipulation'
        : 'Not clear: some signs of manipulation'
      : warns.length
      ? 'Suspicious: possible manipulation'
      : 'Uncertain if Deepfake or not';
  const color = quietResult ? '#4f6f94' : verdictColor(noFullCheck && score >= 60 ? 'fake' : result.verdict); // a high score is red, like the bars
  const timeline = (a?.timeline || []).filter((p) => p && typeof p.t === 'number');

  const notes = [];
  if (steadier != null)
    notes.push(`Our own model kept jumping between low and high (average ${a.sentinelScore}%). A face swap normally stays high, and no other check found a problem, so it counts as ${steadier}%.`);
  if (a?.smallImage) notes.push('This image is small, so the result is less certain.');
  if (noFullCheck || aiSure || (a && !premium))
    notes.push(
      quietResult
        ? "This score comes from Sentinel's own checks. A low score is a good sign, but it does not prove the file is real."
        : aiSure
        ? "This score comes from Sentinel's own checks. Cartoons and heavily edited videos can also look AI-made."
        : "This score comes from Sentinel's own checks. Look at the file closely before you trust it."
    );
  if (part)
    notes.push(
      `${part.moments} checked moments in a row look manipulated, from ${fmtTime(part.from)} to ${fmtTime(part.to)}. The rest of the video may be real footage.`
    );
  if (spots.length)
    notes.push(`${spots.length} separate moments look manipulated: ${spots.map((p) => `${fmtTime(p.t)} (${p.score}%)`).join(', ')}.`);
  for (const w of warns) {
    if (w.code === 'moment') notes.push(`The moment at ${fmtTime(w.t)} scored ${w.score}%. Watch that part closely before trusting this video.`);
    if (w.code === 'lookFailed') notes.push('The extra checks around that moment could not run, so it is not confirmed either way. Scan again later.');
    if (w.code === 'behaviour') notes.push(`The way the face or hands move looks unusual (${w.score}%).`);
    if (w.code === 'sentinel') notes.push(`Sentinel's own model found signs of manipulation (${w.score}%).`);
  }
  if (isVideo && premium && a?.focusMoments > 0)
    notes.push(`${a.focusMoments} of the checked moments ${a.focusMoments === 1 ? 'was' : 'were'} picked because Sentinel's own model found ${a.focusMoments === 1 ? 'it' : 'them'} suspicious.`);
  if (isVideo && premium && a?.missedChecks > 0)
    notes.push(`${a.missedChecks} more could not be checked by ${premiumName} and are not part of this score.`);
  if (isVideo && a?.secondLook)
    notes.push(`${a.secondLook} extra moments were checked around the suspicious parts.`);
  if (isVideo && a?.pictureCrop)
    notes.push('Black bars around the picture were cut away so the faces could be checked in more detail.');
  if (isVideo && premium && a.framesChecked)
    notes.push(`${a.framesFlagged} of ${a.framesChecked} checked moments look manipulated.`);
  if (localAi)
    notes.unshift(
      aiSure
        ? `All ${localAi.frames} pictures we took from across the video look AI-made. The lowest scored ${localAi.lowest}%. No real video in our tests did this.`
        : localAi.strong
        ? `Our AI-picture model is ${localAi.score}% sure ${isVideo ? `this video is AI-made (middle score of ${localAi.frames} frames)` : 'this picture is AI-made'}. In our tests a score this high was right, but it is a warning, not proof.`
        : quietResult && isVideo
        ? `Our AI-picture model gave only ${localAi.score}%. That fits a real video, but it is not proof: in our test, 14 of 20 AI videos also scored under 50%.`
        : `Our AI-picture model gave only ${localAi.score}%. It misses ${isVideo ? 'most AI videos' : 'many AI pictures'}, so a low score does not mean this is real.`
    );
  if (fakeVoice)
    notes.unshift(
      `The voice sounds AI-made: ${voice.pieces === 1 ? `the piece we listened to at ${fmtTime(voice.peak)} scored ${voice.peakScore}%` : `${voice.flagged} of the ${voice.pieces} pieces we listened to scored high, the strongest at ${fmtTime(voice.peak)} (${voice.peakScore}%)`}. Music or singing can sometimes cause this.`
    );
  else if (voice?.status === 'calm')
    notes.push(`The voice sounds human in the ${voice.pieces === 1 ? 'piece' : `${voice.pieces} pieces`} we listened to. That does not prove the picture is real.`);
  else if (voice?.status === 'unsure')
    notes.push(`The voice check is not clear. The highest piece scored ${voice.peakScore}% at ${fmtTime(voice.peak)}.`);
  else if (voice?.status === 'noSpeech') notes.push('Not enough clear talking was found in the sound, so the voice was not judged.');
  else if (voice?.status === 'noAudio') notes.push('This video has no sound to check.');
  if (peak?.score >= 60)
    notes.push(`Our own face model jumped to ${peak.score}% at ${fmtTime(peak.t)}. It sometimes does this on real phone videos, so one jump alone does not count. Watch that moment yourself.`);
  const facts = mediaReasons(result, isVideo, { premium, premiumName, noFullCheck, score });
  const why = part || spots.length || warns.length || fakeVoice || localAi ? [...notes, ...facts] : [...facts, ...notes]; // the suspicious moments first

  return (
    <div className="glass-panel" style={{ padding: '22px 24px', marginBottom: '28px' }}>
      <div style={{ display: 'flex', gap: '26px', flexWrap: 'wrap', alignItems: 'flex-start' }}>
        {/* ---------- left: media + timeline ---------- */}
        <div style={{ flex: '1 1 340px', minWidth: 0, textAlign: 'center' }}>
          {preview && !isVideo && (
            <img
              src={preview}
              alt="Analysed upload"
              style={{ maxWidth: '100%', maxHeight: '300px', borderRadius: '12px', boxShadow: 'var(--shadow-lg)' }}
            />
          )}
          {preview && isVideo && (
            <video
              ref={videoRef}
              src={preview}
              controls
              muted
              style={{ width: '100%', maxHeight: '260px', borderRadius: '12px', background: '#000', boxShadow: 'var(--shadow-lg)' }}
            />
          )}
          {isVideo && timeline.length > 0 && (
            <TimelineChart timeline={timeline} duration={a?.duration} videoRef={videoRef} premium={premium} premiumName={premiumName} />
          )}
        </div>

        {/* ---------- right: verdict + scores ---------- */}
        <div style={{ flex: '1.2 1 360px', minWidth: 0, textAlign: 'left' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px' }}>
            <div>
              <h2 style={{ color, fontSize: '22px', fontWeight: 800, lineHeight: 1.2, margin: 0, letterSpacing: '-0.01em' }}>
                {headline}
              </h2>
            </div>
            <div
              style={{
                flexShrink: 0,
                minWidth: '80px',
                padding: '8px 12px',
                borderRadius: '12px',
                background: color,
                color: '#fff',
                fontSize: '30px',
                fontWeight: 500,
                textAlign: 'center',
                lineHeight: 1.1,
                boxShadow: `0 6px 24px ${color}55`,
              }}
              title="How likely this is AI-generated or a deepfake"
            >
              {warns.length ? '?' : `${score}%`}
            </div>
          </div>

          <WhyList reasons={why} />

          <div style={{ marginTop: '14px' }}>
            {localAi && <ScoreBar label="AI-made picture" value={localAi.score} why={isVideo ? 'Does the whole scene look made by an AI tool? Middle score of the pictures we checked.' : 'Does the whole picture look made by an AI tool?'} />}
            {premium ? (
              <>
                {aiChecked && <ScoreBar label="AI-generated" value={a.aiGenerated} why={isVideo ? 'Were parts of the video made by an AI tool? This is the highest moment.' : 'Was the whole picture made by an AI tool?'} />}
                <ScoreBar
                  label={isVideo ? 'Most suspicious moment' : aiChecked ? 'Face manipulation' : 'Manipulation'}
                  value={isVideo ? Math.max(a.deepfake ?? 0, a.aiGenerated ?? 0) : a.deepfake}
                  why={isVideo ? 'The highest score of any moment we checked.' : 'Was a face swapped or edited?'}
                />
              </>
            ) : (
              <ScoreBar label={localAi?.strong ? 'Face swap (Sentinel model)' : 'Sentinel model'} value={steadier ?? a?.sentinelScore ?? score} why={steadier != null ? `Lowered from ${a.sentinelScore}% because it kept jumping up and down.` : localAi?.strong ? 'Our own model looks for swapped faces. A scene made completely by AI has no swapped face, so this can stay low.' : 'Our own model. It looks for swapped or edited faces.'} />
            )}
          </div>

          <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap', marginTop: '12px' }}>
            {premium && a.generators?.length > 0 && (
              <ResultSection title="AI generators" style={{ flex: '1 1 280px' }}>
                {a.generators.map((g) => (
                  <ScoreBar key={g.key} label={g.name} value={g.score} compact />
                ))}
              </ResultSection>
            )}
            <div style={{ flex: '1 1 280px', minWidth: 0 }}>
              {premium && aiChecked && (
                <ResultSection title="Face">
                  <ScoreBar label="Face swap" value={a.deepfake} compact />
                </ResultSection>
              )}
              <ResultSection title="Other checks">
                {premium && a.premiumScore != null && <ScoreBar label={`${premiumName} detector`} value={a.premiumScore} compact why={`Counts for ${Math.round((a.weights?.premium ?? a.weights?.sightengine ?? 0.7) * 100)}% of the score.`} />}
                {premium && <ScoreBar label="Sentinel model (v3)" value={a.sentinelScore} compact why={`Our own model. Counts for ${Math.round((a.weights?.sentinel ?? 0.3) * 100)}% of the score.`} />}
                {isVideo && a?.audioScore != null && <ScoreBar label="Voice / audio track" value={a.audioScore} compact why={voice ? `Average of ${voice.pieces} short ${voice.pieces === 1 ? 'piece' : 'pieces'} of talking. A strong AI voice makes the video suspicious; a human voice never makes it look more real.` : 'How AI-made the sound seems. It did not change the video verdict.'} />}
                {voice && a?.audioScore == null && (
                  <InfoRow label="Voice / audio track" value={voice.status === 'noAudio' ? 'No sound' : 'Not judged'} why={voice.status === 'noAudio' ? null : 'No clear talking was found, only music, noise or silence.'} />
                )}
                {isVideo && (d.behaviour?.checks || []).some((c) => c.status === 'unusual') && <ScoreBar label="Face and hand behaviour" value={a.behaviourScore} compact why="Odd movement can raise the score a little, but never lower it." />}
                {d.hasExif !== undefined && !isVideo && (
                  <InfoRow label="Camera data (EXIF)" value={d.hasExif ? 'Found' : 'None'} why={d.hasExif ? 'Real photos often have it, but it can be copied or faked, so it is not counted.' : 'Normal for screenshots and photos sent through apps, so it is not counted.'} />
                )}
                {isVideo && d.framesAnalyzed != null && <InfoRow label="Frames analysed" value={d.framesAnalyzed} />}
                {isVideo && d.facesDetected != null && <InfoRow label="Frames with a face" value={d.facesDetected} />}
              </ResultSection>
            </div>
          </div>

          <div style={{ color: 'var(--text-muted)', fontSize: '11px', marginTop: '18px', lineHeight: 1.5 }}>
            {premium && !aiSure
              ? `Score combines ${premiumName} (${Math.round((a.weights?.premium ?? a.weights?.sightengine ?? 0.7) * 100)}%) and Sentinel’s own model (${Math.round((a.weights?.sentinel ?? 0.3) * 100)}%)${isVideo && a.behaviourScore ? ', raised by face behaviour where it looks suspicious' : ''}. `
              : ''}
            AI results can be wrong; treat this as a strong hint, not proof.
          </div>
        </div>
      </div>

      {isVideo && d.behaviour && <BehaviourPanel b={d.behaviour} videoRef={videoRef} />}

      {(caseId || hash) && (
        <div
          style={{
            marginTop: '28px',
            paddingTop: '20px',
            borderTop: '1px solid var(--border)',
            textAlign: 'left',
          }}
        >
          <h4
            style={{
              color: 'var(--text-secondary)',
              marginBottom: '12px',
              fontSize: '11px',
              fontWeight: 700,
              letterSpacing: '1.2px',
              textTransform: 'uppercase',
            }}
          >
            Forensic Metadata
          </h4>
          {caseId && (
            <MetaRow label="Case ID" value={caseId} copied={copied === 'caseId'} onCopy={() => copy(caseId, 'caseId')} />
          )}
          {hash && (
            <MetaRow
              label="SHA-256"
              value={hash}
              copied={copied === 'hash'}
              onCopy={() => copy(hash, 'hash')}
              mono
              truncate
            />
          )}
        </div>
      )}

      <div
        style={{
          marginTop: '28px',
          display: 'flex',
          gap: '12px',
          justifyContent: 'center',
          flexWrap: 'wrap',
        }}
      >
        <button className="btn-primary" onClick={onReset} style={{ minWidth: '160px' }}>
          Scan Another File
        </button>
        <button className="btn-secondary" onClick={onHistory}>
          View History →
        </button>
      </div>
    </div>
  );
}

// A lower score for videos where our own model flips between low and high at least every second frame, or null.
// None of 20 test deepfakes did that (the closest flipped on 42% of the steps); see also the checks where it is used.
function steadyScore(points) {
  const s = points.filter((x) => typeof x === 'number');
  if (s.length < 12) return null;
  const flips = s.slice(1).filter((x, i) => x >= 50 !== s[i] >= 50).length / (s.length - 1);
  if (flips < 0.5 || s.filter((x) => x <= 20).length / s.length < 0.2) return null;
  const mean = s.reduce((t, x) => t + x, 0) / s.length;
  const spread = Math.sqrt(s.reduce((t, x) => t + (x - mean) ** 2, 0) / s.length);
  return Math.max(0, Math.round(mean - spread));
}

// ---------- face behaviour: zoomed close-ups with the tracking grid, and behaviour checks ----------
const BEHAVIOUR_STATUS = {
  normal: { icon: '✓', label: 'Looks normal', color: 'var(--success, #10b981)', bg: 'var(--success-bg, rgba(16,185,129,0.12))' },
  unusual: { icon: '!', label: 'Unusual', color: 'var(--warning, #f59e0b)', bg: 'var(--warning-bg, rgba(245,158,11,0.12))' },
  uncertain: { icon: '?', label: 'Not clear', color: 'var(--text-secondary)', bg: 'var(--border)' },
  unknown: { icon: '–', label: 'Not checked', color: 'var(--text-muted)', bg: 'var(--border)' },
};

function BehaviourPanel({ b, videoRef }) {
  const [showGrid, setShowGrid] = useState(true);
  const [big, setBig] = useState(null);
  const closeups = Array.isArray(b.closeups) ? b.closeups : [];
  const checks = (Array.isArray(b.checks) ? b.checks : []).filter((c) => c.status === 'unusual'); // only what looks abnormal

  const jump = (t) => {
    const v = videoRef?.current;
    if (v && typeof t === 'number') {
      v.currentTime = t;
      v.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    }
  };

  if (b.error || (!checks.length && !closeups.length)) return null; // nothing abnormal: nothing to show

  return (
    <div style={{ marginTop: '26px', paddingTop: '20px', borderTop: '1px solid var(--border)', textAlign: 'left' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '10px' }}>
            Face and hand behaviour
            {typeof b.score === 'number' && (
              <span
                title={
                  b.scoreParts?.length
                    ? 'Made up of: ' + b.scoreParts.map((p) => `${p.title} ${p.points}%`).join(', ')
                    : 'Nothing unusual found'
                }
                style={{
                  fontSize: '13px',
                  fontWeight: 700,
                  padding: '2px 10px',
                  borderRadius: '999px',
                  whiteSpace: 'nowrap',
                  color: '#fff',
                  background: verdictColor(b.score >= 60 ? 'fake' : b.score >= 25 ? 'x' : 'real'),
                }}
              >
                {b.score}% suspicious
              </span>
            )}
          </h3>
          <div style={{ color: 'var(--text-secondary)', fontSize: '12.5px', marginTop: '4px' }}>
            {b.note || b.summary}
            {b.framesWithFace != null && b.framesLooked ? (
              <span style={{ color: 'var(--text-muted)' }}>
                {' '}· face tracked in {b.framesWithFace} of {b.framesLooked} frames
                {b.wholeVideo ? ' across the whole video' : ` (${b.secondsAnalysed} s)`}
              </span>
            ) : null}
            {closeups.length > 0 && closeups[0].reasons && (
              <div style={{ color: 'var(--text-secondary)', marginTop: '4px' }}>
                Close-ups of the abnormal moments. Click one to enlarge it or play the video from there.
              </div>
            )}
          </div>
        </div>
        {closeups.length > 0 && (
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: 'var(--text-secondary)', cursor: 'pointer' }}>
            <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} />
            Show face grid
          </label>
        )}
      </div>

      {closeups.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: '10px', marginTop: '14px' }}>
          {closeups.map((c) => (
            <button
              key={c.t}
              type="button"
              onClick={() => setBig(c)}
              title="Enlarge this close-up"
              style={{ padding: 0, border: '1px solid var(--border)', borderRadius: '10px', overflow: 'hidden', background: '#000', cursor: 'zoom-in', position: 'relative' }}
            >
              <img src={showGrid ? c.mesh : c.image} alt={`Close-up at ${fmtTime(c.t)}`} style={{ display: 'block', width: '100%', aspectRatio: '1 / 1', objectFit: 'cover' }} />
              <span style={{ position: 'absolute', left: 6, top: 6, background: 'rgba(0,0,0,0.65)', color: '#fff', fontSize: '11px', padding: '1px 6px', borderRadius: '6px' }}>
                {fmtTime(c.t)}
              </span>
              {c.reasons?.length > 0 && (
                <span style={{ display: 'block', padding: '6px 8px', fontSize: '11px', lineHeight: 1.35, textAlign: 'left', color: 'var(--warning, #f59e0b)', background: 'var(--bg-secondary, rgba(0,0,0,0.85))' }}>
                  {c.reasons.join(' · ')}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {checks.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '10px', marginTop: '16px' }}>
          {checks.map((c) => {
            const st = BEHAVIOUR_STATUS[c.status] || BEHAVIOUR_STATUS.unknown;
            return (
              <div key={c.id} style={{ border: '1px solid var(--border)', borderRadius: '12px', padding: '12px 14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span
                    aria-hidden="true"
                    style={{ width: 24, height: 24, borderRadius: '50%', background: st.bg, color: st.color, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '13px', flexShrink: 0 }}
                  >
                    {st.icon}
                  </span>
                  <span style={{ fontWeight: 700, fontSize: '14px', color: 'var(--text-primary)', flex: 1 }}>{c.title}</span>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: st.color }}>{st.label}</span>
                </div>
                {c.value && <div style={{ fontSize: '13px', color: 'var(--text-primary)', marginTop: '6px', fontVariantNumeric: 'tabular-nums' }}>{c.value}</div>}
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px', lineHeight: 1.5 }}>{c.detail}</div>
              </div>
            );
          })}
        </div>
      )}

      <div style={{ color: 'var(--text-muted)', fontSize: '11px', marginTop: '12px', lineHeight: 1.5 }}>
        These are supporting signs. The behaviour score can raise the overall score (it counts for up to 15%) and a high one stops a video from being called clean, but it never
        lowers it: modern deepfakes can move naturally, and real people can look unusual on a poor connection.
        Close-ups are shown once and not saved.
      </div>

      {big &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            onClick={() => setBig(null)}
            style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}
          >
            <div onClick={(e) => e.stopPropagation()} style={{ textAlign: 'center' }}>
              <img
                src={showGrid ? big.mesh : big.image}
                alt={`Close-up at ${fmtTime(big.t)}`}
                style={{ width: 'min(80vw, 480px)', aspectRatio: '1 / 1', borderRadius: '14px', imageRendering: 'auto', display: 'block' }}
              />
              {big.reasons?.length > 0 && (
                <div style={{ color: '#fbbf24', fontSize: '14px', fontWeight: 600, marginTop: '10px' }}>
                  {fmtTime(big.t)} · {big.reasons.join(' · ')}
                </div>
              )}
              <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', marginTop: '12px' }}>
                <button className="btn-secondary" onClick={() => setShowGrid((g) => !g)}>{showGrid ? 'Hide grid' : 'Show grid'}</button>
                <button className="btn-secondary" onClick={() => { jump(big.t); setBig(null); }}>Play from {fmtTime(big.t)}</button>
                <button className="btn-primary" onClick={() => setBig(null)}>Close</button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

function ResultSection({ title, children, style }) {
  return (
    <div style={{ marginBottom: '10px', minWidth: 0, ...style }}>
      <div
        style={{
          color: 'var(--text-primary)',
          fontSize: '14px',
          fontWeight: 700,
          paddingBottom: '6px',
          marginBottom: '6px',
          borderBottom: '1px solid var(--border)',
        }}
      >
        {title}
      </div>
      {children}
    </div>
  );
}

function ScoreBar({ why, ...bar }) {
  return (
    <>
      <ScoreBarRow {...bar} />
      <WhyLine>{why}</WhyLine>
    </>
  );
}

function ScoreBarRow({ label, value, compact }) {
  const v = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  const fill = v >= 60 ? 'var(--danger, #ef4444)' : v >= 40 ? '#f59e0b' : '#10b981';
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        padding: compact ? '4px 0' : '6px 0',
        fontSize: compact ? '13px' : '14px',
      }}
    >
      <span
        style={{
          flex: 1,
          minWidth: 0,
          color: 'var(--text-secondary)',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {label}
      </span>
      <span
        style={{
          width: compact ? '80px' : '110px',
          height: '7px',
          borderRadius: '999px',
          background: 'var(--border)',
          overflow: 'hidden',
          flexShrink: 0,
        }}
      >
        <span
          style={{
            display: 'block',
            height: '100%',
            width: `${Math.max(v, v > 0 ? 3 : 0)}%`,
            background: fill,
            borderRadius: '999px',
            transition: 'width 0.6s ease',
          }}
        />
      </span>
      <span style={{ width: '42px', textAlign: 'right', color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
        {v < 1 ? '<1%' : `${v}%`}
      </span>
    </div>
  );
}

function InfoRow({ label, value, why }) {
  return (
    <>
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', fontSize: '13px' }}>
      <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
      <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{value}</span>
    </div>
    <WhyLine>{why}</WhyLine>
    </>
  );
}

// ---------- video timeline graph (plain SVG, no chart library) ----------
const fmtTime = (s) => {
  const t = Math.max(0, Math.round(Number(s) || 0));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

function TimelineChart({ timeline, duration, videoRef, premium, premiumName = 'Sightengine' }) {
  const svgRef = useRef(null);
  const [selected, setSelected] = useState(null);
  const [playhead, setPlayhead] = useState(null);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return undefined;
    const onTime = () => setPlayhead(v.currentTime);
    v.addEventListener('timeupdate', onTime);
    return () => v.removeEventListener('timeupdate', onTime);
  }, [videoRef]);

  const W = 600;
  const H = 160;
  const L = 6;
  const R = 44;
  const T = 14;
  const B = 28;
  const iw = W - L - R;
  const ih = H - T - B;
  const dur = duration > 0 ? duration : Math.max(1, ...timeline.map((p) => p.t));
  const xOf = (t) => L + (Math.min(Math.max(t, 0), dur) / dur) * iw;
  const yOf = (v) => T + (1 - Math.min(Math.max(v, 0), 100) / 100) * ih;

  const hasPremium = premium && timeline.some((p) => p.score != null);
  const mainKey = hasPremium ? 'score' : 'sentinel';
  const mainPts = timeline.filter((p) => p[mainKey] != null).map((p) => [xOf(p.t), yOf(p[mainKey])]);
  const sentinelPts = hasPremium ? timeline.filter((p) => p.sentinel != null).map((p) => [xOf(p.t), yOf(p.sentinel)]) : null;

  const extend = (pts) => (pts.length ? [[L, pts[0][1]], ...pts, [L + iw, pts[pts.length - 1][1]]] : pts);
  const clampY = (y) => Math.min(Math.max(y, T), T + ih);
  const smooth = (raw) => {
    const pts = extend(raw);
    if (!pts.length) return '';
    let path = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[i + 2] || p2;
      const c1x = p1[0] + (p2[0] - p0[0]) / 6;
      const c1y = clampY(p1[1] + (p2[1] - p0[1]) / 6);
      const c2x = p2[0] - (p3[0] - p1[0]) / 6;
      const c2y = clampY(p2[1] - (p3[1] - p1[1]) / 6);
      path += ` C${c1x},${c1y} ${c2x},${c2y} ${p2[0]},${p2[1]}`;
    }
    return path;
  };

  const mainPath = smooth(mainPts);
  const areaPath = mainPath ? `${mainPath} L${L + iw},${T + ih} L${L},${T + ih} Z` : '';
  const sentinelPath = sentinelPts ? smooth(sentinelPts) : '';

  const handleClick = (e) => {
    const rect = svgRef.current.getBoundingClientRect();
    const vx = ((e.clientX - rect.left) / rect.width) * W;
    const t = Math.min(Math.max(((vx - L) / iw) * dur, 0), dur);
    const candidates = timeline.filter((p) => p[mainKey] != null);
    if (!candidates.length) return;
    const nearest = candidates.reduce((best, p) => (Math.abs(p.t - t) < Math.abs(best.t - t) ? p : best), candidates[0]);
    setSelected(nearest);
    if (videoRef.current) videoRef.current.currentTime = nearest.t;
  };

  const sel = selected;
  return (
    <div style={{ marginTop: '18px' }}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        style={{ width: '100%', height: 'auto', cursor: 'pointer', display: 'block' }}
        onClick={handleClick}
        role="img"
        aria-label="Fake score along the video"
      >
        {/* grid + reference lines */}
        <line x1={L} x2={L + iw} y1={yOf(100)} y2={yOf(100)} style={{ stroke: 'var(--border)' }} />
        <line x1={L} x2={L + iw} y1={yOf(50)} y2={yOf(50)} style={{ stroke: 'var(--border)' }} />
        <line x1={L} x2={L + iw} y1={yOf(0)} y2={yOf(0)} style={{ stroke: 'var(--border)' }} />
        <line
          x1={L}
          x2={L + iw}
          y1={yOf(60)}
          y2={yOf(60)}
          style={{ stroke: 'var(--danger, #ef4444)', strokeDasharray: '5 5', opacity: 0.7 }}
        />
        <text x={L + 4} y={yOf(60) - 5} style={{ fill: 'var(--danger, #ef4444)', fontSize: '11px', opacity: 0.85 }}>
          Likely fake
        </text>
        <text x={W - R + 6} y={yOf(100) + 4} style={{ fill: 'var(--text-muted)', fontSize: '11px' }}>100%</text>
        <text x={W - R + 6} y={yOf(50) + 4} style={{ fill: 'var(--text-muted)', fontSize: '11px' }}>50%</text>
        <text x={W - R + 6} y={yOf(0) + 4} style={{ fill: 'var(--text-muted)', fontSize: '11px' }}>0%</text>

        {/* area + lines */}
        {areaPath && <path d={areaPath} style={{ fill: 'var(--accent-subtle)', stroke: 'none' }} />}
        {sentinelPath && (
          <path
            d={sentinelPath}
            style={{ fill: 'none', stroke: 'var(--text-muted)', strokeWidth: 1.5, strokeDasharray: '4 4', opacity: 0.8 }}
          />
        )}
        {mainPath && <path d={mainPath} style={{ fill: 'none', stroke: 'var(--accent)', strokeWidth: 2.5 }} />}

        {/* playhead */}
        {playhead != null && (
          <line
            x1={xOf(playhead)}
            x2={xOf(playhead)}
            y1={T}
            y2={T + ih}
            style={{ stroke: 'var(--text-secondary)', strokeWidth: 1, opacity: 0.6 }}
          />
        )}

        {/* selected point */}
        {sel && (
          <>
            <line
              x1={xOf(sel.t)}
              x2={xOf(sel.t)}
              y1={T}
              y2={T + ih}
              style={{ stroke: 'var(--accent)', strokeWidth: 1, strokeDasharray: '3 3' }}
            />
            <circle cx={xOf(sel.t)} cy={yOf(sel[mainKey])} r={5} style={{ fill: 'var(--accent)', stroke: '#fff', strokeWidth: 2 }} />
          </>
        )}

        {/* time axis */}
        <text x={L} y={H - 8} style={{ fill: 'var(--text-muted)', fontSize: '11px' }}>{fmtTime(0)}</text>
        <text x={L + iw / 2} y={H - 8} textAnchor="middle" style={{ fill: 'var(--text-muted)', fontSize: '11px' }}>
          {fmtTime(dur / 2)}
        </text>
        <text x={L + iw} y={H - 8} textAnchor="end" style={{ fill: 'var(--text-muted)', fontSize: '11px' }}>
          {fmtTime(dur)}
        </text>
      </svg>

      <div style={{ display: 'flex', gap: '18px', justifyContent: 'center', flexWrap: 'wrap', marginTop: '6px', fontSize: '12px', color: 'var(--text-secondary)' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ width: '12px', height: '12px', borderRadius: '3px', background: 'var(--accent)' }} />
          {hasPremium ? `AI-generated or deepfake (${premiumName})` : 'Fake score (Sentinel model)'}
        </span>
        {hasPremium && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ width: '14px', borderTop: '2px dashed var(--text-muted)' }} />
            Sentinel model
          </span>
        )}
      </div>

      <div style={{ marginTop: '10px', fontSize: '13px', color: 'var(--text-secondary)', minHeight: '20px' }}>
        {sel ? (
          <>
            At <strong style={{ color: 'var(--text-primary)' }}>{fmtTime(sel.t)}</strong>:{' '}
            <strong style={{ color: verdictColor(sel[mainKey] >= 60 ? 'fake' : sel[mainKey] <= 40 ? 'real' : 'x') }}>
              {sel[mainKey]}%
            </strong>{' '}
            suspicious
            {hasPremium && sel.deepfake != null && ` · face swap ${sel.deepfake}% · AI-generated ${sel.aiGenerated}%`}
            {hasPremium && sel.sentinel != null && ` · Sentinel ${sel.sentinel}%`}
          </>
        ) : (
          'Click on the graph to see the score at any moment of the video.'
        )}
      </div>
    </div>
  );
}

// ============================================================
// SHARED HELPERS
// ============================================================
function MetaRow({ label, value, onCopy, copied, mono, truncate }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px',
        padding: '8px 0',
      }}
    >
      <span
        style={{
          fontSize: '11px',
          color: 'var(--text-muted)',
          letterSpacing: '0.8px',
          textTransform: 'uppercase',
          fontWeight: 700,
          flexShrink: 0,
        }}
      >
        {label}
      </span>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          minWidth: 0,
          flex: 1,
          justifyContent: 'flex-end',
        }}
      >
        <span
          style={{
            fontSize: '12px',
            color: 'var(--text-primary)',
            fontFamily: mono ? 'monospace' : 'inherit',
            whiteSpace: truncate ? 'nowrap' : 'normal',
            overflow: truncate ? 'hidden' : 'visible',
            textOverflow: truncate ? 'ellipsis' : 'clip',
            maxWidth: truncate ? '240px' : 'none',
            fontWeight: 600,
          }}
          title={truncate ? value : undefined}
        >
          {value}
        </span>
        {onCopy && (
          <button
            onClick={onCopy}
            style={{
              background: 'transparent',
              border: '1px solid var(--border)',
              color: copied ? '#10b981' : 'var(--text-muted)',
              padding: '4px 10px',
              borderRadius: '6px',
              cursor: 'pointer',
              fontSize: '10px',
              fontWeight: 700,
              flexShrink: 0,
              transition: 'all 0.2s ease',
            }}
          >
            {copied ? '✓ Copied' : 'Copy'}
          </button>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div
      style={{
        padding: '14px',
        background: 'var(--input-bg, var(--bg-input))',
        borderRadius: '6px',
        border: '1px solid var(--border)',
      }}
    >
      <div
        style={{
          color: 'var(--text-secondary)',
          fontSize: '10px',
          marginBottom: '6px',
          letterSpacing: '0.5px',
          textTransform: 'uppercase',
        }}
      >
        {label}
      </div>
      <div
        style={{
          color: 'var(--text-primary)',
          fontSize: '18px',
          fontWeight: 700,
          fontFamily: 'monospace',
        }}
      >
        {value}
      </div>
    </div>
  );
}

const verdictColor = (v) => (v === 'fake' ? '#ef4444' : v === 'real' ? '#10b981' : '#f59e0b');
const verdictIcon = (v) => (v === 'fake' ? '⚠' : v === 'real' ? '✓' : '?');
const verdictLabel = (v) => {
  if (v === 'fake') return 'MANIPULATION DETECTED';
  if (v === 'real') return 'NO MANIPULATION DETECTED';
  return 'INCONCLUSIVE';
};