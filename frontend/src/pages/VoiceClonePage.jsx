import React, { useState, useCallback, useEffect, useRef } from 'react';
import { useDropzone } from 'react-dropzone';
import { useNavigate } from 'react-router-dom';
import { takePendingUpload, takePendingSource, setPendingUpload } from '../utils/pendingUpload';
import api from '../services/api';
import BackButton from '../components/BackButton';
import { voiceReasons } from '../utils/resultReasons';
import InfoSection from '../components/InfoSection';
import ScanProgress from '../components/ScanProgress';
import { useLoading } from '../context/LoadingContext';
import {
  TONE,
  ToolGrid,
  SidePanel,
  DashedArea,
  BigIcon,
  OrDivider,
  ActionTile,
  ErrorBanner,
  ResultCard,
  ResultColumns,
  VerdictHeader,
  ResultSection,
  WhyList,
  ScoreBar,
  InfoRow,
  Disclaimer,
  ForensicMeta,
  ResultActions,
  Icon,
} from '../components/ScanUI';

const VIDEO_EXT = /\.(mp4|m4v|mov|mkv|avi)$/i;
const isVideoFile = (f) => !!f && (VIDEO_EXT.test(f.name || '') || (/^video\//.test(f.type || '') && !/\.mpeg$/i.test(f.name || '')));

const MODEL_NAMES = {
  sentinel_v1: 'Sentinel voice model (decides the result)',
  xlsr_large: 'Second opinion 1 (wav2vec2 XLS-R large)',
  in_the_wild: 'Second opinion 2 (real-world deepfakes)',
  // older scans in History
  xlsr: 'Speech model 1 (wav2vec2 XLS-R)',
  melody: 'Speech model 2 (audio deepfake classifier)',
};

export default function VoiceClonePage() {
  const navigate = useNavigate();
  const [file, setFile] = useState(null);
  const [audioUrl, setAudioUrl] = useState(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const { setIsLoading } = useLoading();

  useEffect(() => {
    if (!file) {
      setAudioUrl(null);
      return undefined;
    }
    const u = URL.createObjectURL(file);
    setAudioUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  // the video this voice came from (a video dropped here, or one converted in the File Converter)
  const [sourceVideo, setSourceVideo] = useState(null);

  const onDrop = useCallback((accepted, source = null) => {
    if (!accepted.length) return;
    const f = accepted[0];
    const video = isVideoFile(f);
    if (!video && f.size > 50 * 1024 * 1024) {
      setError('Audio files can be up to 50 MB.');
      return;
    }
    setFile(f);
    setSourceVideo(video ? f : source);
    setResult(null);
    setError('');
  }, []);

  // a file handed over by the File Converter ("Check the voice")
  useEffect(() => {
    const f = takePendingUpload();
    const src = takePendingSource();
    if (f) onDrop([f], src);
  }, [onDrop]);

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop: (accepted) => onDrop(accepted), // dropzone's 2nd value is the refused files, not a source video
    accept: {
      'audio/*': ['.mp3', '.wav', '.m4a', '.ogg', '.opus', '.aac', '.amr', '.flac', '.webm', '.mpeg', '.mpga', '.oga', '.3gp'],
      'video/mpeg': ['.mpeg'], // WhatsApp audio exports (MP3 inside, Windows calls it video)
      // videos: the voice is taken out first, and the result reminds you to check the faces too
      'video/mp4': ['.mp4', '.m4v'],
      'video/quicktime': ['.mov'],
      'video/x-matroska': ['.mkv'],
      'video/x-msvideo': ['.avi'],
    },
    maxFiles: 1,
    maxSize: 100 * 1024 * 1024,
    noClick: Boolean(file),
    noKeyboard: true,
    onDropRejected: (rejections) => {
      setError(rejections[0]?.errors?.[0]?.message || 'File rejected. Use an audio file (MP3, WAV, M4A, OGG, OPUS, WhatsApp audio…) up to 50 MB, or a video (MP4, MOV, MKV, AVI) up to 100 MB.');
    },
  });

  const handleScan = async () => {
    if (!file) return;
    setLoading(true);
    setIsLoading(true);
    setError('');
    setResult(null);

    try {
      // a video: take its sound out first (same engine as the File Converter)
      let audio = file;
      if (isVideoFile(file)) {
        const cf = new FormData();
        cf.append('file', file);
        cf.append('target', 'audio');
        let conv;
        try {
          conv = await api.post('/convert', cf, { headers: { 'Content-Type': 'multipart/form-data' }, responseType: 'blob', timeout: 300000 });
        } catch (e) {
          let msg = 'The sound could not be taken out of this video.';
          try {
            const body = JSON.parse(await e.response?.data?.text?.());
            if (body?.message) msg = body.message;
          } catch { /* keep the default message */ }
          throw Object.assign(new Error(msg), { friendly: true });
        }
        audio = new File([conv.data], file.name.replace(/\.[^.]+$/, '') + '.wav', { type: 'audio/wav' });
        setFile(audio); // the player, wave and graph now show the voice track
      }

      const formData = new FormData();
      formData.append('file', audio);
      const res = await api.post('/detect/audio', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 300000, // long recordings (e.g. WhatsApp voice notes) can take a minute or two
      });
      setResult(res.data);
    } catch (err) {
      setError(err.friendly ? err.message : err.response?.data?.message || 'Audio analysis failed');
    } finally {
      setLoading(false);
      setIsLoading(false);
    }
  };

  // Enter or Space starts the analysis once a file is chosen
  useEffect(() => {
    if (!file || loading || result) return undefined;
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
  }, [file, loading, result]);

  const reset = () => {
    setFile(null);
    setSourceVideo(null);
    setResult(null);
    setError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div style={{ padding: '48px 0' }}>
      <div style={{ maxWidth: '1000px', margin: '0 auto', padding: '0 24px' }}>
        <BackButton />

        <h1 style={{ color: 'var(--text-primary)', fontSize: '32px', fontWeight: 700, marginBottom: '12px', textAlign: 'center', letterSpacing: '-0.02em' }}>
          Voice Clone Detection
        </h1>
        <p style={{ color: 'var(--text-secondary)', textAlign: 'center', fontSize: '15px', maxWidth: '640px', margin: '0 auto 40px' }}>
          Upload an audio sample to detect AI-synthesized voices using deep audio forensics and cross-lingual speech models.
        </p>

        <ErrorBanner message={error} />

        {!result && (
          <ToolGrid
            side={
              <SidePanel
                items={[
                  { icon: <Icon.Wave />, title: 'Synthetic voice traces', desc: 'Tiny artifacts that AI voice generators leave in the sound wave' },
                  { icon: <Icon.Brain />, title: 'Sentinel voice model', desc: 'Our own detector, trained on today\'s voice-cloning tools and on WhatsApp / phone-quality audio' },
                  { icon: <Icon.Clock />, title: 'Best with clear speech', desc: '5–30 seconds of one person talking, with little music or noise' },
                ]}
                footer={
                  <div style={{ color: 'var(--text-muted)', fontSize: '12px', lineHeight: 1.5 }}>
                    Supported: MP3, WAV, M4A, OGG, OPUS, AAC, AMR, FLAC and WhatsApp audio · up to 50 MB. Videos (MP4, MOV, MKV, AVI) work too: the voice is taken out for you. Got a voice note or call recording? Upload it as it is.
                  </div>
                }
              />
            }
          >
            <div {...getRootProps()} style={{ height: '100%', cursor: file ? 'default' : 'pointer' }}>
              <input {...getInputProps()} />
              <DashedArea active={isDragActive} minHeight="240px">
                {!file ? (
                  <>
                    <BigIcon>
                      <Icon.Mic size={26} />
                    </BigIcon>
                    <div style={{ color: 'var(--text-primary)', fontSize: '19px', fontWeight: 700, marginBottom: '12px' }}>
                      {isDragActive ? 'Release to upload' : 'Drop an audio file here'}
                    </div>
                    <OrDivider />
                    <div style={{ marginBottom: '18px' }}>
                      <ActionTile
                        icon={<Icon.Upload size={18} />}
                        title="Upload audio"
                        sub="Browse your files"
                        onClick={(e) => {
                          e.stopPropagation();
                          open();
                        }}
                      />
                    </div>
                    <div style={{ color: 'var(--text-muted)', fontSize: '12px' }}>MP3, WAV, M4A, OGG, OPUS, WhatsApp audio · or a video</div>
                  </>
                ) : (
                  <div style={{ width: '100%', textAlign: 'left' }} onClick={(e) => e.stopPropagation()}>
                    <AudioWave file={file} src={audioUrl} />
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '16px' }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ color: 'var(--text-primary)', fontSize: '13px', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {file.name}
                        </div>
                        <div style={{ color: 'var(--text-muted)', fontSize: '11px', fontFamily: 'monospace', marginTop: '4px' }}>
                          {(file.size / 1024 / 1024).toFixed(2)} MB · {file.type || 'audio'}
                        </div>
                      </div>
                      <button
                        onClick={reset}
                        disabled={loading}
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
              </DashedArea>
            </div>
          </ToolGrid>
        )}

        {file && !result && (
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '24px' }}>
            <button className="btn-primary" onClick={handleScan} disabled={loading} style={{ minWidth: '180px' }}>
              {loading ? 'Analyzing…' : 'Run Analysis'}
            </button>
          </div>
        )}

        {loading && (
          <ScanProgress
            title="Analyzing voice…"
            subtitle="Sentinel voice model · AI-voice score over time"
            expected="about 15–20s"
            stageMs={2500}
            stages={[
              'Reading audio (16 kHz mono)',
              'Speech model 1 (XLS-R large)',
              'Speech model 2 (real-world deepfakes)',
              'Building the score graph',
              'Generating case ID',
            ]}
          />
        )}

        {/* ===== RESULT ===== */}
        {result && (
          <VoiceResult
            result={result}
            file={file}
            audioUrl={audioUrl}
            sourceVideo={sourceVideo}
            onScanVideo={() => {
              setPendingUpload(sourceVideo);
              navigate('/deepfake');
            }}
            onAgain={reset}
            onHistory={() => navigate('/history')}
          />
        )}
      </div>

      {/* ===== EDUCATIONAL CONTENT ===== */}
      <InfoSection
        title="Understanding Voice Cloning"
        subtitle="How AI synthesizes voices — and how we detect synthetic speech"
        cards={[
          {
            icon: 'mic',
            title: 'What Is Voice Cloning?',
            desc: 'Voice cloning uses AI to copy a person\'s voice from a short audio sample. Some modern tools need only a few seconds of audio, which makes fraud much easier.',
          },
          {
            icon: 'money',
            title: 'Real-World Impact',
            desc: 'Voice cloning is a growing tool for fraud. Common attacks: impersonating executives to authorize wire transfers, pretending to be a family member in an emergency, and bypassing voice-based authentication systems.',
          },
          {
            icon: 'chip',
            title: 'Our Detection Model',
            desc: 'Sentinel voice v1 is our own detector. It reads speech features from XLS-R, a large Wav2Vec2-type speech model, and was trained on real recordings and modern AI voices to spot patterns that human ears can miss.',
          },
          {
            icon: 'wave',
            title: 'Audio Preprocessing',
            desc: 'Before analysis, we convert the audio to 16 kHz mono WAV using FFmpeg. This standardizes format, sample rate, and channels so our model receives consistent input regardless of the source.',
          },
          {
            icon: 'target',
            title: 'Ensemble Scoring',
            desc: 'The Sentinel voice model makes the decision. It was trained on voices from ElevenLabs, Kokoro, Hume AI, Amazon Polly, Speechify, Luvvoice, Chatterbox and F5-TTS, plus WhatsApp and phone-quality copies, and in testing on voices it had never heard it caught 97% of AI voices. Two other public speech models are shown as second opinions.',
          },
          {
            icon: 'lock',
            title: 'Privacy First',
            desc: 'Your audio is converted to WAV, analyzed on our own server, hashed with SHA-256 for evidence integrity, and kept privately with your case for 30 days so you can replay it in Case history, then deleted automatically. Only you can open it (not other users, not admins), and it is never shared.',
          },
        ]}
        tips={[
          'Listen for unnatural pauses or breathing patterns — synthetic voices often have none.',
          'Synthetic speech may sound "too smooth" or lack natural emotional inflection.',
          'Background noise that stops abruptly before the voice speaks is suspicious.',
          'Watch for robotic artifacts at the ends of sentences or during emphasis.',
          'Verify by calling the person back through a known, trusted number.',
          'Ask a verification question only the real person would know the answer to.',
          'If it\'s an urgent request for money or credentials, treat it as fraud until verified.',
        ]}
        faqs={[
          { q: 'What audio formats are supported?', a: 'MP3, WAV, M4A, OGG, OPUS, AAC, AMR, FLAC and WhatsApp audio exports up to 50 MB. Longer files give better accuracy. We recommend at least 5-10 seconds of clean speech for reliable results.' },
          { q: 'How accurate is voice clone detection?', a: 'In our own tests on voices it had never heard, the Sentinel voice model caught 97% of AI voices and wrongly flagged about 3% of real ones (96% and 5% on phone-quality audio). It is weaker on brand-new cloning tools it was not trained on: in those tests it caught between 59% and 100%, depending on the tool. Noise, compression and short clips also lower accuracy.' },
          { q: 'Can it detect voice cloning in a phone call?', a: 'Yes, if you have a recording. Record the call, upload the file, and our tool will analyze it. Live call analysis is planned but not available yet.' },
          { q: 'What if the verdict is inconclusive?', a: 'Inconclusive means the model detected signals but with low confidence — common with very short clips, heavy compression, or background music. We recommend longer, cleaner audio for a confident verdict.' },
          { q: 'Is this the same tech used by banks?', a: 'Banks use similar audio forensics but often combine it with liveness detection (asking you to say a random phrase) and behavioral analysis. Our tool looks only at the sound of the recording.' },
          { q: 'Can I download a report of this scan?', a: 'Yes. Every scan gets a case ID and appears in your History. Click the report icon to download a forensic Word document with the SHA-256 hash and confidence breakdown.' },
        ]}
      />
    </div>
  );
}

function VoiceResult({ result, file, audioUrl, sourceVideo, onScanVideo, onAgain, onHistory }) {
  const d = result.details || {};
  const score = Math.min(Math.max(Number(d.fakeScore ?? 0), 0), 100);
  const failed = Boolean(d.error);
  const tone = result.verdict === 'fake' ? TONE.danger : result.verdict === 'real' ? TONE.success : TONE.warning;
  const headline = failed
    ? 'Analysis could not be completed'
    : result.verdict === 'fake'
    ? 'Likely an AI-generated voice'
    : result.verdict === 'real'
    ? 'Likely a real human voice'
    : 'Uncertain if the voice is real';
  const models = d.modelBreakdown || [];
  const timeline = (d.timeline || []).filter((p) => p && typeof p.t === 'number' && typeof p.score === 'number');
  const playerRef = useRef(null);

  return (
    <ResultCard>
      <ResultColumns
        left={
          <>
            {file && <AudioWave file={file} src={audioUrl} audioRef={playerRef} />}
            {!failed && timeline.length >= 2 && (
              <VoiceTimeline timeline={timeline} duration={d.duration} audioRef={playerRef} />
            )}
            {!failed && timeline.length < 2 && d.duration != null && (
              <div style={{ color: 'var(--text-muted)', fontSize: '12px', marginTop: '14px', textAlign: 'center' }}>
                This clip is too short for a score-over-time graph (needs at least 3 seconds).
              </div>
            )}
            {file && (
              <div style={{ color: 'var(--text-muted)', fontSize: '12px', marginTop: '10px', textAlign: 'center' }}>
                {file.name} · {(file.size / 1024 / 1024).toFixed(2)} MB
              </div>
            )}
          </>
        }
        right={
          <>
            <VerdictHeader
              headline={headline}
              color={failed ? TONE.neutral : tone}
              score={failed ? null : score}
              scoreTitle="How likely the voice is AI-generated"
              notes={[
                failed && 'The audio models could not analyse this file. Try a WAV or MP3 with clear speech.',
                !failed && d.duration != null && d.duration < 5 &&
                  `This clip is very short (${Math.max(1, Math.round(d.duration))} s), so the result is less reliable. Upload at least 5–10 seconds of speech for a stronger check.`,
              ]}
            />

            {!failed && <WhyList reasons={voiceReasons(result)} />}

            {!failed && (
              <>
                <div style={{ marginTop: '18px' }}>
                  <ScoreBar label="AI-generated voice" value={score} fill={tone} />
                  <ScoreBar label="Real human voice" value={d.realScore ?? 100 - score} fill={TONE.success} />
                </div>

                {models.length > 0 && (
                  <div style={{ marginTop: '18px' }}>
                    <ResultSection title="Speech models">
                      {models.map((m) => (
                        <ScoreBar key={m.model} label={MODEL_NAMES[m.model] || m.model} value={m.fakeScore} compact why={m.model === 'sentinel_v1' ? 'This score decides the result.' : models.some((x) => x.model === 'sentinel_v1') ? 'For comparison only. It does not change the result.' : null} />
                      ))}
                    </ResultSection>
                  </div>
                )}
              </>
            )}

            <ResultSection title="Details" style={{ marginTop: '6px' }}>
              <InfoRow label="Confidence" value={`${result.confidence ?? 0}%`} />
              {file && <InfoRow label="File type" value={file.type || 'audio'} />}
            </ResultSection>

            {sourceVideo && !failed && (
              <div style={{ marginTop: '14px', padding: '12px 14px', borderRadius: '12px', border: '1px solid var(--border)', background: 'rgba(245, 158, 11, 0.08)', color: 'var(--text-secondary)', fontSize: '13px', lineHeight: 1.55 }}>
                <b style={{ color: 'var(--text-primary)' }}>This voice came from a video ({sourceVideo.name}).</b>{' '}
                This result is about the voice only. Many deepfake videos fake the face or lip movement and keep a real recorded voice,
                so {result.verdict === 'fake' ? 'also check' : <>a real voice does <b>not</b> mean the video is real. Check</>} the faces too.
                <div style={{ marginTop: '10px' }}>
                  <button type="button" className="btn-primary" onClick={onScanVideo} style={{ padding: '8px 16px', fontSize: '13px' }}>
                    Scan the whole video →
                  </button>
                </div>
              </div>
            )}

            <Disclaimer>
              Voice-clone detection is harder than image detection: short clips, music, background noise and phone compression make results less certain. Treat this as a strong hint, not proof — call the person back on a number you trust.
              {!sourceVideo && ' If this sound was taken from a video, also scan the video on the Deepfake page: many deepfake videos keep a real voice and fake only the face.'}
            </Disclaimer>
          </>
        }
      />

      <ForensicMeta caseId={result.caseId} hash={result.fileHash} />
      <ResultActions againLabel="Scan Another Audio" onAgain={onAgain} onHistory={onHistory} result={result} />
    </ResultCard>
  );
}

// ---------- waveform of the uploaded audio (drawn in the browser) ----------
// ---------- fake score over time (plain SVG, same style as the video graph) ----------
const fmtSec = (s) => {
  const t = Math.max(0, Math.round(Number(s) || 0));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

function VoiceTimeline({ timeline, duration, audioRef }) {
  const svgRef = useRef(null);
  const [selected, setSelected] = useState(null);
  const [playhead, setPlayhead] = useState(null);

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return undefined;
    const onTime = () => setPlayhead(a.currentTime);
    a.addEventListener('timeupdate', onTime);
    return () => a.removeEventListener('timeupdate', onTime);
  }, [audioRef]);

  const W = 600, H = 150, L = 6, R = 44, T = 12, B = 26;
  const iw = W - L - R, ih = H - T - B;
  const dur = duration > 0 ? duration : Math.max(1, ...timeline.map((p) => p.t));
  const xOf = (t) => L + (Math.min(Math.max(t, 0), dur) / dur) * iw;
  const yOf = (v) => T + (1 - Math.min(Math.max(v, 0), 100) / 100) * ih;
  const clampY = (y) => Math.min(Math.max(y, T), T + ih);

  const raw = timeline.map((p) => [xOf(p.t), yOf(p.score)]);
  const pts = [[L, raw[0][1]], ...raw, [L + iw, raw[raw.length - 1][1]]];
  let line = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    line += ` C${p1[0] + (p2[0] - p0[0]) / 6},${clampY(p1[1] + (p2[1] - p0[1]) / 6)} ${p2[0] - (p3[0] - p1[0]) / 6},${clampY(p2[1] - (p3[1] - p1[1]) / 6)} ${p2[0]},${p2[1]}`;
  }
  const area = `${line} L${L + iw},${T + ih} L${L},${T + ih} Z`;

  const handleClick = (e) => {
    const rect = svgRef.current.getBoundingClientRect();
    const t = Math.min(Math.max(((((e.clientX - rect.left) / rect.width) * W - L) / iw) * dur, 0), dur);
    const nearest = timeline.reduce((b, p) => (Math.abs(p.t - t) < Math.abs(b.t - t) ? p : b), timeline[0]);
    setSelected(nearest);
    const a = audioRef.current;
    if (a) a.currentTime = Math.max(0, nearest.t - 1.5); // start of that 3-second slice
  };

  const peak = timeline.reduce((b, p) => (p.score > b.score ? p : b), timeline[0]);
  const sel = selected;
  return (
    <div style={{ marginTop: '18px', textAlign: 'center' }}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        style={{ width: '100%', height: 'auto', cursor: 'pointer', display: 'block' }}
        onClick={handleClick}
        role="img"
        aria-label="AI-voice score along the audio"
      >
        {[100, 50, 0].map((v) => (
          <g key={v}>
            <line x1={L} x2={L + iw} y1={yOf(v)} y2={yOf(v)} style={{ stroke: 'var(--border)' }} />
            <text x={L + iw + 6} y={yOf(v) + 4} style={{ fill: 'var(--text-muted)', fontSize: '10px' }}>{v}%</text>
          </g>
        ))}
        <line x1={L} x2={L + iw} y1={yOf(55)} y2={yOf(55)} strokeDasharray="5 4" style={{ stroke: 'var(--danger, #ef4444)', opacity: 0.7 }} />
        <text x={L + 4} y={yOf(55) - 4} style={{ fill: 'var(--danger, #ef4444)', fontSize: '10px' }}>Likely AI voice</text>
        <path d={area} style={{ fill: 'var(--accent)', opacity: 0.1 }} />
        <path d={line} style={{ fill: 'none', stroke: 'var(--accent)', strokeWidth: 2.2 }} />
        {timeline.map((p) => (
          <circle key={p.t} cx={xOf(p.t)} cy={yOf(p.score)} r={2.4} style={{ fill: p.score >= 55 ? 'var(--danger, #ef4444)' : 'var(--accent)' }} />
        ))}
        {playhead != null && (
          <line x1={xOf(playhead)} x2={xOf(playhead)} y1={T} y2={T + ih} strokeDasharray="3 3" style={{ stroke: 'var(--text-secondary)' }} />
        )}
        {sel && <circle cx={xOf(sel.t)} cy={yOf(sel.score)} r={5} style={{ fill: 'var(--accent)', stroke: '#fff', strokeWidth: 2 }} />}
        <text x={L} y={H - 6} style={{ fill: 'var(--text-muted)', fontSize: '10px' }}>00:00</text>
        <text x={L + iw} y={H - 6} textAnchor="end" style={{ fill: 'var(--text-muted)', fontSize: '10px' }}>{fmtSec(dur)}</text>
      </svg>
      <div style={{ color: 'var(--text-secondary)', fontSize: '13px', marginTop: '8px' }}>
        {sel ? (
          <>
            At <strong style={{ color: 'var(--text-primary)' }}>{fmtSec(sel.t)}</strong>:{' '}
            <strong style={{ color: sel.score >= 55 ? 'var(--danger, #ef4444)' : 'var(--text-primary)' }}>{sel.score}%</strong> AI-voice score
          </>
        ) : (
          <>
            AI-voice score along the audio · highest {peak.score}% at {fmtSec(peak.t)}. Click the graph to listen to that moment.
          </>
        )}
      </div>
    </div>
  );
}

