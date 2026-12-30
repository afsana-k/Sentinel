import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';
import BackButton from '../components/BackButton';
import InfoSection from '../components/InfoSection';
import ScanProgress from '../components/ScanProgress';
import { useLoading } from '../context/LoadingContext';
import {
  TONE,
  ToolGrid,
  SidePanel,
  Chips,
  DashedArea,
  BigIcon,
  SmallButton,
  ErrorBanner,
  ResultCard,
  ResultColumns,
  VerdictHeader,
  ResultSection,
  ScoreBar,
  InfoRow,
  WhyList,
  Disclaimer,
  ForensicMeta,
  ResultActions,
  Icon,
} from '../components/ScanUI';

const EXAMPLES = ['http://paypa1-secure-login.tk/verify', 'https://www.wikipedia.org'];

const VERDICTS = {
  malicious: { headline: 'Malicious link', tone: TONE.danger },
  suspicious: { headline: 'Suspicious link', tone: TONE.warning },
  safe: { headline: 'No threats found', tone: TONE.success },
  invalid: { headline: 'Not a valid URL', tone: TONE.neutral },
};

export default function UrlScannerPage() {
  const navigate = useNavigate();
  const [url, setUrl] = useState('');
  const [scannedUrl, setScannedUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const { setIsLoading } = useLoading();

  const handleScan = async (e) => {
    e?.preventDefault();
    const target = url.trim();
    if (!target) return;

    setLoading(true);
    setIsLoading(true);
    setError('');
    setResult(null);

    try {
      const res = await api.post('/detect/url', { url: target });
      setScannedUrl(target);
      setResult(res.data);
    } catch (err) {
      setError(err.response?.data?.message || 'URL scan failed.');
    } finally {
      setLoading(false);
      setIsLoading(false);
    }
  };

  // Enter or Space (outside a text box or button) starts the scan once something is entered
  useEffect(() => {
    if (!(url.trim() && !loading && !result)) return undefined;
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
  }, [url, loading, result]);

  const pasteUrl = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setUrl(text.trim());
      document.activeElement?.blur(); // so Enter/Space start the scan instead of pasting again
    } catch {
      setError('Your browser blocked clipboard access. Click the box and press Ctrl+V instead.');
    }
  };

  const reset = () => {
    setResult(null);
    setUrl('');
    setScannedUrl('');
    setError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div style={{ padding: '48px 0' }}>
      <div style={{ maxWidth: '1000px', margin: '0 auto', padding: '0 24px' }}>
        <BackButton />

        <h1 style={{ color: 'var(--text-primary)', fontSize: '32px', fontWeight: 700, marginBottom: '12px', textAlign: 'center', letterSpacing: '-0.02em' }}>
          URL Threat Scanner
        </h1>
        <p style={{ color: 'var(--text-secondary)', textAlign: 'center', fontSize: '15px', maxWidth: '640px', margin: '0 auto 40px' }}>
          Check any link against our Random Forest ML model, 14 heuristic patterns, and Google Safe Browsing threat intelligence.
        </p>

        <ErrorBanner message={error} />

        {/* ===== TOOL ===== */}
        <ToolGrid
          side={
            <SidePanel
              items={[
                { icon: <Icon.Brain />, title: 'Machine-learning model', desc: 'Random Forest trained on about 8,200 labelled links, reading 52 clues in the link itself' },
                { icon: <Icon.Search />, title: '14 warning patterns', desc: 'Tricks scammers use to disguise where a link really goes' },
                { icon: <Icon.Shield />, title: 'Google Safe Browsing', desc: 'Known dangerous sites, the same list used by Chrome and Firefox' },
              ]}
              footer={
                <Chips
                  label="Common tricks it looks for"
                  items={['Look-alike brands', 'URL shorteners', 'IP-address hosts', 'Punycode', 'Free domains (.tk, .xyz)', 'Many subdomains']}
                />
              }
            />
          }
        >
          <form onSubmit={handleScan} style={{ height: '100%' }}>
            <DashedArea minHeight="240px">
              <BigIcon>
                <Icon.Link size={26} />
              </BigIcon>
              <div style={{ color: 'var(--text-primary)', fontSize: '19px', fontWeight: 700, marginBottom: '12px' }}>
                Paste a link to check
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  width: '100%',
                  maxWidth: '560px',
                  padding: '6px 6px 6px 14px',
                  background: 'var(--bg-elevated, var(--input-bg))',
                  border: '1px solid var(--border)',
                  borderRadius: '12px',
                  boxShadow: 'var(--shadow-sm)',
                  marginBottom: '14px',
                }}
              >
                <span style={{ color: 'var(--text-muted)', display: 'flex' }}>
                  <Icon.Link size={18} />
                </span>
                <input
                  type="text"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://example.com/login"
                  aria-label="URL to scan"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    padding: '10px 0',
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-primary)',
                    fontSize: '15px',
                    outline: 'none',
                    fontFamily: 'monospace',
                  }}
                />
                <button type="submit" className="btn-primary" disabled={loading || !url.trim()} style={{ minWidth: '120px' }}>
                  {loading ? 'Scanning…' : 'Scan URL'}
                </button>
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center', marginBottom: '16px' }}>
                <SmallButton onClick={pasteUrl}>
                  <Icon.Clipboard size={14} /> Paste link
                </SmallButton>
                {url && (
                  <SmallButton onClick={() => setUrl('')}>✕ Clear</SmallButton>
                )}
              </div>

              <div style={{ color: 'var(--text-muted)', fontSize: '12px' }}>
                Try an example:{' '}
                {EXAMPLES.map((ex, i) => (
                  <React.Fragment key={ex}>
                    {i > 0 && ' · '}
                    <button
                      type="button"
                      onClick={() => setUrl(ex)}
                      style={{ background: 'none', border: 'none', padding: 0, color: 'var(--accent)', cursor: 'pointer', fontSize: '12px', fontFamily: 'monospace' }}
                    >
                      {ex}
                    </button>
                  </React.Fragment>
                ))}
              </div>
            </DashedArea>
          </form>
        </ToolGrid>

        {loading && (
          <ScanProgress
            title="Scanning link…"
            subtitle="Random Forest model · pattern checks · Google Safe Browsing"
            expected="2–5s"
            stageMs={800}
            stages={[
              'Reading the link',
              'Random Forest model (52 link clues)',
              'Pattern checks (lookalikes, shorteners)',
              'Google Safe Browsing lookup',
              'Generating case ID',
            ]}
          />
        )}

        {/* ===== RESULT ===== */}
        {result && <UrlResult result={result} scannedUrl={scannedUrl} onAgain={reset} onHistory={() => navigate('/history')} />}
      </div>

      {/* ===== EDUCATIONAL CONTENT ===== */}
      <InfoSection
        title="Understanding URL Threats"
        subtitle="How cybercriminals weaponize links — and how to spot them"
        cards={[
          {
            icon: 'hook',
            title: 'What Is Phishing?',
            desc: 'Phishing is a social engineering attack where criminals impersonate trusted entities (banks, brands, colleagues) to trick you into revealing credentials or clicking malicious links.',
          },
          {
            icon: 'alert',
            title: 'The Cost of One Click',
            desc: 'A single malicious link can install ransomware, steal credentials, leak data, or lead to account takeover. Phishing is one of the most common ways attackers get in.',
          },
          {
            icon: 'chip',
            title: 'Our ML Model',
            desc: 'Our Random Forest classifier (400 decision trees) was trained on about 8,200 labelled links from a public phishing dataset. For each scan it reads 52 clues in the link: length, characters, domain ending, brand names, and more.',
          },
          {
            icon: 'search',
            title: '14 Heuristic Patterns',
            desc: 'In parallel, we scan for URL shorteners, punycode domains, free TLDs (.tk, .xyz), IP addresses as hosts, brand impersonation, and combinations of suspicious signals.',
          },
          {
            icon: 'shield',
            title: 'Public Threat Lists',
            desc: 'We also check Google Safe Browsing, VirusTotal (which combines many security companies) and URLhaus (malware links). If one cannot be reached, the scan continues and the result says so.',
          },
          {
            icon: 'target',
            title: 'Confidence-Based Fusion',
            desc: 'If Safe Browsing, URLhaus or at least three VirusTotal companies report the link, it is marked malicious. If the model is confident (75% or more) and a warning pattern agrees, we follow the model. If no pattern agrees, we show Suspicious instead. In between, the scores are blended.',
          },
        ]}
        tips={[
          'Hover over a link before clicking — the real URL appears in the browser status bar.',
          'Watch for misspelled brand names: "paypa1.com", "amaz0n.net", "microsft.com".',
          'Legitimate sites use HTTPS — but HTTPS alone doesn\'t mean safe. Phishing sites often use HTTPS too.',
          'Be wary of URLs with excessive hyphens, numbers, or random strings.',
          'Never enter credentials on a page reached via email link. Open the site directly instead.',
          'Free TLDs (.tk, .ml, .ga, .cf, .gq) have extremely high abuse rates — treat with caution.',
          'Shortened URLs (bit.ly, tinyurl) hide destinations. Expand them first with a preview tool.',
        ]}
        faqs={[
          { q: 'How does the ML model work?', a: 'It is a Random Forest: 400 decision trees that vote on whether a link looks like phishing. It was trained on about 8,200 labelled links, using the same 52 clues it reads from your link. On 2,988 links from websites it had never seen, it was right 88% of the time: it caught 90% of phishing links and wrongly flagged 14% of safe ones. It can still be wrong both ways, so treat its score as one signal among several.' },
          { q: 'What happens if the ML model is unavailable?', a: 'We automatically fall back to heuristics and the public threat lists. The verdict is still generated, just with lower overall confidence.' },
          { q: 'Why do some URLs show "Suspicious" or "Inconclusive"?', a: 'Mixed signals are normally shown as "Suspicious": for example, when the model is worried but no warning pattern agrees. "Inconclusive" appears only when the scan itself could not be completed.' },
          { q: 'Is my URL logged somewhere?', a: 'Yes, in your own history: we save the link, its SHA-256 hash, the verdict and the time. Other users cannot see your scans, and the admin pages show only the hash, not the link. The link is also looked up with Google Safe Browsing, VirusTotal and URLhaus. If it seems to carry a private code, such as a password reset link, VirusTotal gets only the website address and URLhaus gets nothing.' },
          { q: 'Can I scan URLs that require login?', a: 'Our scanner analyzes the URL itself, not the page content. Login-gated URLs are analyzed as-is. For deep analysis of the page, we\'d need to crawl it — which is planned but not available yet.' },
          { q: 'What about QR codes or shortened links?', a: 'Paste the shortened URL here. We flag it as a shortener (+15 to score) and analyze its structure. To see the destination, expand it first with a tool like checkshorturl.com.' },
        ]}
      />
    </div>
  );
}

