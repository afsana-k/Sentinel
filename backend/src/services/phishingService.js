const axios = require('axios');

const MODEL_URL = process.env.MODEL_API_URL || 'http://127.0.0.1:5001';

// No checker can be completely sure, so no email score is ever shown above this.
const MAX_SCORE = 98;
const limit = (n) => (typeof n === 'number' ? Math.min(n, MAX_SCORE) : n);

exports.scanEmail = async (emailText, senderHeaders = '') => {
  try {
    console.log('📧 Flask email pipeline...');
    
    const res = await axios.post(
      `${MODEL_URL}/predict-email`,
      { text: emailText, senderHeaders },
      { timeout: 30000 }
    );
    
    if (res.data.error) throw new Error(res.data.error);

    const d = res.data.details || {};
    const ai = res.data.secondary;
    return {
      verdict: res.data.verdict,
      confidence: limit(Math.round(res.data.confidence * 100)),
      // the AI text model's answer; the model server already used it to raise the verdict where needed
      details: {
        ...d,
        riskScore: limit(d.riskScore),
        maliciousLinks: (d.maliciousLinks || []).map((l) => ({ ...l, score: limit(l.score) })),
        aiOpinion: ai ? { ...ai, confidence: limit(ai.confidence) } : null,
      }
    };
  } catch (error) {
    console.error('Email service error:', error.message);
    return { verdict: 'inconclusive', confidence: 0, details: { error: error.message } };
  }
};