function AudioWave({ file, src, audioRef: sharedRef }) {
  const ownRef = useRef(null);
  const audioRef = sharedRef || ownRef;
  const [peaks, setPeaks] = useState(null);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const BARS = 90;

  useEffect(() => {
    let cancelled = false;
    setPeaks(null);
    if (!file) return undefined;
    (async () => {
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        const ctx = new Ctx();
        const buf = await ctx.decodeAudioData(await file.arrayBuffer());
        ctx.close();
        const data = buf.getChannelData(0);
        const step = Math.max(1, Math.floor(data.length / BARS));
        const out = [];
        for (let i = 0; i < BARS; i++) {
          let max = 0;
          for (let j = i * step; j < Math.min((i + 1) * step, data.length); j += 16) max = Math.max(max, Math.abs(data[j]));
          out.push(max);
        }
        const top = Math.max(...out, 0.01);
        if (!cancelled) {
          setPeaks(out.map((p) => p / top));
          setDuration(buf.duration);
        }
      } catch {
        if (!cancelled) setPeaks([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [file]);

  const seek = (e) => {
    const a = audioRef.current;
    if (!a || !a.duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    a.currentTime = ((e.clientX - rect.left) / rect.width) * a.duration;
  };

  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  return (
    <div>
      {peaks && peaks.length > 0 && (
        <div
          onClick={seek}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '2px',
            height: '110px',
            padding: '10px 12px',
            borderRadius: '12px',
            background: 'var(--bg-elevated, var(--input-bg))',
            border: '1px solid var(--border)',
            cursor: 'pointer',
            marginBottom: '10px',
          }}
          title="Click to jump to this point"
        >
          {peaks.map((p, i) => (
            <span
              key={i}
              style={{
                flex: 1,
                height: `${Math.max(4, p * 100)}%`,
                borderRadius: '2px',
                background: i / peaks.length <= progress ? 'var(--accent)' : 'var(--border-strong, var(--border))',
                transition: 'background 0.15s linear',
              }}
            />
          ))}
        </div>
      )}
      {src && (
        <audio
          ref={audioRef}
          controls
          src={src}
          style={{ width: '100%' }}
          onTimeUpdate={(e) => setProgress(e.currentTarget.duration ? e.currentTarget.currentTime / e.currentTarget.duration : 0)}
        />
      )}
      {duration > 0 && (
        <div style={{ color: 'var(--text-muted)', fontSize: '11px', marginTop: '4px', textAlign: 'right' }}>Length {fmt(duration)}</div>
      )}
    </div>
  );
}