// what to show for VirusTotal and URLhaus, including when a check did not run
function listStatus(list) {
  const muted = 'var(--text-muted)';
  switch (list.status) {
    case 'flagged':
      return { value: list.total ? `Flagged by ${list.flagged} of ${list.total}` : 'Listed as dangerous', color: list.total && list.flagged < 3 ? TONE.warning : TONE.danger, why: !list.total ? 'It is in their list of links that spread malware.' : list.flagged < 3 ? 'One or two reports can be a mistake, so this alone means suspicious.' : 'Three or more companies agree, so this counts as confirmed.' };
    case 'clear':
      return { value: list.total ? `0 of ${list.total} flagged ${list.siteOnly ? 'the site' : 'it'}` : 'Not listed', color: TONE.success, why: list.siteOnly ? 'Only the website address was checked, because the link may hold a private code.' : 'No reports about it so far.' };
    case 'unknown':
      return { value: 'Not seen before', color: muted, why: 'Nobody has checked this link there yet, so it is neither good nor bad news.' };
    case 'off':
      return { value: 'Not set up', color: muted, why: 'This check did not run, so it says nothing about the link.' };
    case 'limit':
      return { value: 'Free limit reached, not checked', color: muted, why: 'The free plan allows 4 checks a minute and 500 a day. Try again later.' };
    case 'skipped':
      return { value: 'Skipped (private link)', color: muted, why: 'The link may hold a private code, so it was not sent out.' };
    default:
      return { value: 'Could not be checked', color: muted, why: 'The service did not answer, so this check says nothing about the link.' };
  }
}

