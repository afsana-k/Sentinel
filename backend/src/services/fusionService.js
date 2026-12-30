// backend/src/services/fusionService.js
// Sentinel AI — Multi-modal verdict fusion
//
// This module implements the confidence-weighted ensemble fusion described
// in PROJECT.md §5.2 and §5.3. It combines per-frame image analysis,
// video-native models, audio models, lip-sync correlation, and face motion
// into a single fused verdict.

// === Modality weights (from PROJECT.md §5.2) ===
const FUSION_WEIGHTS = {
  frameLevel: 0.20,   // per-frame image analysis
  videoNative: 0.30,  // 3 video models
  audio: 0.25,        // 2 audio models
  lipSync: 0.10,      // Pearson correlation
  faceMotion: 0.15,   // blink + gaze + head pose
};

// === Decision thresholds (security-first) ===
// Original doc: fake >= 0.70, real <= 0.30
// Lowered FAKE threshold to 0.60 — false negatives cost more than false positives
const THRESHOLDS = {
  fake: 0.60,
  real: 0.35,
};

// === Helpers ===
function clamp01(n) {
  if (typeof n !== 'number' || Number.isNaN(n)) return null;
  return Math.min(Math.max(n, 0), 1);
}

/**
 * Normalize a score that may be 0-1 or 0-100 to 0-1.
 */
function normalizeScore(n) {
  if (typeof n !== 'number' || Number.isNaN(n)) return null;
  return n > 1 ? n / 100 : n;
}

/**
 * Aggregate per-frame results into a single frame-level score.
 * Combines mean + median + flag rate + p90.
 *
 * @param {Array<{fakeScore?: number, probability?: number}>} frames
 * @returns {number} 0-1
 */
function aggregateFrames(frames) {
  if (!Array.isArray(frames) || frames.length === 0) return null;

  const scores = frames
    .map((f) => normalizeScore(f?.fakeScore ?? f?.probability ?? f?.score))
    .filter((n) => n != null);

  if (scores.length === 0) return null;
  scores.sort((a, b) => a - b);

  const n = scores.length;
  const mean = scores.reduce((s, x) => s + x, 0) / n;
  const median =
    n % 2
      ? scores[(n - 1) / 2]
      : (scores[n / 2 - 1] + scores[n / 2]) / 2;
  const flagRate = scores.filter((s) => s >= 0.5).length / n;
  const p90 = scores[Math.min(Math.floor(n * 0.9), n - 1)];

  // Weighted: flag rate and mean carry more signal than median/p90 alone
  const aggregated =
    mean * 0.30 +
    median * 0.10 +
    flagRate * 0.40 +
    p90 * 0.20;

  return clamp01(aggregated);
}

/**
 * Fallback when per-frame array isn't available — uses summary stats.
 *
 * @param {{framesAnalyzed: number, fakeFrames: number, avgFakeScore: number, variance: number}} stats
 * @returns {number} 0-1
 */
function aggregateFrameStats(stats) {
  if (!stats || !stats.framesAnalyzed) return null;

  const flagRate = (stats.fakeFrames ?? 0) / stats.framesAnalyzed;
  const avg = normalizeScore(stats.avgFakeScore ?? 0) ?? 0;
  const normalizedVariance = Math.min((stats.variance ?? 0) / 50, 1);

  return clamp01(avg * 0.45 + flagRate * 0.40 + normalizedVariance * 0.15);
}

/**
 * Weighted average of an array of model scores.
 *
 * @param {Array<{score: number, weight?: number}>} models
 * @returns {number|null}
 */
function weightedEnsemble(models) {
  if (!Array.isArray(models) || models.length === 0) return null;

  let totalWeight = 0;
  let weightedSum = 0;

  for (const m of models) {
    const s = normalizeScore(m?.score);
    if (s == null) continue;
    const w = typeof m.weight === 'number' ? m.weight : 1;
    weightedSum += s * w;
    totalWeight += w;
  }

  return totalWeight === 0 ? null : clamp01(weightedSum / totalWeight);
}

