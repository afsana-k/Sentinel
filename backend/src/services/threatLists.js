// Public lists of dangerous links: VirusTotal (about 90 security companies) and URLhaus (malware links).
// Both are free but need a key in backend/.env: VIRUSTOTAL_API_KEY and URLHAUS_AUTH_KEY.
// VirusTotal's free plan allows 500 checks a day and 4 a minute, for non-commercial use.
//
// Links are only looked up, never submitted: submitted links can be seen by other VirusTotal users.
// Every answer has a status, so the page can say when a check did not run:
//   flagged | clear | unknown (not in their records) | off (no key) | limit | failed | skipped
const axios = require('axios');

const key = (name) => {
  const v = (process.env[name] || '').trim();
  return /^your|_here$/i.test(v) ? '' : v;
};

// Links that carry someone's personal code (password reset, login, invitation...) are not sent out in full.
const PRIVATE_NAME = /(token|code|key|sig|signature|passw|pwd|reset|session|sid|auth|otp|secret|invite|ticket|email|mail|user)/i;
function hasPrivateCode(parsed) {
  if (parsed.username || parsed.password) return true;
  for (const [name, value] of parsed.searchParams) {
    if (value && (PRIVATE_NAME.test(name) || /@/.test(value) || /^[\w-]{24,}$/.test(value))) return true;
  }
  if (/(token|code|key|auth)=/i.test(parsed.hash)) return true;
  return parsed.pathname.split('/').some((p) => /^[\w-]{24,}$/.test(p) && /\d/.test(p) && /[a-z]/i.test(p) && !/-[a-z]+-/i.test(p));
}

const remembered = new Map(); // link -> { at, answer }: scanning the same link again doesn't use up the daily limit
const REMEMBER_MS = 6 * 60 * 60 * 1000;

exports.checkVirusTotal = async (link) => {
  const apiKey = key('VIRUSTOTAL_API_KEY');
  if (!apiKey) return { status: 'off' };
  try {
    const parsed = new URL(link);
    const siteOnly = hasPrivateCode(parsed);
    parsed.hash = '';
    const asked = siteOnly ? `${parsed.protocol}//${parsed.host}/` : parsed.href;

    const old = remembered.get(asked);
    if (old && Date.now() - old.at < REMEMBER_MS) return old.answer;

    const id = Buffer.from(asked).toString('base64url');
    const res = await axios.get(`https://www.virustotal.com/api/v3/urls/${id}`, {
      headers: { 'x-apikey': apiKey },
      timeout: 8000,
      validateStatus: (s) => s === 200 || s === 404 || s === 429,
    });
    if (res.status === 429) return { status: 'limit' };

    let answer = { status: 'unknown', siteOnly };
    const stats = res.data?.data?.attributes?.last_analysis_stats;
    if (res.status === 200 && stats) {
      const total = ['malicious', 'suspicious', 'harmless', 'undetected'].reduce((n, k) => n + (Number(stats[k]) || 0), 0);
      const flagged = (Number(stats.malicious) || 0) + (Number(stats.suspicious) || 0);
      if (total) answer = { status: flagged ? 'flagged' : 'clear', flagged, total, siteOnly };
    }
    if (remembered.size > 2000) remembered.clear();
    remembered.set(asked, { at: Date.now(), answer });
    return answer;
  } catch (err) {
    console.warn('  ⚠️ VirusTotal check failed:', err.response?.status || err.code || err.message);
    return { status: 'failed' };
  }
};

exports.checkURLhaus = async (link) => {
  const authKey = key('URLHAUS_AUTH_KEY');
  if (!authKey) return { status: 'off' };
  try {
    if (hasPrivateCode(new URL(link))) return { status: 'skipped' };
    const res = await axios.post('https://urlhaus-api.abuse.ch/v1/url/', new URLSearchParams({ url: link }), {
      headers: { 'Auth-Key': authKey },
      timeout: 8000,
    });
    if (res.data?.query_status === 'ok') {
      return {
        status: 'flagged',
        threat: String(res.data.threat || 'malware').replace(/_/g, ' '),
        tags: Array.isArray(res.data.tags) ? res.data.tags.slice(0, 5) : [],
      };
    }
    return { status: res.data?.query_status === 'no_results' ? 'clear' : 'failed' };
  } catch (err) {
    console.warn('  ⚠️ URLhaus check failed:', err.response?.status || err.code || err.message);
    return { status: 'failed' };
  }
};