function UrlResult({ result, scannedUrl, onAgain, onHistory }) {
  const d = result.details || {};
  const v = VERDICTS[result.verdict] || { headline: 'Uncertain — check this link carefully', tone: TONE.warning };
  const score = Math.min(Math.max(Number(d.score) || 0, 0), 100);
  const categories = d.threatsByCategory || [];
  const gsbFlagged = Number(d.gsbScore) > 0;
  const gsb = d.trustedSite
    ? { text: 'Not needed (known site)', color: 'var(--text-muted)', why: 'This address is on our own list of well-known sites.' }
    : d.hasSafeBrowsing === false
    ? { text: 'Not set up', color: 'var(--text-muted)', why: 'This check did not run, so it says nothing about the link.' }
    : d.gsbFailed
    ? { text: 'Could not be checked', color: 'var(--text-muted)', why: 'Google did not answer, so this check says nothing about the link.' }
    : gsbFlagged
    ? { text: 'Listed as dangerous', color: TONE.danger, why: 'Google has reported this link as harmful.' }
    : { text: 'Not listed', color: TONE.success, why: 'Google has no report about it. Brand-new scam links may not be listed yet.' };

  return (
    <ResultCard>
      <ResultColumns
        left={
          <>
            <ResultSection title="Link details">
              <div
                style={{
                  padding: '12px 14px',
                  background: 'var(--bg-elevated, var(--input-bg))',
                  border: '1px solid var(--border)',
                  borderRadius: '10px',
                  fontFamily: 'monospace',
                  fontSize: '13px',
                  color: 'var(--text-primary)',
                  wordBreak: 'break-all',
                  marginBottom: '10px',
                }}
              >
                {scannedUrl}
              </div>
              {d.domain && <InfoRow label="Domain" value={d.domain} mono />}
              {d.protocol && (
                <InfoRow
                  label="Connection"
                  value={String(d.protocol).replace(':', '').toLowerCase() === 'https' ? 'HTTPS (encrypted)' : `${String(d.protocol).replace(':', '').toUpperCase()} (not encrypted)`}
                  color={String(d.protocol).replace(':', '').toLowerCase() === 'https' ? TONE.success : TONE.warning}
                />
              )}
              <InfoRow label="Warning signs found" value={d.threatCount || 0} color={d.threatCount > 0 ? TONE.warning : TONE.success} />
            </ResultSection>

            <ResultSection title="What we found">
              {categories.length === 0 ? (
                <div style={{ color: TONE.success, fontSize: '14px' }}>✓ No warning patterns found in this link.</div>
              ) : (
                categories.map((cat, i) => (
                  <div
                    key={i}
                    style={{
                      padding: '12px 14px',
                      background: 'var(--bg-elevated, var(--input-bg))',
                      borderLeft: `3px solid ${cat.label === 'Brand Impersonation' ? TONE.danger : TONE.warning}`,
                      borderRadius: '8px',
                      marginBottom: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                      <span style={{ color: 'var(--text-primary)', fontSize: '13px', fontWeight: 700 }}>{cat.label}</span>
                      {cat.totalScore > 0 && <span style={{ color: 'var(--text-muted)', fontSize: '11px', fontFamily: 'monospace' }}>+{cat.totalScore}</span>}
                    </div>
                    {(cat.items || []).map((item, j) => (
                      <div key={j} style={{ color: 'var(--text-secondary)', fontSize: '13px', padding: '2px 0' }}>
                        • {item}
                      </div>
                    ))}
                  </div>
                ))
              )}
            </ResultSection>
          </>
        }
        right={
          <>
            <VerdictHeader
              headline={v.headline}
              color={v.tone}
              score={result.verdict === 'invalid' ? null : score}
              scoreTitle="Overall risk score"
              notes={[
                d.mlAvailable === false && 'The machine-learning model was unavailable, so this result uses the pattern checks only.',
                d.hasSafeBrowsing === false && 'Google Safe Browsing is not set up, so known-dangerous lists were not checked.',
              ]}
            />

            <div style={{ marginTop: '26px' }}>
              <ScoreBar label="Overall risk" value={score} fill={v.tone} />
            </div>

            <WhyList reasons={d.reasons} />

            <div style={{ marginTop: '18px' }}>
              <ResultSection title="Checks">
                {d.siteMissing && <InfoRow label="Website" value="Not found" color={TONE.warning} why="No website answers at this address right now." />}
                {d.mlAvailable !== false && <ScoreBar label="Machine-learning model" value={d.mlScore} compact why="Our model compares 52 clues in the link with links it learned from." />}
                <ScoreBar label="Warning patterns" value={d.heuristicScore} compact why={d.heuristicScore > 0 ? 'Known tricks found in the link. They are listed under "What we found".' : 'None of the known tricks were found, such as link shorteners or fake brand names.'} />
                <InfoRow
                  label="Google Safe Browsing"
                  value={gsb.text}
                  color={gsb.color}
                  why={gsb.why}
                />
                {d.virusTotal && d.virusTotal.status !== 'limit' && <InfoRow label="VirusTotal" {...listStatus(d.virusTotal)} />}
                {d.urlhaus && <InfoRow label="URLhaus (malware links)" {...listStatus(d.urlhaus)} />}
              </ResultSection>
            </div>

            <Disclaimer>
              The scanner checks the link itself, not the page behind it. A clean result is a good sign, not a guarantee — never enter passwords on a page you reached from an unexpected message.
            </Disclaimer>
          </>
        }
      />

      <ForensicMeta caseId={result.caseId} hash={result.fileHash} />
      <ResultActions againLabel="Scan Another URL" onAgain={onAgain} onHistory={onHistory} result={result} />
    </ResultCard>
  );
}
