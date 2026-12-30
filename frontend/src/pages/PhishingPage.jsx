import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { takePendingText } from '../utils/pendingUpload';
import InboxPicker from '../components/InboxPicker';
import { authService } from '../services/authService';
import api from '../services/api';
import BackButton from '../components/BackButton';
import { emailReasons } from '../utils/resultReasons';
import InfoSection from '../components/InfoSection';
import ScanProgress from '../components/ScanProgress';
import { useLoading } from '../context/LoadingContext';
import {
  TONE,
  ToolGrid,
  SidePanel,
  Chips,
  SmallButton,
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

const SAMPLE_EMAIL = `Dear Customer,

Your PayPal account has been suspended due to unusual activity. You must verify your account immediately or it will be permanently closed within 24 hours.

Click here to restore access: http://paypal-security-check.tk/login

Thank you,
PayPal Security Team`;

const isPhish = (v) => v === 'malicious' || v === 'phishing';

export default function PhishingPage() {
  const navigate = useNavigate();
  const [emailText, setEmailText] = useState(() => takePendingText() || ''); // text from the File Converter
  const [fromFile, setFromFile] = useState(null); // { text, headers } of an uploaded email: its hidden sender lines
  const [scannedText, setScannedText] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const { setIsLoading } = useLoading();

  // Enter or Space (outside a text box or button) starts the scan once something is entered
  useEffect(() => {
    if (!(emailText.trim() && !loading && !result)) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName))) return;
      e.preventDefault();
      handleScan();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emailText, loading, result]);

  const handleScan = async (e) => {
    e?.preventDefault();
    if (!emailText.trim()) return;
    setLoading(true);
    setIsLoading(true);
    setError('');
    setResult(null);

    try {
      const res = await api.post('/detect/email', {
        emailText,
        // only while the text is still that email's own text
        ...(fromFile?.text === emailText && { senderHeaders: fromFile.headers }),
      });
      setScannedText(emailText);
      setResult(res.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Email scan failed');
    } finally {
      setLoading(false);
      setIsLoading(false);
    }
  };

  // Upload a saved email / document: the File Converter turns it into text for scanning
  const fileInputRef = useRef(null);
  const [readingFile, setReadingFile] = useState('');
  const EMAIL_FILE_TYPES = '.eml,.msg,.pdf,.docx,.html,.htm,.txt';

  const readEmailFile = async (f) => {
    if (!f) return;
    setError('');
    setReadingFile(f.name);
    try {
      const fd = new FormData();
      fd.append('file', f);
      fd.append('target', 'text');
      const res = await api.post('/convert', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
        responseType: 'text',
        timeout: 120000,
      });
      const text = String(res.data || '').trim();
      const headers = res.headers?.['x-sender-headers'];
      setEmailText(text);
      setFromFile(headers ? { text, headers } : null);
    } catch (err) {
      let msg = err.response?.status === 503 ? 'The file reader is not running right now.' : 'This file could not be read.';
      try {
        const body = typeof err.response?.data === 'string' ? JSON.parse(err.response.data) : err.response?.data;
        if (body?.message) msg = body.message;
      } catch { /* keep the default message */ }
      setError(msg);
    } finally {
      setReadingFile('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const pasteEmail = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setEmailText(text);
    } catch {
      setError('Your browser blocked clipboard access. Click the box and press Ctrl+V instead.');
    }
  };

  const resetScan = () => {
    setResult(null);
    setEmailText('');
    setScannedText('');
    setError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const words = emailText.trim() ? emailText.trim().split(/\s+/).length : 0;

  return (
    <div style={{ padding: '48px 0' }}>
      <div style={{ maxWidth: '1000px', margin: '0 auto', padding: '0 24px' }}>
        <BackButton />

        <h1 style={{ color: 'var(--text-primary)', fontSize: '32px', fontWeight: 700, marginBottom: '12px', textAlign: 'center', letterSpacing: '-0.02em' }}>
          Phishing Email Scanner
        </h1>
        <p style={{ color: 'var(--text-secondary)', textAlign: 'center', fontSize: '15px', maxWidth: '640px', margin: '0 auto 40px' }}>
          Analyze raw email text for social engineering, malicious links, and dangerous attachments.
        </p>

        <ErrorBanner message={error} />

        {/* ===== TOOL ===== */}
        <ToolGrid
          side={
            <SidePanel
              items={[
                { icon: <Icon.Alert />, title: 'Pressure & urgency', desc: 'Threats, deadlines and "act now" language that rush you' },
                { icon: <Icon.Mail />, title: 'Real sender', desc: 'Uploaded emails: was it really sent by the address it shows?' },
                { icon: <Icon.Person />, title: 'Brand impersonation', desc: 'Messages pretending to come from banks, shops or services' },
                { icon: <Icon.Link />, title: 'Every link', desc: 'Each link in the email is scored by our URL model' },
                { icon: <Icon.Paperclip />, title: 'Risky attachments', desc: 'File names like .exe, .js, .scr, .zip that can carry malware' },
              ]}
              footer={
                <Chips label="Typical phishing phrases" items={['Account suspended', 'Verify immediately', 'Unusual activity', 'Within 24 hours', 'Click here']} />
              }
            />
          }
        >
          <form onSubmit={handleScan} style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ color: 'var(--accent)', display: 'flex' }}>
                  <Icon.Mail size={20} />
                </span>
                <span style={{ color: 'var(--text-primary)', fontWeight: 700, fontSize: '15px' }}>Email text</span>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <SmallButton onClick={pasteEmail}>
                  <Icon.Clipboard size={14} /> Paste
                </SmallButton>
                <SmallButton
                  onClick={() => fileInputRef.current?.click()}
                  disabled={!!readingFile}
                  title="Outlook (.msg), saved email (.eml), PDF, Word (.docx), HTML or text file"
                >
                  <Icon.Paperclip size={14} /> {readingFile ? 'Reading…' : 'Upload email file'}
                </SmallButton>
                <InboxPicker
                  userEmail={authService.getCurrentUser()?.email}
                  onPick={readEmailFile}
                  disabled={!!readingFile}
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={EMAIL_FILE_TYPES}
                  style={{ display: 'none' }}
                  onChange={(e) => readEmailFile(e.target.files?.[0])}
                />
                <SmallButton onClick={() => setEmailText(SAMPLE_EMAIL)}>Try a sample</SmallButton>
                {emailText && <SmallButton onClick={() => setEmailText('')}>✕ Clear</SmallButton>}
              </div>
            </div>

            <textarea
              value={readingFile ? `Reading ${readingFile}…` : emailText}
              readOnly={!!readingFile}
              onChange={(e) => setEmailText(e.target.value)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                // drop an email file (.msg, .eml, .pdf…) straight onto the box
                const f = e.dataTransfer.files?.[0];
                if (f) {
                  e.preventDefault();
                  readEmailFile(f);
                }
              }}
              onKeyDown={(e) => {
                // Enter scans; Shift+Enter adds a new line
                if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (!loading && emailText.trim()) handleScan();
                }
              }}
              placeholder={'Paste the full email here — subject, body and any links.\n\nOr drop an email file here: Outlook (.msg), saved email (.eml), PDF or Word.\nUpload the email file to check the real sender too.\nTip: in Outlook, drag the email onto your desktop to save it as a .msg file.'}
              rows={8}
              style={{
                flex: 1,
                width: '100%',
                minHeight: '190px',
                padding: '14px',
                background: 'var(--bg-elevated, var(--input-bg))',
                border: '2px dashed var(--border-strong, var(--border))',
                borderRadius: '14px',
                color: 'var(--text-primary)',
                fontSize: '14px',
                lineHeight: 1.6,
                fontFamily: 'inherit',
                resize: 'vertical',
                outline: 'none',
                boxSizing: 'border-box',
              }}
            />

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginTop: '14px', flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>
                {words} {words === 1 ? 'word' : 'words'} · {emailText.length} characters
              </span>
              <button type="submit" className="btn-primary" disabled={loading || !emailText.trim()} style={{ minWidth: '180px' }}>
                {loading ? 'Analyzing…' : 'Analyze Email'}
              </button>
            </div>
          </form>
        </ToolGrid>

        {loading && (
          <ScanProgress
            title="Analyzing email…"
            subtitle="Phishing rules · link scanner · AI text model"
            expected="2–6s"
            stageMs={900}
            stages={[
              'Reading the email',
              'Urgency and impersonation checks',
              'Checking links and attachments',
              'AI text model',
              'Generating case ID',
            ]}
          />
        )}

        {/* ===== RESULT ===== */}
        {result && (
          <EmailResult result={result} text={scannedText} onAgain={resetScan} onHistory={() => navigate('/history')} />
        )}
      </div>

      <InfoSection
        title="Understanding Phishing Emails"
        subtitle="How attackers craft deceptive messages — and how we detect them"
        cards={[
          {
            icon: 'mail',
            title: 'What Is Email Phishing?',
            desc: 'Phishing emails impersonate trusted banks, brands, or colleagues to pressure recipients into clicking malicious links, sharing passwords, or opening infected attachments.',
          },
          {
            icon: 'zap',
            title: 'Urgency & Social Engineering',
            desc: 'Attackers rely on artificial urgency—such as "account suspended," "immediate verification required," or security alerts—to make you act before checking the sender.',
          },
          {
            icon: 'link',
            title: 'Embedded Link Analysis',
            desc: 'We extract URLs from the email body and evaluate them using our URL feature extractor and Random Forest classifier to catch suspicious or deceptive links.',
          },
          {
            icon: 'clip',
            title: 'Dangerous Attachments',
            desc: 'Executable and script extensions (.exe, .scr, .js, .vbs, .bat, .cmd) or compressed archives (.zip, .rar, .7z) in unsolicited emails are high-risk payload vectors.',
          },
          {
            icon: 'shield',
            title: 'MITRE ATT&CK Mapping',
            desc: 'Flagged emails are matched to techniques such as T1566.002 (Spearphishing Link), T1566.001 (Spearphishing Attachment), and T1656 (Impersonation) for clear triage.',
          },
          {
            icon: 'file',
            title: 'SHA-256 Forensic Reports',
            desc: 'Every scan is hashed with SHA-256, assigned a Case ID, saved to your history, and exportable as a formatted .docx forensic report.',
          },
        ]}
        tips={[
          'Check the actual sender address and reply-to domain, not just the display name.',
          'Be cautious of urgent deadlines, threats of account closure, or unexpected invoices.',
          'Never log in from a link inside an email—open the official website or app directly.',
          'Avoid running unexpected scripts, macros, or executables from email attachments.',
          'Verify unusual requests from colleagues or executives through a separate, trusted channel.',
          'Report suspicious messages to your security team or local cybercrime portal.',
        ]}
        faqs={[
          {
            q: 'What does the Phishing Email Scanner check?',
            a: 'It scans email text for urgency and social engineering keywords, brand impersonation cues, embedded URLs (scored via our Random Forest URL model), and risky attachment names. An AI text model also reads the email and can raise the risk score when it is at least 80% sure of fraud.',
          },
          {
            q: 'How do you check who really sent an email?',
            a: 'Mail services such as Gmail and Outlook test every email they receive (SPF, DKIM and DMARC) and write the answer in its hidden details. We read that answer, compare the shown name with the real address, and check where replies would go. This needs the email file, "From my inbox", or the full original pasted in. A confirmed address does not prove an email is safe, because scammers can use a domain of their own.',
          },
          {
            q: 'Why does a short or plain text email show as Safe?',
            a: 'If no urgency phrases, brand impersonation combinations, risky links, or dangerous file names are present, and the AI text model does not strongly suspect fraud, the risk score stays low and the verdict is Safe.',
          },
          {
            q: 'Is my pasted email saved to history?',
            a: 'Yes. We save the SHA-256 hash, verdict and analysis details under your account. The email text is also kept encrypted for 30 days so that only you can read it again in History, then it is deleted.',
          },
          {
            q: 'Can I download a forensic report for an email scan?',
            a: 'Yes. Once a scan finishes and returns a fileId and caseId, click "Download Forensic Report (.docx)" to generate the Word document.',
          },
        ]}
      />
    </div>
  );
}

