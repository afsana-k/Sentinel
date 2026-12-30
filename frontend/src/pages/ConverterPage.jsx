import React, { useState, useCallback, useEffect } from 'react';
import { useDropzone } from 'react-dropzone';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';
import BackButton from '../components/BackButton';
import ScanProgress from '../components/ScanProgress';
import { setPendingUpload, setPendingText } from '../utils/pendingUpload';
import {
  ToolGrid,
  SidePanel,
  DashedArea,
  BigIcon,
  OrDivider,
  ActionTile,
  ErrorBanner,
  ResultCard,
  InfoRow,
  Icon,
} from '../components/ScanUI';

// what the user's file is, judged by its extension (then its type)
const EXT = {
  image: ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'tif', 'tiff', 'gif', 'heic', 'heif', 'avif', 'jfif', 'ico'],
  video: ['mp4', 'mkv', 'avi', 'mov', 'webm', 'flv', 'wmv', '3gp', 'mpg', 'ts', 'mts', 'm2ts', 'm4v', 'ogv', 'vob'],
  audio: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'amr', 'flac', 'wma', 'aiff', 'aif', 'mpga', 'caf', 'ac3'],
  text: ['eml', 'msg', 'pdf', 'txt', 'html', 'htm', 'docx', 'text'],
};

function kindOf(file) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (ext === 'mpeg') return file.type.startsWith('audio') ? 'audio' : 'video';
  for (const [k, list] of Object.entries(EXT)) if (list.includes(ext)) return k;
  const m = (file.type || '').split('/')[0];
  if (['image', 'video', 'audio'].includes(m)) return m;
  if (['message/rfc822', 'text/plain', 'text/html', 'application/pdf', 'application/vnd.ms-outlook'].includes(file.type)) return 'text';
  return null;
}

// video links the server can fetch (same list as model-server/converter.py)
const LINK_SITES = [
  ['YouTube', /(^|\.)(youtube\.com|youtu\.be)$/],
  ['Instagram', /(^|\.)instagram\.com$/],
  ['TikTok', /(^|\.)tiktok\.com$/],
  ['Facebook', /(^|\.)(facebook\.com|fb\.watch)$/],
  ['X (Twitter)', /(^|\.)(x\.com|twitter\.com)$/],
  ['Vimeo', /(^|\.)vimeo\.com$/],
  ['Dailymotion', /(^|\.)(dailymotion\.com|dai\.ly)$/],
  ['Reddit', /(^|\.)(reddit\.com|redd\.it)$/],
  ['LinkedIn', /(^|\.)linkedin\.com$/],
  ['Twitch', /(^|\.)twitch\.tv$/],
  ['SoundCloud', /(^|\.)soundcloud\.com$/],
  ['Streamable', /(^|\.)streamable\.com$/],
  ['Threads', /(^|\.)threads\.(net|com)$/],
];
function linkSite(text) {
  try {
    const u = new URL(String(text).trim());
    if (!/^https?:$/.test(u.protocol)) return null;
    const host = u.hostname.toLowerCase();
    return LINK_SITES.find(([, re]) => re.test(host))?.[0] || null;
  } catch {
    return null;
  }
}

// the four things Sentinel can scan, and what each can be made from
const TARGETS = [
  { id: 'image', title: 'Image (JPG)', desc: 'For deepfake image detection', from: ['image', 'video'], scan: '/deepfake', scanLabel: 'Scan for deepfakes', ext: 'jpg', mime: 'image/jpeg' },
  { id: 'video', title: 'Video (MP4)', desc: 'For deepfake video detection', from: ['video', 'image', 'link'], scan: '/deepfake', scanLabel: 'Scan for deepfakes', ext: 'mp4', mime: 'video/mp4' },
  { id: 'audio', title: 'Voice audio (WAV)', desc: 'For voice clone detection', from: ['audio', 'video', 'link'], scan: '/voice', scanLabel: 'Check the voice', ext: 'wav', mime: 'audio/wav' },
  { id: 'text', title: 'Text', desc: 'For the phishing email scanner', from: ['text', 'image'], scan: '/phishing', scanLabel: 'Scan for phishing', ext: 'txt', mime: 'text/plain' },
];

