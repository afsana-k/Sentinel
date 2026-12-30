// Plain sentences for the "Why this result" list on each result page.
// They only repeat what the scan really measured and the rules that decided the verdict.

const pct = (n) => `${Math.round(Number(n) || 0)}%`;
const time = (s) => {
  const t = Math.max(0, Math.round(Number(s) || 0));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
const list = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

// ---------- voice ----------
const VOICE_FAKE = 55;
const VOICE_REAL = 35;

export function voiceReasons(result) {
  const d = result.details || {};
  if (d.error) return [];
  const why = [];
  const score = Number(d.fakeScore ?? 0);
  const models = d.modelBreakdown || [];
  const own = models.find((m) => m.model === 'sentinel_v1');
  const who = own ? 'The Sentinel voice model' : 'The more suspicious of our two speech models';

  if (score >= VOICE_FAKE) why.push(`${who} scored this voice ${pct(score)} AI-generated. ${VOICE_FAKE}% or more counts as an AI voice.`);
  else if (score <= VOICE_REAL) why.push(`${who} scored this voice only ${pct(score)} AI-generated. ${VOICE_REAL}% or less counts as a real voice.`);
  else why.push(`${who} scored this voice ${pct(score)} AI-generated. Between ${VOICE_REAL}% and ${VOICE_FAKE}% is too close to call, so we don't give a verdict.`);

  const line = (d.timeline || []).filter((p) => p && typeof p.t === 'number' && typeof p.score === 'number');
  if (line.length >= 2) {
    const high = line.filter((p) => p.score >= VOICE_FAKE).length;
    const top = line.reduce((a, b) => (b.score > a.score ? b : a));
    why.push(
      high === 0
        ? `None of the ${line.length} moments we checked sounded AI-made. The highest was ${pct(top.score)} at ${time(top.t)}.`
        : `${high} of the ${line.length} moments we checked sounded AI-made. The strongest was ${pct(top.score)} at ${time(top.t)}.`
    );
  }

  const others = own ? models.filter((m) => m !== own) : [];
  if (others.length) {
    const saysFake = score >= 50;
    const agree = others.filter((m) => m.fakeScore >= 50 === saysFake).length;
    why.push(
      `${agree === others.length ? 'The second opinions agree' : agree === 0 ? 'The second opinions disagree' : 'The second opinions are split'} (${list(others.map((m) => pct(m.fakeScore)))}). They are shown for comparison and do not change the result.`
    );
  }
  if (d.duration != null && d.duration < 5) why.push('The clip is very short, which makes any result less reliable.');
  why.push('The model learned from many real and AI voices. It gives a score, but it cannot name one exact sound that gave the voice away.');
  return why;
}

// ---------- photos and videos ----------
const MEDIA_LIMITS = { image: [40, 60], video: [40, 60] }; // real at or below, fake at or above

export function mediaReasons(result, isVideo, { premium, premiumName, noFullCheck, score }) {
  const d = result.details || {};
  const a = d.analysis || {};
  if (d.error) return ['The scan could not be finished, so there is no verdict. Please try again.'];
  const why = [];
  const [low, high] = MEDIA_LIMITS[isVideo ? 'video' : 'image'];
  const thing = isVideo ? 'video' : 'image';

  const aiSure = isVideo && result.verdict === 'fake' && !!a.localAi?.sure; // decided by the backup AI-picture model
  if (premium && !noFullCheck && !aiSure) {
    const ai = Number(a.aiGenerated ?? 0);
    const face = Number(a.deepfake ?? 0);
    const checksAi = a.aiChecked !== false;
    if (result.verdict === 'fake') {
      if (isVideo && (a.partFake || a.spots?.length)) {
        // the moments themselves are listed separately
      } else if (checksAi && ai > face) why.push(`${premiumName} found signs that ${isVideo ? 'parts of the video were' : 'the whole picture was'} made by an AI tool (${pct(ai)}${isVideo ? ' at the highest moment' : ''}).`);
      else why.push(`${premiumName} found signs of a swapped or edited face (${pct(face)}${isVideo ? ' at the highest moment' : ''}).`);
      const g = !isVideo && ai > face && (a.generators || [])[0];
      if (g && g.score >= 30) why.push(`It looks most like pictures made with ${g.name} (${pct(g.score)}).`);
    } else if (result.verdict === 'real') {
      why.push(
        checksAi
          ? `${premiumName} found no strong signs of AI (${pct(ai)}) or of a swapped face (${pct(face)}).`
          : `${premiumName} found no strong signs of manipulation (${pct(face)}).`
      );
    } else {
      why.push(checksAi ? `${premiumName} scored it ${pct(ai)} for AI-made and ${pct(face)} for a swapped face.` : `${premiumName} scored it ${pct(face)} for manipulation.`);
    }
    if (a.sentinelScore != null) {
      const own = Number(a.sentinelScore);
      const says = own >= high ? 'sees signs of manipulation' : own <= low ? 'sees no clear manipulation' : 'is not sure';
      why.push(`Sentinel's own model ${says} (${pct(own)}).`);
    }
  }
  if (!noFullCheck && !aiSure && !(a.warnings || []).length && !a.partFake && !(a.spots || []).length) {
    if (result.verdict === 'fake') why.push(`Together that gives ${pct(score)}. ${high}% or more counts as fake.`);
    else if (result.verdict === 'real') why.push(`Together that gives ${pct(score)}. ${low}% or less counts as no manipulation found.`);
    else why.push(`Together that gives ${pct(score)}. Between ${low}% and ${high}% is too close to call, so we don't give a verdict on this ${thing}.`);
  }
  if (isVideo) {
    const odd = (d.behaviour?.checks || []).filter((c) => c.status === 'unusual').map((c) => c.title.toLowerCase());
    if (odd.length) why.push(`Unusual movement was seen in: ${list(odd)}. Details are below.`);
    if (d.facesDetected === 0) why.push('No clear face was found, so the face checks could not help much.');
  }
  return why;
}

// ---------- emails ----------
export function emailReasons(result) {
  const d = result.details || {};
  if (d.error) return [];
  const why = [];
  const words = d.urgencyKeywords || [];
  const links = (d.maliciousLinks || []).filter((l) => l && typeof l === 'object');
  const files = (d.attachments || []).map((x) => (typeof x === 'object' ? x.name : x)).filter(Boolean);
  const total = Number(d.urlsAnalyzed ?? links.length);
  const risk = Number(d.riskScore ?? 0);

  if (words.length) why.push(`It uses ${words.length === 1 ? 'a pressure word' : `${words.length} pressure words`} that phishing emails often use: ${words.slice(0, 6).map((w) => `"${w}"`).join(', ')}${words.length > 6 ? '…' : ''}.`);
  if (d.impersonationDetected) why.push(`It names ${d.brandTargeted === 'bank' ? 'a bank' : d.brandTargeted ? d.brandTargeted[0].toUpperCase() + d.brandTargeted.slice(1) : 'a known company'} but greets you with something like "Dear customer". Real companies usually use your name.`);
  for (const l of links.slice(0, 3)) {
    let host = l.url;
    try { host = new URL(l.url).hostname; } catch { /* keep the full text */ }
    why.push(`The link to ${host} looks risky (${pct(l.score)}).${l.clues?.length ? ` What raised its score most: ${list(l.clues)}.` : ''}`);
  }
  if (files.length) why.push(`It mentions file types often used to spread viruses (${files.map((f) => (f.includes('.') ? f : `.${f}`)).join(', ')}).`);

  const s = d.sender || {};
  const NAMES = { dhl: 'DHL', adcb: 'ADCB', paypal: 'PayPal', whatsapp: 'WhatsApp', linkedin: 'LinkedIn', fedex: 'FedEx', 'emirates nbd': 'Emirates NBD' };
  const cap = (b) => (NAMES[b] ? NAMES[b] : b.replace(/(^|\s)\w/g, (c) => c.toUpperCase()));
  if (s.status === 'failed') why.unshift(`The sender check failed: we can't confirm this email was really sent by ${s.domain}. The address may be faked${s.official ? '.' : ', although forwarded emails can fail too.'}`);
  if (s.nameDomain) why.unshift(`The sender's name shows an address at ${s.nameDomain}, but it really came from ${s.domain}.`);
  if (s.lookalike) why.unshift(`The sender's address (${s.domain}) imitates ${cap(s.lookalike)}, but it is not a ${cap(s.lookalike)} address we know.`);
  else if (s.nameBrand) why.unshift(`The sender calls itself ${cap(s.nameBrand)}, but writes from ${s.domain}${s.freeMail ? ', a free mailbox anyone can open' : ', which is not an address we know for that company'}.`);
  if (s.replyRisky) why.push(`Replies would go to a free mailbox (${s.replyDomain}), not to ${s.domain}.`);
  else if (s.replyDomain) why.push(`Replies would go to a different address (${s.replyDomain}). Many newsletters do this, so it is not counted.`);
  if (s.status === 'passed') why.push(`The sender's address is confirmed: it really came from ${s.domain}.${s.official ? '' : ' That proves the address, not that the sender is honest.'}`);

  const ai = d.aiOpinion;
  if (ai?.available) {
    const sure = pct(ai.confidence);
    if (d.aiRaised) why.push(`The AI text model is ${sure} sure the wording is fraud, so it raised the result.`);
    else if (ai.rawLabel === 'legitimate') why.push(`The AI text model thinks the wording looks legitimate (${sure}).`);
    else if (ai.rawLabel === 'fraud') why.push(`The AI text model thinks the wording looks like fraud (${sure}). ${result.verdict === 'safe' ? 'That is below the 80% it needs to change the result.' : 'The other signs had already set this result.'}`);
    else if (ai.rawLabel === 'spam') why.push(`The AI text model thinks it looks like advertising or spam (${sure}), which does not change the result.`);
  }
  if (!links.length) why.push(total === 0 ? 'It has no links to check.' : total === 1 ? 'Its link does not look risky.' : `None of its ${total} links look risky.`);
  if (result.verdict === 'safe') why.push(`The risk score is ${pct(risk)}. It needs 35% to be called suspicious and 60% to be called phishing.`);
  else why.push(`Together that gives a risk score of ${pct(risk)}. 35% is called suspicious and 60% phishing.`);
  return why;
}