function EmailResult({ result, text, onAgain, onHistory }) {
  const d = result.details || {};
  const riskScore = Math.min(Math.max(Number(d.riskScore ?? d.score ?? 0), 0), 98); // never 100: no checker can be completely sure
  const urgency = d.urgencyKeywords || [];
  const links = d.maliciousLinks || d.urlResults || [];
  const urlsAnalyzed = d.urlsAnalyzed ?? d.urls_analyzed ?? links.length;
  const attachments = d.attachments || d.dangerousAttachments || [];
  const impersonation = Boolean(d.impersonationDetected);
  const brand = d.brandTargeted || 'a known brand';

  const tone = isPhish(result.verdict) ? TONE.danger : result.verdict === 'suspicious' ? TONE.warning : result.verdict === 'safe' ? TONE.success : TONE.warning;
  const headline = d.error
    ? 'Analysis could not be completed'
    : isPhish(result.verdict)
    ? 'Phishing email'
    : result.verdict === 'suspicious'
    ? 'Suspicious email'
    : result.verdict === 'safe'
    ? 'No phishing signs found'
    : 'Uncertain — check this email carefully';
  const severity = riskScore >= 80 ? 'CRITICAL RISK' : riskScore >= 60 ? 'HIGH RISK' : riskScore >= 35 ? 'MEDIUM RISK' : 'LOW RISK';

  const summary = d.error ? `The email models could not analyse this text: ${d.error}` : null;

  const mitre = [];
  if (result.verdict !== 'safe' && !d.error) {
    if (links.length || urlsAnalyzed) mitre.push('T1566.002 · Spearphishing Link');
    if (attachments.length) mitre.push('T1566.001 · Spearphishing Attachment');
    if (impersonation) mitre.push('T1656 · Impersonation');
  }

  return (
    <ResultCard>
      <ResultColumns
        left={
          <ResultSection title="Email with warning signs highlighted">
            <HighlightedEmail text={text} keywords={urgency} badLinks={links} />
            <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', marginTop: '10px', fontSize: '12px', color: 'var(--text-secondary)' }}>
              <Legend color={TONE.warning} label="Pressure words" />
              <Legend color={TONE.danger} label="Risky link" />
              <Legend color="var(--accent)" label="Other link" />
            </div>
          </ResultSection>
        }
        right={
          <>
            <VerdictHeader
              headline={headline}
              color={d.error ? TONE.neutral : tone}
              score={d.error ? null : riskScore}
              scoreTitle="Risk score"
              chip={d.error ? null : severity}
              notes={[summary]}
            />

            <WhyList reasons={emailReasons(result)} />

            <div style={{ marginTop: '22px' }}>
              <ScoreBar label="Risk score" value={riskScore} fill={tone} />
            </div>

            <ResultSection title="Signals" style={{ marginTop: '14px' }}>
              <InfoRow
                label="Pressure / urgency words"
                value={urgency.length ? `${urgency.length} found` : 'None'}
                color={urgency.length ? TONE.warning : TONE.success}
                why="Words that rush or scare you. Each one adds to the risk score."
              />
              <InfoRow label="Brand impersonation" value={impersonation ? brand : 'None'} color={impersonation ? TONE.danger : TONE.success} why="A company name used together with a greeting like &quot;Dear customer&quot;." />
              {d.sender && !d.error && <SenderRow s={d.sender} />}
              <InfoRow
                label="Links"
                value={`${links.length} risky of ${urlsAnalyzed}`}
                color={links.length ? TONE.danger : TONE.success}
                why="Every link is checked by our link model. The riskiest one counts."
              />
              <InfoRow
                label="Dangerous attachments"
                value={attachments.length ? attachments.map((a) => (typeof a === 'object' ? a.name || 'file' : a)).join(', ') : 'None'}
                color={attachments.length ? TONE.danger : TONE.success}
                why="File types that can carry viruses, such as .exe, .js or .zip."
              />
              {d.aiOpinion?.available && (
                <InfoRow
                  label="AI text model"
                  value={`${{ legitimate: 'Looks legitimate', fraud: 'Looks like fraud', spam: 'Looks like spam' }[d.aiOpinion.rawLabel] || 'Unsure'} · ${Math.round(d.aiOpinion.confidence)}%`}
                  color={d.aiRaised ? TONE.danger : d.aiOpinion.rawLabel === 'legitimate' ? TONE.success : TONE.warning}
                  why="Reads the wording. It can raise the result when it is at least 80% sure of fraud, but never lower it."
                />
              )}
            </ResultSection>

            {links.length > 0 && (
              <ResultSection title="Risky links">
                {links.map((l, i) => {
                  const obj = typeof l === 'object' && l !== null;
                  return (
                    <ScoreBar
                      key={i}
                      label={<span style={{ fontFamily: 'monospace', fontSize: '12px' }}>{obj ? l.url : String(l)}</span>}
                      value={obj ? l.score : 100}
                      compact
                    />
                  );
                })}
              </ResultSection>
            )}

            {mitre.length > 0 && (
              <ResultSection title="MITRE ATT&CK techniques">
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {mitre.map((m) => (
                    <span
                      key={m}
                      style={{
                        border: '1px solid var(--accent)',
                        color: 'var(--accent)',
                        padding: '4px 10px',
                        borderRadius: '999px',
                        fontSize: '11px',
                        fontWeight: 600,
                        fontFamily: 'monospace',
                      }}
                    >
                      {m}
                    </span>
                  ))}
                </div>
              </ResultSection>
            )}

            <Disclaimer>
              Never reply with passwords or codes, and open the real website or app yourself instead of clicking links in unexpected emails.
            </Disclaimer>
          </>
        }
      />

      <ForensicMeta caseId={result.caseId} hash={result.fileHash} />
      <ResultActions againLabel="Scan Another Email" onAgain={onAgain} onHistory={onHistory} result={result} />
    </ResultCard>
  );
}