const NOTE = {
  'video>image': 'Takes one still frame from the middle of the video.',
  'video>audio': 'Takes the sound out of the video. This checks the voice only: many deepfake videos fake the face but keep a real voice, so scan the video itself on the Deepfake page too.',
  'image>video': 'Only for animated GIFs.',
  'image>text': 'Reads the words in a screenshot or photo, such as an email or message. English only.',
  'link>video': 'Fetches the video (up to 720p, 15 minutes) so you can scan the faces on the Deepfake page.',
  'link>audio': 'Fetches only the sound. This checks the voice only: to check faces too, choose Video (MP4).',
};

const canMake = (t, kind, file) =>
  t.from.includes(kind) && !(t.id === 'video' && kind === 'image' && !/\.gif$/i.test(file?.name || ''));

const fmtSize = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(2)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export default function ConverterPage() {
  const navigate = useNavigate();
  const [file, setFile] = useState(null);
  const [target, setTarget] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null); // { file, url, text }
  const [linkText, setLinkText] = useState('');

  // a pasted link is kept as a small stand-in for a file: { isLink, url, site, name }
  const kind = file ? (file.isLink ? 'link' : kindOf(file)) : null;
  const isVideoSource = kind === 'video' || kind === 'link';

  const applyLink = () => {
    const url = linkText.trim();
    if (!url) return;
    const site = linkSite(url);
    if (!site) {
      setError('Paste a link to a video on YouTube, Instagram, TikTok, Facebook, X (Twitter), Vimeo, Dailymotion, Reddit, LinkedIn, Twitch, SoundCloud, Streamable or Threads.');
      return;
    }
    setError('');
    setResult(null);
    setFile({ isLink: true, url, site, name: `${site} link`, size: 0 });
    setTarget('video');
  };

  // fetch a link as a file (video or audio) through the server
  const fetchLink = async (url, tgtId) => {
    const t = TARGETS.find((x) => x.id === tgtId);
    const res = await api.post('/convert/url', { url, target: tgtId }, { responseType: 'blob', timeout: 15 * 60 * 1000 });
    const title = (res.headers?.['x-source-title'] || 'video').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'video';
    return new File([res.data], `${title}.${t.ext}`, { type: t.mime });
  };

  const readError = async (err, fallback) => {
    let msg = err.response?.status === 503 ? 'The conversion service is not running right now.' : fallback;
    try {
      const body = JSON.parse(await err.response?.data?.text());
      if (body?.message) msg = body.message;
    } catch { /* keep the default message */ }
    return msg;
  };

  const onDrop = useCallback((accepted, rejected) => {
    setError('');
    setResult(null);
    if (rejected?.length) {
      setError(rejected[0]?.errors?.[0]?.code === 'file-too-large' ? 'That file is over 100 MB.' : 'That file could not be used.');
      return;
    }
    const f = accepted[0];
    if (!f) return;
    const k = kindOf(f);
    if (!k) {
      setError('This file type is not supported. Try a photo, video, audio or email file.');
      return;
    }
    setFile(f);
    setTarget(TARGETS.find((t) => t.id === k)?.id || TARGETS.find((t) => t.from.includes(k))?.id);
  }, []);

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop,
    multiple: false,
    noClick: true,
    maxSize: 100 * 1024 * 1024,
  });

  useEffect(() => () => result?.url && URL.revokeObjectURL(result.url), [result]);

  const reset = () => {
    setFile(null);
    setLinkText('');
    setTarget(null);
    setResult(null);
    setError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const convert = async () => {
    if (!file || !target || loading) return;
    setLoading(true);
    setError('');
    try {
      if (file.isLink) {
        const out = await fetchLink(file.url, target);
        setResult({ file: out, url: URL.createObjectURL(out), text: null });
        return;
      }
      const fd = new FormData();
      fd.append('file', file);
      fd.append('target', target);
      const res = await api.post('/convert', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
        responseType: 'blob',
        timeout: 15 * 60 * 1000,
      });
      const t = TARGETS.find((x) => x.id === target);
      const stem = file.name.replace(/\.[^.]+$/, '') || 'converted';
      const out = new File([res.data], `${stem}.${t.ext}`, { type: t.mime });
      const text = target === 'text' ? await out.text() : null;
      setResult({ file: out, url: URL.createObjectURL(out), text });
    } catch (err) {
      setError(await readError(err, file.isLink ? 'The video could not be fetched from this link.' : 'The conversion failed. Please try another file.'));
    } finally {
      setLoading(false);
    }
  };

  // Enter / Space converts once a file is chosen (same as the scan pages)
  useEffect(() => {
    const onKey = (e) => {
      if (!file || result || loading) return;
      if (['INPUT', 'TEXTAREA', 'BUTTON', 'A', 'SELECT'].includes(document.activeElement?.tagName)) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        convert();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const scanNow = () => {
    const t = TARGETS.find((x) => x.id === target);
    if (target === 'text') setPendingText(result.text);
    // remember the original video, so the voice page can warn that the faces still need checking
    else setPendingUpload(result.file, kind === 'video' && target === 'audio' ? file : null);
    navigate(t.scan);
  };

  // a video's sound alone can't show a face swap / lip-sync fake: offer the full video scan
  const scanWholeVideo = async () => {
    if (!file.isLink) {
      setPendingUpload(file);
      navigate('/deepfake');
      return;
    }
    // a link: fetch the video itself first
    setLoading(true);
    setError('');
    try {
      const video = await fetchLink(file.url, 'video');
      setPendingUpload(video);
      navigate('/deepfake');
    } catch (err) {
      setError(await readError(err, 'The video could not be fetched from this link.'));
      setLoading(false);
    }
  };

  const download = () => {
    const a = document.createElement('a');
    a.href = result.url;
    a.download = result.file.name;
    a.click();
  };

  const tgt = TARGETS.find((x) => x.id === target);

  return (
    <div style={{ padding: '48px 0' }}>
      <div style={{ maxWidth: '1000px', margin: '0 auto', padding: '0 24px' }}>
        <BackButton />

        <h1 style={{ color: 'var(--text-primary)', fontSize: '32px', fontWeight: 700, marginBottom: '12px', textAlign: 'center', letterSpacing: '-0.02em' }}>
          File Converter
        </h1>
        <p style={{ color: 'var(--text-secondary)', textAlign: 'center', fontSize: '15px', maxWidth: '640px', margin: '0 auto 40px' }}>
          Got a file Sentinel can&apos;t open? Convert any photo, video, audio or email file into a format our detectors can scan, then download it or scan it straight away.
        </p>

        <ErrorBanner message={error} />

        {!result && !loading && (
          <ToolGrid
            side={
              <SidePanel
                title="What it converts"
                items={[
                  { icon: <Icon.Upload />, title: 'Photos → JPG', desc: 'HEIC (iPhone), WEBP, PNG, AVIF, TIFF, BMP… or a still frame from a video' },
                  { icon: <Icon.Paperclip />, title: 'Videos → MP4', desc: 'MKV, AVI, MOV, WEBM, WMV, FLV, 3GP, animated GIF…' },
                  { icon: <Icon.Mic />, title: 'Audio → voice WAV', desc: 'WhatsApp voice notes, OPUS, AMR, M4A, WMA, FLAC… or the sound from a video' },
                  { icon: <Icon.Link />, title: 'Video links → MP4 or WAV', desc: 'Paste a public YouTube, Instagram, TikTok, Facebook, X, Vimeo or Reddit link' },
                  { icon: <Icon.Clipboard />, title: 'Screenshots → text', desc: 'Reads the words in a picture of an email or message, so you can scan it for phishing' },
                  { icon: <Icon.Mail />, title: 'Emails → text', desc: 'Outlook (.msg), saved emails (.eml), PDF, Word (.docx), web pages (.html) and .txt, with every link kept' },
                ]}
                footer={
                  <div style={{ color: 'var(--text-muted)', fontSize: '12px', lineHeight: 1.5 }}>
                    Up to 100 MB. Files are converted and then deleted straight away; nothing is stored.
                  </div>
                }
              />
            }
          >
            <div {...getRootProps()} style={{ height: '100%' }}>
              <input {...getInputProps()} />
              <DashedArea active={isDragActive} minHeight="240px">
                {!file ? (
                  <>
                    <BigIcon>
                      <Icon.Upload size={26} />
                    </BigIcon>
                    <div style={{ color: 'var(--text-primary)', fontSize: '19px', fontWeight: 700, marginBottom: '12px' }}>
                      {isDragActive ? 'Release to upload' : 'Drop any file here'}
                    </div>
                    <OrDivider />
                    <div style={{ marginBottom: '18px' }}>
                      <ActionTile icon={<Icon.Upload size={18} />} title="Choose a file" sub="Photo, video, audio or email" onClick={(e) => { e.stopPropagation(); open(); }} />
                    </div>
                    <div style={{ color: 'var(--text-muted)', fontSize: '12px' }}>Any common format · up to 100 MB</div>

                    <div style={{ width: '100%', maxWidth: '460px', marginTop: '22px' }} onClick={(e) => e.stopPropagation()}>
                      <OrDivider />
                      <div style={{ color: 'var(--text-secondary)', fontSize: '13px', fontWeight: 600, margin: '4px 0 8px' }}>
                        Paste a video link
                      </div>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <input
                          type="url"
                          value={linkText}
                          onChange={(e) => setLinkText(e.target.value)}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              applyLink();
                            }
                          }}
                          placeholder="https://www.youtube.com/watch?v=…  ·  Instagram, TikTok, X…"
                          aria-label="Video link"
                          style={{
                            flex: 1, minWidth: 0, padding: '10px 12px', borderRadius: '10px', fontSize: '13px',
                            border: '1px solid var(--border)', background: 'var(--input-bg, var(--bg-elevated, transparent))',
                            color: 'var(--text-primary)', outline: 'none',
                          }}
                        />
                        <button type="button" className="btn-primary" onClick={applyLink} disabled={!linkText.trim()} style={{ padding: '0 16px', fontSize: '13px' }}>
                          Use link
                        </button>
                      </div>
                      <div style={{ color: 'var(--text-muted)', fontSize: '11px', marginTop: '6px', lineHeight: 1.5 }}>
                        Works best with public YouTube videos (up to 15 minutes). Instagram, TikTok and Vimeo often need a login: if a link fails, save the video and upload the file.
                      </div>
                    </div>
                  </>
                ) : (
                  <div style={{ width: '100%', textAlign: 'left' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '18px' }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ color: 'var(--text-primary)', fontSize: '14px', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {file.name}
                        </div>
                        <div style={{ color: 'var(--text-muted)', fontSize: '11px', fontFamily: 'var(--font-mono)', marginTop: '4px' }}>
                          {file.isLink ? file.url : `${fmtSize(file.size)} · detected as ${kind}`}
                        </div>
                      </div>
                      <button className="btn-secondary" onClick={reset} style={{ padding: '6px 12px', fontSize: '12px' }}>
                        {file.isLink ? 'Change link' : 'Change file'}
                      </button>
                    </div>

                    <div style={{ color: 'var(--text-secondary)', fontSize: '12px', fontWeight: 700, letterSpacing: '0.6px', textTransform: 'uppercase', marginBottom: '10px' }}>
                      Convert to
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '10px' }}>
                      {TARGETS.map((t) => {
                        const ok = canMake(t, kind, file);
                        const on = target === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            disabled={!ok}
                            onClick={() => setTarget(t.id)}
                            style={{
                              textAlign: 'left',
                              padding: '12px 14px',
                              borderRadius: '12px',
                              cursor: ok ? 'pointer' : 'not-allowed',
                              opacity: ok ? 1 : 0.4,
                              background: on ? 'var(--accent-subtle)' : 'var(--bg-secondary, transparent)',
                              border: `1.5px solid ${on ? 'var(--accent)' : 'var(--border)'}`,
                              color: 'var(--text-primary)',
                            }}
                          >
                            <div style={{ fontWeight: 700, fontSize: '14px' }}>{t.title}</div>
                            <div style={{ color: 'var(--text-muted)', fontSize: '12px', marginTop: '3px' }}>{t.desc}</div>
                          </button>
                        );
                      })}
                    </div>
                    {NOTE[`${kind}>${target}`] && (
                      <div style={{ color: 'var(--text-muted)', fontSize: '12px', marginTop: '10px' }}>{NOTE[`${kind}>${target}`]}</div>
                    )}
                  </div>
                )}
              </DashedArea>
            </div>
          </ToolGrid>
        )}

        {file && !result && !loading && (
          <div style={{ textAlign: 'center', marginTop: '24px' }}>
            <button className="btn-primary" onClick={convert} disabled={!target} style={{ minWidth: '220px' }}>
              Convert to {tgt?.title || '…'}
            </button>
            <div style={{ color: 'var(--text-muted)', fontSize: '12px', marginTop: '8px' }}>or press Enter</div>
          </div>
        )}

        {loading && (
          <ScanProgress
            title="Converting…"
            subtitle={`${file?.name} → ${tgt?.title}`}
            expected={kind === 'link' ? 'usually 10–60 seconds (downloading first)' : kind === 'video' && target === 'video' ? 'up to a minute for long videos' : 'a few seconds'}
            stageMs={1500}
            stages={['Uploading the file', 'Reading the original format', `Converting to ${tgt?.title}`, 'Preparing the download']}
          />
        )}

        {result && (
          <ResultCard>
            <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap', alignItems: 'flex-start' }}>
              <div style={{ flex: '1 1 320px', minWidth: 0 }}>
                {target === 'image' && <img src={result.url} alt="Converted" style={{ width: '100%', maxHeight: '300px', objectFit: 'contain', borderRadius: '12px', background: '#000' }} />}
                {target === 'video' && <video src={result.url} controls style={{ width: '100%', maxHeight: '260px', borderRadius: '12px', background: '#000' }} />}
                {target === 'audio' && <audio src={result.url} controls style={{ width: '100%' }} />}
                {target === 'text' && (
                  <pre style={{ margin: 0, maxHeight: '260px', overflow: 'auto', whiteSpace: 'pre-wrap', fontSize: '12.5px', lineHeight: 1.5, padding: '14px', borderRadius: '12px', border: '1px solid var(--border)', color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>
                    {result.text}
                  </pre>
                )}
              </div>
              <div style={{ flex: '1 1 260px' }}>
                <h2 style={{ color: 'var(--success, #16a34a)', fontSize: '22px', fontWeight: 800, margin: '0 0 12px' }}>Converted</h2>
                <InfoRow label="Original" value={file.isLink ? `${file.site} link` : file.name} />
                <InfoRow label="New file" value={result.file.name} />
                <InfoRow label="Size" value={fmtSize(result.file.size)} mono />
                <InfoRow label="Ready for" value={tgt.desc.replace(/^For /, '')} />
              </div>
            </div>
            {kind === 'image' && target === 'text' && (
              <div style={{ marginTop: '20px', padding: '12px 14px', borderRadius: '12px', border: '1px solid var(--border)', background: 'rgba(245, 158, 11, 0.08)', color: 'var(--text-secondary)', fontSize: '13px', lineHeight: 1.55 }}>
                <b style={{ color: 'var(--text-primary)' }}>Check the links and numbers.</b> A letter can be misread, especially in small or blurry pictures. You can correct the text on the next page before scanning.
              </div>
            )}
            {isVideoSource && target === 'audio' && (
              <div style={{ marginTop: '20px', padding: '12px 14px', borderRadius: '12px', border: '1px solid var(--border)', background: 'rgba(245, 158, 11, 0.08)', color: 'var(--text-secondary)', fontSize: '13px', lineHeight: 1.55 }}>
                <b style={{ color: 'var(--text-primary)' }}>Checking a video?</b> The voice check only tells you whether the <i>voice</i> is AI-made.
                Most deepfake videos (face swaps, lip-sync scams) fake the <i>face or mouth</i> and keep a real recorded voice,
                so a &ldquo;real voice&rdquo; result does not mean the video is real. Use <b>Scan the whole video</b> to check the faces and the voice together.
              </div>
            )}
            <div style={{ marginTop: '24px', display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
              {isVideoSource && target === 'audio' && (
                <button className="btn-primary" onClick={scanWholeVideo} style={{ minWidth: '180px' }}>
                  Scan the whole video →
                </button>
              )}
              <button className={isVideoSource && target === 'audio' ? 'btn-secondary' : 'btn-primary'} onClick={scanNow} style={{ minWidth: '180px' }}>
                {tgt.scanLabel}{isVideoSource && target === 'audio' ? ' only' : ''} →
              </button>
              <button className="btn-secondary" onClick={download}>Download {tgt.ext.toUpperCase()}</button>
              <button className="btn-secondary" onClick={reset}>Convert another file</button>
            </div>
          </ResultCard>
        )}
      </div>
    </div>
  );
}
