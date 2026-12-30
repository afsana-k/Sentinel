const axios = require('axios');
const { checkVirusTotal, checkURLhaus } = require('./threatLists');

// FIX 1: Added \b (word boundaries) so it doesn't match inside words like "chatgpt.com"
const PATTERNS = [
  { regex: /\b(bit\.ly|tinyurl\.com|goo\.gl|t\.co|ow\.ly|is\.gd|buff\.ly|shorturl|rebrand\.ly|cutt\.ly)\b/i, reason: 'URL shortener detected', category: 'obfuscation', score: 15 },
  { regex: /\.(tk|ml|ga|cf|gq|top|xyz|work|click|link|loan|download)(\/|$|\?)/i, reason: 'Low-reputation top-level domain', category: 'domain', score: 12 },
  { regex: /^https?:\/\/\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/, reason: 'Raw IP address instead of domain', category: 'domain', score: 20 },
  { regex: /@/, reason: 'Contains @ symbol (URL obfuscation)', category: 'obfuscation', score: 15 },
  { regex: /-{2,}/, reason: 'Multiple consecutive hyphens', category: 'domain', score: 10 },
  { regex: /(login|signin|sign-in|verify|verification|account|secure|update|confirm|banking|payment|wallet)/i, reason: 'Phishing-related keyword in URL', category: 'content', score: 12 },
  { regex: /\.(exe|zip|rar|scr|bat|cmd|vbs|js|jar|msi|apk|dmg)(\?|$)/i, reason: 'Dangerous file extension', category: 'malware', score: 25 },
  { regex: /xn--/, reason: 'Punycode domain (homoglyph attack)', category: 'domain', score: 25 },
  { regex: /(free-money|prize|winner|claim-now|urgent-action|act-now|verify-now|suspended)/i, reason: 'Malicious keyword detected', category: 'content', score: 20 },
];

// FIX 2: Instant Whitelist
const TRUSTED_DOMAINS = [
  'google.com', 'github.com', 'microsoft.com', 'apple.com',
  'amazon.com', 'wikipedia.org', 'youtube.com', 'linkedin.com',
  'facebook.com', 'twitter.com', 'x.com', 'netflix.com',
  'instagram.com', 'whatsapp.com', 'paypal.com', 'stripe.com',
  'unicef.org', 'programiz.com', 'w3schools.com', 'geeksforgeeks.org',
  'stackoverflow.com', 'leetcode.com', 'hackerrank.com',
  'chatgpt.com', 'openai.com', 'claude.ai', 'anthropic.com'
];

// Pages on trusted sites whose job is to send the visitor somewhere else (google.com/url?q=...).
const FORWARDER_PATH = /^\/(url|amp|aclk|redirect|redir|l\.php|flx\/warn|safety\/go|slink|linkshim|attribution_link)(\/|$)/i;
// Search and share pages mention another address without opening it.
const MENTION_PATH = /^\/(search|results|sharer|sharer\.php|share|sharearticle|sharing|intent|dialog\/share|embed)(\/|$)/i;
const MENTION_PARAM = /^(ref|referrer|referer|origin|source|via|utm_.*)$/i;
const MAX_FORWARDS = 3;