function SenderRow({ s }) {
  const lies = s.nameDomain || s.lookalike || s.nameBrand;
  const view =
    s.status === 'failed'
      ? { value: 'Failed', color: TONE.danger, why: 'The address shown may be faked.' }
      : lies
      ? { value: 'Does not match', color: TONE.danger, why: 'The sender uses a name that does not fit the real address.' }
      : s.status === 'passed'
      ? { value: 'Address confirmed', color: TONE.success, why: 'This proves the address, not that the sender is honest.' }
      : s.status === 'unproven'
      ? { value: 'Not proven', color: TONE.warning, why: 'The sender\'s mail service gave no proof. Some small senders never set this up.' }
      : { value: 'Not checked', color: 'var(--text-muted)', why: 'Copied text does not show who really sent it. Upload the email file or use "From my inbox".' };
  const tests = ['spf', 'dkim', 'dmarc'].filter((k) => s[k]).map((k) => `${k.toUpperCase()} ${s[k]}`);
  return <InfoRow label="Sender check" value={view.value} color={view.color} why={tests.length ? `${view.why} (${tests.join(', ')})` : view.why} />;
}

function Legend({ color, label }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
      <span style={{ width: '10px', height: '10px', borderRadius: '3px', background: color }} />
      {label}
    </span>
  );
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function HighlightedEmail({ text, keywords, badLinks }) {
  const bad = new Set(badLinks.map((l) => (typeof l === 'object' && l !== null ? l.url : String(l))));
  const kw = keywords.filter(Boolean).map(escapeRe);
  const pattern = new RegExp(`(https?://[^\\s<>"']+|www\\.[^\\s<>"']+${kw.length ? `|${kw.join('|')}` : ''})`, 'gi');
  const parts = (text || '').split(pattern);

  return (
    <div
      style={{
        maxHeight: '420px',
        overflowY: 'auto',
        padding: '16px',
        background: 'var(--bg-elevated, var(--input-bg))',
        border: '1px solid var(--border)',
        borderRadius: '12px',
        color: 'var(--text-primary)',
        fontSize: '13px',
        lineHeight: 1.7,
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
      }}
    >
      {parts.map((p, i) => {
        if (!p) return null;
        const isLink = /^(https?:\/\/|www\.)/i.test(p);
        if (isLink) {
          const risky = bad.has(p) || [...bad].some((b) => b && (p.startsWith(b) || b.startsWith(p)));
          return (
            <span
              key={i}
              style={{
                color: risky ? TONE.danger : 'var(--accent)',
                background: risky ? 'rgba(239,68,68,0.12)' : 'transparent',
                fontFamily: 'monospace',
                fontWeight: 600,
                borderRadius: '4px',
                padding: '0 2px',
                textDecoration: 'underline',
              }}
            >
              {p}
            </span>
          );
        }
        if (kw.length && new RegExp(`^(${kw.join('|')})$`, 'i').test(p)) {
          return (
            <mark key={i} style={{ background: 'rgba(245,158,11,0.25)', color: 'inherit', borderRadius: '4px', padding: '0 2px' }}>
              {p}
            </mark>
          );
        }
        return <React.Fragment key={i}>{p}</React.Fragment>;
      })}
    </div>
  );
}
