/**
 * Deterministic CART Regression Tree + Random Forest Regressor in pure Node.js.
 * Zero external Python/native dependencies; serializable to JSON for MongoDB persistence.
 */

function createRng(seed = 42) {
  let state = (Number(seed) || 42) >>> 0;
  return function nextRandom() {
    state |= 0;
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mean(arr) {
  if (!arr.length) return 0;
  let sum = 0;
  for (let i = 0; i < arr.length; i++) sum += arr[i];
  return sum / arr.length;
}

function varianceSum(arr) {
  if (arr.length <= 1) return 0;
  const m = mean(arr);
  let sse = 0;
  for (let i = 0; i < arr.length; i++) {
    const d = arr[i] - m;
    sse += d * d;
  }
  return sse;
}

function sampleIndicesWithoutReplacement(total, k, rng) {
  const pool = Array.from({ length: total }, (_, i) => i);
  const count = Math.min(k, total);
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(rng() * (total - i));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.slice(0, count);
}

class RegressionTree {
  constructor({ maxDepth = 6, minSamplesSplit = 3, minSamplesLeaf = 1, maxFeatures = null } = {}) {
    this.maxDepth = maxDepth;
    this.minSamplesSplit = minSamplesSplit;
    this.minSamplesLeaf = minSamplesLeaf;
    this.maxFeatures = maxFeatures;
    this.root = null;
  }

  fit(X, y, rng, importanceAccum) {
    const indices = Array.from({ length: X.length }, (_, i) => i);
    this.root = this._buildNode(X, y, indices, 0, rng, importanceAccum);
    return this;
  }

  _buildNode(X, y, indices, depth, rng, importanceAccum) {
    const values = indices.map(i => y[i]);
    const prediction = mean(values);
    const parentSSE = varianceSum(values);

    if (
      depth >= this.maxDepth ||
      indices.length < this.minSamplesSplit ||
      parentSSE < 1e-10
    ) {
      return { isLeaf: true, value: prediction, samples: indices.length };
    }

    const numFeatures = X[0].length;
    const featSubsetCount = this.maxFeatures
      ? Math.max(1, Math.min(numFeatures, this.maxFeatures))
      : numFeatures;
    const candidateFeatures = sampleIndicesWithoutReplacement(numFeatures, featSubsetCount, rng);

    let bestFeature = -1;
    let bestThreshold = 0;
    let bestGain = 0;
    let bestLeft = null;
    let bestRight = null;

    for (const fIdx of candidateFeatures) {
      // Sort sample indices by feature value
      const sorted = [...indices].sort((a, b) => X[a][fIdx] - X[b][fIdx]);
      const n = sorted.length;

      // Prefix sums for O(n) variance reduction scan
      let totalSum = 0;
      let totalSqSum = 0;
      for (let i = 0; i < n; i++) {
        const val = y[sorted[i]];
        totalSum += val;
        totalSqSum += val * val;
      }

      let leftSum = 0;
      let leftSqSum = 0;

      for (let i = 0; i < n - 1; i++) {
        const idx = sorted[i];
        const nextIdx = sorted[i + 1];
        const yVal = y[idx];
        leftSum += yVal;
        leftSqSum += yVal * yVal;

        const leftCount = i + 1;
        const rightCount = n - leftCount;

        if (X[idx][fIdx] === X[nextIdx][fIdx]) continue;
        if (leftCount < this.minSamplesLeaf || rightCount < this.minSamplesLeaf) continue;

        const rightSum = totalSum - leftSum;
        const rightSqSum = totalSqSum - leftSqSum;

        const leftSSE = leftSqSum - (leftSum * leftSum) / leftCount;
        const rightSSE = rightSqSum - (rightSum * rightSum) / rightCount;
        const gain = parentSSE - (leftSSE + rightSSE);

        if (gain > bestGain) {
          bestGain = gain;
          bestFeature = fIdx;
          bestThreshold = (X[idx][fIdx] + X[nextIdx][fIdx]) / 2;
          bestLeft = sorted.slice(0, leftCount);
          bestRight = sorted.slice(leftCount);
        }
      }
    }

    if (bestFeature === -1 || !bestLeft || !bestRight || bestGain <= 1e-10) {
      return { isLeaf: true, value: prediction, samples: indices.length };
    }

    if (importanceAccum) {
      importanceAccum[bestFeature] = (importanceAccum[bestFeature] || 0) + bestGain;
    }

    return {
      isLeaf: false,
      featureIndex: bestFeature,
      threshold: bestThreshold,
      samples: indices.length,
      left: this._buildNode(X, y, bestLeft, depth + 1, rng, importanceAccum),
      right: this._buildNode(X, y, bestRight, depth + 1, rng, importanceAccum)
    };
  }

  predictOne(row) {
    let node = this.root;
    while (node && !node.isLeaf) {
      const val = Number(row[node.featureIndex] ?? 0);
      node = val <= node.threshold ? node.left : node.right;
    }
    return node ? node.value : 0;
  }
}

class RandomForestRegressor {
  constructor({
    nEstimators = 40,
    maxDepth = 6,
    minSamplesSplit = 3,
    minSamplesLeaf = 1,
    maxFeatures = 'sqrt',
    seed = 42
  } = {}) {
    this.nEstimators = nEstimators;
    this.maxDepth = maxDepth;
    this.minSamplesSplit = minSamplesSplit;
    this.minSamplesLeaf = minSamplesLeaf;
    this.maxFeatures = maxFeatures;
    this.seed = seed;
    this.trees = [];
    this.featureNames = [];
    this.featureImportances = {};
  }

  fit(X, y, featureNames = []) {
    if (!Array.isArray(X) || X.length === 0 || !Array.isArray(y) || y.length !== X.length) {
      throw new Error('RandomForestRegressor.fit: X and y must be non-empty arrays of equal length');
    }

    const numFeatures = X[0].length;
    this.featureNames = featureNames.length === numFeatures
      ? [...featureNames]
      : Array.from({ length: numFeatures }, (_, i) => `feature_${i}`);

    let resolvedMaxFeatures = numFeatures;
    if (this.maxFeatures === 'sqrt') {
      resolvedMaxFeatures = Math.max(1, Math.floor(Math.sqrt(numFeatures)));
    } else if (typeof this.maxFeatures === 'number') {
      resolvedMaxFeatures = Math.max(1, Math.min(numFeatures, this.maxFeatures));
    }

    const rng = createRng(this.seed);
    const importanceAccum = new Array(numFeatures).fill(0);
    this.trees = [];

    const n = X.length;
    for (let t = 0; t < this.nEstimators; t++) {
      // Bootstrap sample with replacement
      const bootX = [];
      const bootY = [];
      for (let i = 0; i < n; i++) {
        const idx = Math.floor(rng() * n);
        bootX.push(X[idx]);
        bootY.push(y[idx]);
      }

      const tree = new RegressionTree({
        maxDepth: this.maxDepth,
        minSamplesSplit: this.minSamplesSplit,
        minSamplesLeaf: this.minSamplesLeaf,
        maxFeatures: resolvedMaxFeatures
      });
      tree.fit(bootX, bootY, rng, importanceAccum);
      this.trees.push(tree);
    }

    const totalImp = importanceAccum.reduce((a, b) => a + b, 0);
    this.featureImportances = {};
    this.featureNames.forEach((name, idx) => {
      this.featureImportances[name] = totalImp > 0
        ? Number((importanceAccum[idx] / totalImp).toFixed(4))
        : 0;
    });

    return this;
  }

  predictOne(row) {
    if (!this.trees.length) return 0;
    let sum = 0;
    for (let i = 0; i < this.trees.length; i++) {
      sum += this.trees[i].predictOne(row);
    }
    return Math.max(0, sum / this.trees.length);
  }

  predict(X) {
    return X.map(row => this.predictOne(row));
  }

  toJSON() {
    return {
      nEstimators: this.nEstimators,
      maxDepth: this.maxDepth,
      minSamplesSplit: this.minSamplesSplit,
      minSamplesLeaf: this.minSamplesLeaf,
      maxFeatures: this.maxFeatures,
      seed: this.seed,
      featureNames: this.featureNames,
      featureImportances: this.featureImportances,
      trees: this.trees.map(t => t.root)
    };
  }

  static fromJSON(json) {
    const rf = new RandomForestRegressor({
      nEstimators: json.nEstimators,
      maxDepth: json.maxDepth,
      minSamplesSplit: json.minSamplesSplit,
      minSamplesLeaf: json.minSamplesLeaf,
      maxFeatures: json.maxFeatures,
      seed: json.seed
    });
    rf.featureNames = json.featureNames || [];
    rf.featureImportances = json.featureImportances || {};
    rf.trees = (json.trees || []).map(root => {
      const tree = new RegressionTree({
        maxDepth: json.maxDepth,
        minSamplesSplit: json.minSamplesSplit,
        minSamplesLeaf: json.minSamplesLeaf
      });
      tree.root = root;
      return tree;
    });
    return rf;
  }
}

module.exports = { RandomForestRegressor };
