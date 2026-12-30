const fs = require('fs');
const axios = require('axios');
const FormData = require('form-data');

const MODEL_URL = process.env.MODEL_API_URL || 'http://127.0.0.1:5001';

async function callFlaskImage(imagePath) {
  const buf = fs.readFileSync(imagePath);
  const res = await axios.post(
    `${MODEL_URL}/predict`,
    { data: buf.toString('base64') },
    { timeout: 60000 }
  );
  return res.data;
}

async function callFlaskVideo(videoPath) {
  const fd = new FormData();
  fd.append('file', fs.createReadStream(videoPath));
  const res = await axios.post(
    `${MODEL_URL}/predict-video`,
    fd,
    { headers: fd.getHeaders(), timeout: 600000 }
  );
  return res.data;
}

exports.detectImageDeepfake = async (imagePath) => {
  try {
    const r = await callFlaskImage(imagePath);
    
    // Trust Flask's verdict directly. Flask V2 handles the 0.60/0.40 thresholds.
    const verdict = r.predicted_label || 'inconclusive';
    const fakeScore = Number(r.fake_score ?? 0.5);
    const confidence = Math.round(Number(r.confidence ?? 0) * 100);

    return {
      verdict,
      confidence,
      details: {
        fakeScore: Math.round(fakeScore * 100),
        realScore: Math.round(Number(r.real_score ?? 1 - fakeScore) * 100),
        modelsUsed: (r.modelBreakdown || []).length || 1,
        modelBreakdown: r.modelBreakdown || [],
        hasExif: Boolean(r.has_exif),
        analysis: r.analysis || null,
      },
    };
  } catch (error) {
    console.error('Image detection error:', error.message);
    return {
      verdict: 'inconclusive',
      confidence: 0,
      details: { error: error.message },
    };
  }
};

exports.detectVideoDeepfake = async (videoPath) => {
  try {
    console.log('🎬 Analyzing video via Flask /predict-video...');
    const flaskResult = await callFlaskVideo(videoPath);
    if (flaskResult.error) {
      throw new Error(flaskResult.error);
    }

    const d = flaskResult.details || {};
    
    // Flask V2 always returns a definitive verdict ("fake" or "real")
    const verdict = flaskResult.verdict || 'inconclusive';
    const fusedFakeScore = Number(flaskResult.fakeScore ?? 0.5);
    const confidence = Math.round(Number(flaskResult.confidence ?? 0.5) * 100);

    const breakdown = d.videoModelBreakdown || [];

    return {
      verdict,
      confidence,
      details: {
        ...d,
        fusedFakeScore: Math.round(fusedFakeScore * 100),
        modelBreakdown: breakdown,
        videoModelBreakdown: breakdown,
        audioModelBreakdown: d.audioModelBreakdown || [],
        modalityReport: d.modalityReport || [],
      },
    };
  } catch (error) {
    console.error('Video error:', error.message);
    return {
      verdict: 'inconclusive',
      confidence: 0,
      details: { error: error.message },
    };
  }
};