/**
 * Weighted fusion of modality scores. Missing modalities redistribute
 * their weight proportionally to present modalities.
 *
 * @param {{frameLevel: number|null, videoNative: number|null, audio: number|null, lipSync: number|null, faceMotion: number|null}} modalities
 * @returns {number} 0-1
 */
function fuseModalities(modalities) {
  let totalWeight = 0;
  let weightedSum = 0;

  for (const [key, weight] of Object.entries(FUSION_WEIGHTS)) {
    const score = clamp01(modalities[key]);
    if (score != null) {
      weightedSum += score * weight;
      totalWeight += weight;
    }
  }

  return totalWeight === 0 ? 0.5 : weightedSum / totalWeight;
}

/**
 * Map a fused score to a verdict string.
 */
function applyThresholds(score) {
  if (score >= THRESHOLDS.fake) return 'fake';
  if (score <= THRESHOLDS.real) return 'real';
  return 'inconclusive';
}

/**
 * Main entry — accepts whatever stage outputs are available.
 *
 * @param {object} stages
 * @param {Array} [stages.frames]           raw per-frame scores
 * @param {object} [stages.frameStats]      { framesAnalyzed, fakeFrames, avgFakeScore, variance }
 * @param {Array} [stages.videoNativeScores]  [{ model, score, weight }]
 * @param {Array} [stages.audioScores]        [{ model, score, weight }]
 * @param {number} [stages.lipSyncScore]    0-1
 * @param {number} [stages.faceMotionScore] 0-1
 * @returns {{verdict: string, confidence: number, fusedScore: number, breakdown: object}}
 */
function fuseVerdict(stages) {
  const {
    frames,
    frameStats,
    videoNativeScores = [],
    audioScores = [],
    lipSyncScore,
    faceMotionScore,
  } = stages || {};

  // Layer 1 — frame-level
  const frameLevel = Array.isArray(frames) && frames.length
    ? aggregateFrames(frames)
    : frameStats
    ? aggregateFrameStats(frameStats)
    : null;

  // Layer 2 — video-native ensemble
  const videoNative = weightedEnsemble(videoNativeScores);

  // Layer 3 — audio ensemble
  const audio = weightedEnsemble(audioScores);

  // Layer 4 — final fusion
  const fusedScore = fuseModalities({
    frameLevel,
    videoNative,
    audio,
    lipSync: lipSyncScore,
    faceMotion: faceMotionScore,
  });

  const verdict = applyThresholds(fusedScore);

  return {
    verdict,
    confidence: Math.round(fusedScore * 100),
    fusedScore,
    breakdown: {
      frameLevel: frameLevel != null ? Math.round(frameLevel * 100) : null,
      videoNative: videoNative != null ? Math.round(videoNative * 100) : null,
      audio: audio != null ? Math.round(audio * 100) : null,
      lipSync: lipSyncScore != null ? Math.round(lipSyncScore * 100) : null,
      faceMotion: faceMotionScore != null ? Math.round(faceMotionScore * 100) : null,
    },
  };
}

/**
 * Image-only fusion — simpler path for static images.
 */
function fuseImageVerdict({ localVit, siglip2 }) {
  const scores = [];
  if (localVit != null) scores.push({ model: 'local-vit', score: localVit, weight: 0.75 });
  if (siglip2 != null) scores.push({ model: 'siglip2', score: siglip2, weight: 0.25 });

  const fused = weightedEnsemble(scores) ?? 0.5;
  const verdict = applyThresholds(fused);

  return {
    verdict,
    confidence: Math.round(fused * 100),
    fusedScore: fused,
    breakdown: {
      localVit: localVit != null ? Math.round(normalizeScore(localVit) * 100) : null,
      siglip2: siglip2 != null ? Math.round(normalizeScore(siglip2) * 100) : null,
    },
  };
}

module.exports = {
  fuseVerdict,
  fuseImageVerdict,
  aggregateFrames,
  aggregateFrameStats,
  weightedEnsemble,
  fuseModalities,
  applyThresholds,
  normalizeScore,
  clamp01,
  FUSION_WEIGHTS,
  THRESHOLDS,
};