// Turns a link parameter into a full web address, or null if it isn't one.
function asWebAddress(value, allowBare) {
  let v = String(value).trim();
  for (let i = 0; i < 2 && /%[0-9a-f]{2}/i.test(v) && !/^https?:\/\//i.test(v); i++) {
    try { v = decodeURIComponent(v); } catch { break; }
  }
  v = v.replace(/\\/g, '/');
  if (/^\/\//.test(v)) v = 'http:' + v;
  else if (allowBare && /^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#:]|$)/i.test(v)) v = 'http://' + v;
  if (!/^https?:\/\//i.test(v)) return null;
  try { return new URL(v).href; } catch { return null; }
}

// Where does a link on a trusted site really lead?
// forwards: the trusted name proves nothing. targets: the real destinations, when they can be read.
function findForwarding(parsed) {
  const isForwarder = FORWARDER_PATH.test(parsed.pathname);
  const isLucky = parsed.searchParams.has('btnI'); // Google "I'm Feeling Lucky" jumps straight to a result
  if (!isForwarder && !isLucky && MENTION_PATH.test(parsed.pathname)) return { forwards: false, targets: [] };

  const site = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const targets = new Set();
  const amp = parsed.pathname.match(/^\/amp\/(s\/)?(.+)/i);
  if (amp) {
    const t = asWebAddress((amp[1] ? 'https://' : 'http://') + amp[2], true);
    if (t) targets.add(t);
  }
  for (const [name, value] of parsed.searchParams) {
    if (MENTION_PARAM.test(name)) continue;
    const t = asWebAddress(value, isForwarder);
    if (!t) continue;
    const host = new URL(t).hostname.toLowerCase();
    if (!isForwarder && (host === site || host === 'www.' + site)) continue; // back to the same site
    targets.add(t);
  }
  return { forwards: isForwarder || isLucky || targets.size > 0, targets: [...targets].slice(0, 5) };
}

const VT_CONFIRMED = 3; // security companies that must agree before VirusTotal alone makes a link malicious

const CATEGORY_LABELS = {
  obfuscation: 'Obfuscation',
  domain: 'Domain',
  content: 'Content',
  branding: 'Brand Impersonation',
  malware: 'Malware',
  technical: 'Technical',
  combination: 'Combination',
  ml: 'Machine Learning',
  blacklist: 'Threat Blacklist',
};

async function callMLModel(url) {
  try {
    const MODEL_URL = process.env.MODEL_API_URL || 'http://127.0.0.1:5001';
    const response = await axios.post(
      `${MODEL_URL}/predict-url`,
      { url },
      { timeout: 30000 }
    );

    return {
      success: true,
      verdict: response.data.verdict,
      confidence: response.data.confidence,
      phishingProbability: response.data.phishing_probability,
      legitimateProbability: response.data.legitimate_probability,
      ownProbability: response.data.model_probability, // the model's own opinion, before any fixed rules
      siteFound: response.data.site_found,
      clues: Array.isArray(response.data.clues) ? response.data.clues : [],
      brandLookalike: response.data.brand_lookalike === true,
    };
  } catch (err) {
    console.warn('  ⚠️ ML model unavailable:', err.message);
    return { success: false };
  }
}

async function checkSafeBrowsing(url) {
  const apiKey = process.env.SAFE_BROWSING_API_KEY;
  
  if (!apiKey || apiKey === 'your_key_here') {
    console.log(`🔑 Safe Browsing: API Key is MISSING or not loaded from .env!`);
    return null;
  }

  try {
    console.log(`🔑 Safe Browsing: Key loaded. Sending request to Google...`);
    const response = await axios.post(
      `https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${apiKey}`,
      {
        client: { clientId: 'sentinel-ai', clientVersion: '1.0' },
        threatInfo: {
          threatTypes: ['MALWARE', 'SOCIAL_ENGINEERING', 'UNWANTED_SOFTWARE', 'POTENTIALLY_HARMFUL_APPLICATION'],
          platformTypes: ['ANY_PLATFORM'],
          threatEntryTypes: ['URL'],
          threatEntries: [{ url }],
        },
      },
      { timeout: 8000 }
    );

    if (response.data.matches && response.data.matches.length > 0) {
      console.log(`🚨 Safe Browsing: GOOGLE FOUND A THREAT!`, response.data.matches);
      return { threats: response.data.matches.map((m) => m.threatType) };
    }
    
    console.log(`✅ Safe Browsing: Google says this URL is CLEAN.`);
    return null;
  } catch (err) {
    // THIS WILL SHOW US THE EXACT ERROR FROM GOOGLE
    console.error(`❌ Safe Browsing API Error:`, err.response ? err.response.data : err.message);
    return { failed: true };
  }
}
// Plain sentences that explain the verdict, most important first.
function explain({ verdict, ml, modelScore, findings, hostname, gsb, urlhaus, virusTotal, siteMissing }) {
  const why = [];
  if (gsb) why.push('Google Safe Browsing lists this link as dangerous.');
  if (urlhaus.status === 'flagged') why.push('URLhaus lists this link as spreading malware.');
  if (virusTotal.status === 'flagged') {
    why.push(`${virusTotal.flagged} of ${virusTotal.total} security companies on VirusTotal flagged this ${virusTotal.siteOnly ? 'site' : 'link'}.`);
  }
  if (siteMissing) {
    why.push(`No website was found at ${hostname}. It may be misspelled, offline or already taken down. Scam sites often disappear quickly.`);
  }
  const typed = hostname.match(/^(w|ww|wwww+|vvww|wvw|vwww)\./);
  if (typed) why.push(`The address starts with "${typed[1]}." instead of "www.", so check the spelling.`);
  if (ml.brandLookalike) why.push('It uses a well-known company name, but it is not that company\'s website.');

  const patterns = findings.filter((f) => !['blacklist', 'combination'].includes(f.category) && !f.notAPattern).map((f) => f.reason);
  if (patterns.length) why.push(`Warning signs in the link: ${patterns.slice(0, 4).join('; ')}.`);

  if (ml.success) {
    const clues = ml.clues.length ? ` What raised its score most: ${ml.clues.join(', ')}.` : '';
    if (modelScore >= 60) why.push(`Our model thinks it looks like phishing (${modelScore}%).${clues}`);
    else if (modelScore >= 35) why.push(`Our model is unsure about it (${modelScore}%).${clues}`);
    else why.push(`Our model thinks the link itself looks normal (${modelScore}% phishing).`);
  }
  if (verdict === 'suspicious' && !patterns.length && (siteMissing || modelScore >= 75) && virusTotal.status !== 'flagged') {
    why.push('Nothing else confirmed a threat, so we show Suspicious instead of Malicious.');
  }
  if (verdict === 'safe' && !gsb) {
    const lists = [virusTotal.status === 'clear' && 'VirusTotal', urlhaus.status === 'clear' && 'URLhaus'].filter(Boolean);
    if (lists.length) why.push(`Not reported as dangerous by ${lists.join(' or ')}.`);
  }
  return why;
}

// Instagram, Facebook, Google and newsletters add these to normal links to count clicks. They do not change which page
// opens, but the long random codes made safe links look like phishing. A value that could hold an address is kept.
const TRACKING_PARAM = /^(utm_[a-z_]+|fbclid|igshid?|igsh|gclid|gbraid|wbraid|dclid|msclkid|ttclid|twclid|li_fat_id|yclid|mc_cid|mc_eid|_hsenc|_hsmi)$/i;
function withoutTracking(link) {
  const [beforeHash, ...hash] = link.split('#');
  const at = beforeHash.indexOf('?');
  if (at < 0) return link;
  const kept = beforeHash.slice(at + 1).split('&').filter((part) => {
    const [name, ...value] = part.split('=');
    return !(TRACKING_PARAM.test(name) && /^[\w.~+-]*$/.test(value.join('=')));
  });
  return beforeHash.slice(0, at) + (kept.join('') ? `?${kept.join('&')}` : '') + (hash.length ? `#${hash.join('#')}` : '');
}

const scanUrl = async (url, depth = 0) => {
  try {
    let targetUrl = url.trim();
    if (!/^https?:\/\//i.test(targetUrl)) {
      targetUrl = 'http://' + targetUrl;
    }
    targetUrl = withoutTracking(targetUrl);

    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch (e) {
      return {
        verdict: 'invalid',
        confidence: 100,
        details: { threatTypes: ['Invalid URL format'], threatCount: 1, score: 0 },
      };
    }

    // CHECK WHITELIST FIRST (Fixes the ChatGPT bug entirely)
    const hostname = parsed.hostname.toLowerCase();
    let forwardFinding = null;
    let isTrusted = TRUSTED_DOMAINS.some(td => hostname === td || hostname === 'www.' + td);
    if (isTrusted) {
      const { forwards, targets } = findForwarding(parsed);
      if (targets.length && depth < MAX_FORWARDS) {
        // Judge the place the visitor ends up, not the trusted name in front of it.
        const results = await Promise.all(targets.map((t) => scanUrl(t, depth + 1)));
        const worst = results.reduce((a, b) => ((b.details.score ?? 50) > (a.details.score ?? 50) ? b : a));
        if (worst.verdict !== 'safe' && worst.details.threatTypes) {
          const reason = `This ${hostname} link forwards to ${worst.details.domain || 'another site'}`;
          const d = worst.details;
          const byCategory = d.threatsByCategory || [];
          const group = byCategory.find((c) => c.label === CATEGORY_LABELS.obfuscation);
          if (group) group.items.unshift(reason);
          else byCategory.unshift({ label: CATEGORY_LABELS.obfuscation, items: [reason], totalScore: 0 });
          d.threatsByCategory = byCategory;
          d.reasons = [`${reason}.`, ...(d.reasons || [])];
          d.threatTypes.unshift(reason);
          d.threatCount = d.threatTypes.length;
        }
        worst.details.forwardedFrom = hostname;
        return worst;
      }
      if (forwards) {
        isTrusted = false; // it sends people on, but we cannot read where to
        forwardFinding = { reason: `This ${hostname} link forwards to a hidden address`, category: 'obfuscation', score: 15 };
      }
    }
    if (isTrusted) {
      console.log(`  ✅ Domain is whitelisted: ${hostname}`);
      return {
        verdict: 'safe',
        confidence: 99,
        details: {
          score: 1,
          mlScore: 1,
          mlVerdict: 'safe',
          mlAvailable: true,
          heuristicScore: 0,
          gsbScore: 0,
          urlhausScore: 0,
          reasons: [`${hostname} is on our list of well-known sites, and the link does not send you anywhere else.`],
          trustedSite: true, // on our own list of known sites, so the public lists were not asked
          threatCount: 0,
          threatTypes: [],
          threatsByCategory: [],
          domain: hostname,
          protocol: parsed.protocol,
          path: parsed.pathname,
          hasSafeBrowsing: !!process.env.SAFE_BROWSING_API_KEY,
        },
      };
    }

    console.log(`  🤖 Calling ML model for: ${targetUrl}`);
    const mlResult = await callMLModel(targetUrl);

    let mlScore = 0;
    let mlVerdict = null;
    let modelScore = 0; // what the model itself said; mlScore can also be a fixed value, e.g. for a missing website
    if (mlResult.success) {
      mlScore = Math.round(mlResult.phishingProbability * 100);
      mlVerdict = mlResult.verdict;
      modelScore = Math.round((mlResult.ownProbability ?? mlResult.phishingProbability) * 100);
      console.log(`  ✅ ML: ${mlVerdict} (${mlScore}%)`);
    }

    const findings = forwardFinding ? [forwardFinding] : [];
    let heuristicScore = forwardFinding ? forwardFinding.score : 0;

    // The public threat lists are asked at the same time, so one slow list doesn't hold up the others.
    const [gsbResult, urlhaus, virusTotal] = await Promise.all([
      checkSafeBrowsing(targetUrl),
      checkURLhaus(targetUrl),
      checkVirusTotal(targetUrl),
    ]);

    let gsbScore = 0;
    if (gsbResult?.threats) {
      findings.push({ reason: `Google Safe Browsing: ${gsbResult.threats.join(', ')}`, category: 'blacklist', score: 50 });
      gsbScore = 50;
    }

    let urlhausScore = 0;
    if (urlhaus.status === 'flagged') {
      const tags = urlhaus.tags.length > 0 ? ` (${urlhaus.tags.join(', ')})` : '';
      findings.push({ reason: `URLhaus Blacklist: ${urlhaus.threat}${tags}`, category: 'blacklist', score: 50 });
      urlhausScore = 50;
    }

    // One or two companies can be wrong, so that only makes a link suspicious. Three or more count as confirmed.
    let vtScore = 0;
    if (virusTotal.status === 'flagged') {
      vtScore = virusTotal.flagged >= VT_CONFIRMED ? 50 : 20;
      findings.push({
        reason: `VirusTotal: ${virusTotal.flagged} of ${virusTotal.total} security companies flagged this ${virusTotal.siteOnly ? 'site' : 'link'}`,
        category: 'blacklist',
        score: vtScore,
      });
    }
    const listedAsDangerous = gsbScore > 0 || urlhausScore > 0 || vtScore >= 50;

    PATTERNS.forEach(({ regex, reason, category, score: s }) => {
      if (regex.test(targetUrl)) {
        findings.push({ reason, category, score: s });
        heuristicScore += s;
      }
    });

    const brands = ['paypal', 'apple', 'microsoft', 'amazon', 'google', 'netflix', 'facebook', 'instagram', 'whatsapp', 'bank', 'dubai', 'emirates', 'etisalat', 'adcb', 'fab', 'unicef', 'w3schools'];
    const officialTlds = ['.com', '.org', '.net', '.ae', '.co.uk', '.io', '.gov'];

    for (const brand of brands) {
      if (hostname.includes(brand)) {
        const isOfficial = officialTlds.some(tld => hostname === `${brand}${tld}` || hostname.endsWith(`.${brand}${tld}`));
        
        if (!isOfficial) {
          findings.push({
            reason: `Brand name '${brand}' in non-official domain`,
            category: 'branding',
            score: 25,
          });
          heuristicScore += 25;
          break;
        }
      }
    }

    if (targetUrl.length > 100) {
      findings.push({ reason: 'Unusually long URL', category: 'obfuscation', score: 10 });
      heuristicScore += 10;
    }

    if (parsed.protocol !== 'https:') {
      findings.push({ reason: 'Not using HTTPS', category: 'technical', score: 8 });
      heuristicScore += 8;
    }

    const subdomainParts = parsed.hostname.split('.').filter((p) => p.length > 0);
    if (subdomainParts.length > 4) {
      findings.push({ reason: `Excessive subdomains (${subdomainParts.length})`, category: 'domain', score: 15 });
      heuristicScore += 15;
    }

    heuristicScore = Math.min(heuristicScore, 100);

    const uniqueCategories = new Set(findings.map((f) => f.category));
    if (uniqueCategories.size >= 3) {
      findings.push({
        reason: `Multiple threat categories detected (${uniqueCategories.size})`,
        category: 'combination',
        score: 20,
      });
      heuristicScore += 20;
    }

    let finalScore;
    if (mlResult.success) {
      if (listedAsDangerous) {
        finalScore = Math.max(mlScore, heuristicScore, gsbScore, urlhausScore, 95);
        console.log(`  🚨 Threat Intel Override: Malicious URL confirmed by API.`);
      } else if (mlScore >= 75) {
        if (heuristicScore === 0) {
          finalScore = 45;
          console.log(`  🎯 ML high (${mlScore}%) but 0 heuristics — capping at Suspicious`);
        } else {
          finalScore = Math.max(mlScore, heuristicScore);
          console.log(`  🎯 ML high confidence: ${mlScore}% — using max(ML, Heuristics)`);
        }
      } else if (mlScore <= 25) {
        finalScore = Math.min(Math.round(mlScore + heuristicScore / 4), 30);
      } else {
        finalScore = Math.round(0.5 * mlScore + 0.4 * Math.min(heuristicScore, 100) + 0.1 * (gsbScore + urlhausScore));
      }
    } else {
      finalScore = Math.min(heuristicScore + gsbScore + urlhausScore, 100);
    }

    if (listedAsDangerous) finalScore = Math.max(finalScore, 95);
    else if (vtScore > 0) finalScore = Math.max(finalScore, 35);
    if (forwardFinding) finalScore = Math.max(finalScore, 35); // unknown destination: never call it safe
    finalScore = Math.min(finalScore, 100);

    let verdict;
    if (finalScore >= 60) verdict = 'malicious';
    else if (finalScore >= 35) verdict = 'suspicious';
    else verdict = 'safe';

    // Shown as a warning sign. The score already counts it, so it adds nothing here.
    const siteMissing = mlResult.success && mlResult.siteFound === false;
    if (siteMissing) {
      findings.push({ reason: 'No website was found at this address', category: 'domain', score: 0, notAPattern: true });
    }

    const threatsByCategory = {};
    findings.forEach((f) => {
      if (!threatsByCategory[f.category]) {
        threatsByCategory[f.category] = {
          label: CATEGORY_LABELS[f.category] || f.category,
          items: [],
          totalScore: 0,
        };
      }
      threatsByCategory[f.category].items.push(f.reason);
      threatsByCategory[f.category].totalScore += f.score;
    });

    const confidence =
      finalScore >= 60 ? finalScore : finalScore >= 35 ? 50 + (finalScore - 35) : 100 - finalScore;

    return {
      verdict,
      confidence: Math.min(Math.round(confidence), 100),
      details: {
        score: finalScore,
        reasons: explain({
          verdict, ml: mlResult, modelScore, findings, hostname, gsb: gsbScore > 0, urlhaus, virusTotal, siteMissing,
        }),
        siteMissing,
        mlScore: modelScore,
        mlVerdict,
        mlAvailable: mlResult.success,
        heuristicScore: Math.min(heuristicScore, 100),
        gsbScore,
        urlhausScore,
        gsbFailed: Boolean(gsbResult?.failed),
        urlhaus,
        virusTotal,
        threatCount: findings.length,
        threatTypes: findings.map((f) => f.reason),
        threatsByCategory: Object.values(threatsByCategory),
        domain: parsed.hostname,
        protocol: parsed.protocol,
        path: parsed.pathname,
        hasSafeBrowsing: !!process.env.SAFE_BROWSING_API_KEY,
      },
    };
  } catch (error) {
    console.error('URL scan error:', error);
    return { verdict: 'inconclusive', confidence: 0, details: { error: error.message } };
  }
};

exports.scanUrl = (url) => scanUrl(url);
