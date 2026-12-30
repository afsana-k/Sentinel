const axios = require('axios');
const FormData = require('form-data');
const fs = require('fs');

const MODEL_URL = process.env.MODEL_API_URL || 'http://127.0.0.1:5001';

exports.detectVoiceDeepfake = async (audioPath) => {
  try {
    console.log('🎙️ Flask audio pipeline...');
    const fd = new FormData();
    fd.append('file', fs.createReadStream(audioPath));

    const res = await axios.post(
      `${MODEL_URL}/predict-audio`,
      fd,
      { headers: fd.getHeaders(), timeout: 300000 } // long recordings + the score-over-time graph can take a minute or two
    );

    if (res.data.error) throw new Error(res.data.error);

    const fakeScore = Number(res.data.fakeScore ?? 0);
    const verdict = fakeScore >= 0.55 ? 'fake' : fakeScore <= 0.35 ? 'real' : 'inconclusive';
    const confidence = Math.round(Math.max(fakeScore, 1 - fakeScore) * 100);

    return {
      verdict,
      confidence,
      details: {
        fakeScore: Math.round(fakeScore * 100),
        realScore: Math.round((1 - fakeScore) * 100),
        modelBreakdown: res.data.details?.audioModelBreakdown || [],
        timeline: res.data.details?.timeline || [],
        duration: res.data.details?.duration ?? null,
      },
    };
  } catch (error) {
    console.error('Audio error:', error.message);
    // Keep the model server's own explanation (e.g. unreadable file) when there is one.
    const detail = error.response?.data?.error;
    return { verdict: 'inconclusive', confidence: 0, details: { error: detail || error.message, userMessage: detail || null } };
  }
};