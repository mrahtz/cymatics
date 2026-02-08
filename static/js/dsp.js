(function(exports) {

  /**
   * Average energy of the first N frequency bins.
   * @param {Uint8Array|number[]} frequencyData - byte frequency data
   * @param {number} binCount - how many low-frequency bins to average
   * @returns {number} average energy (0-255 range)
   */
  exports.computeEnergy = function(frequencyData, binCount) {
    if (binCount === undefined) binCount = 20;
    var energy = 0;
    var limit = Math.min(binCount, frequencyData.length);
    for (var i = 0; i < limit; i++) energy += frequencyData[i];
    return limit > 0 ? energy / limit : 0;
  };

  /**
   * Determine whether a beat occurred based on energy spike + debounce.
   * @param {number} energy - current frame energy (from computeEnergy)
   * @param {number} prevEnergy - previous frame energy
   * @param {number} sensitivity - 0..1
   * @param {number} currentTime - current time in seconds
   * @param {number} lastBeatTime - time of last detected beat
   * @returns {{ beat: boolean, threshold: number }}
   */
  exports.detectBeatEvent = function(energy, prevEnergy, sensitivity, currentTime, lastBeatTime) {
    var threshold = 30 + (1 - sensitivity) * 120;
    var beat = energy > prevEnergy + threshold && currentTime - lastBeatTime > 0.08;
    return { beat: beat, threshold: threshold };
  };

  /**
   * Root mean square of a sample buffer.
   * @param {Float32Array|number[]} timeDomainData
   * @returns {number}
   */
  exports.computeRMS = function(timeDomainData) {
    var n = timeDomainData.length;
    if (n === 0) return 0;
    var sum = 0;
    for (var i = 0; i < n; i++) sum += timeDomainData[i] * timeDomainData[i];
    return Math.sqrt(sum / n);
  };

  /**
   * Autocorrelation-based pitch detection.
   * @param {Float32Array|number[]} timeDomainData - time-domain samples
   * @param {number} sampleRate - e.g. 44100
   * @returns {number|null} detected frequency in Hz, or null if none found
   */
  exports.detectPitchAutocorrelation = function(timeDomainData, sampleRate) {
    var n = timeDomainData.length;
    var minLag = Math.floor(sampleRate / 1000); // 1000 Hz max
    var maxLag = Math.floor(sampleRate / 50);   // 50 Hz min
    var bestCorr = -1, bestLag = -1;
    for (var lag = minLag; lag < maxLag && lag < n; lag++) {
      var corr = 0;
      var count = n - lag;
      for (var i = 0; i < count; i++) corr += timeDomainData[i] * timeDomainData[i + lag];
      corr /= count;
      if (corr > bestCorr) { bestCorr = corr; bestLag = lag; }
    }
    return bestLag > 0 ? sampleRate / bestLag : null;
  };

  /**
   * Exponential pitch smoothing.
   * @param {number} currentSmoothedPitch - previous smoothed value
   * @param {number} rawFreq - newly detected frequency
   * @param {number} smoothingFactor - 0..1 (higher = more smoothing)
   * @returns {number}
   */
  exports.smoothPitch = function(currentSmoothedPitch, rawFreq, smoothingFactor) {
    return currentSmoothedPitch * smoothingFactor + rawFreq * (1 - smoothingFactor);
  };

  /**
   * Snap a frequency to the nearest value in a resonances array.
   * @param {number} freq
   * @param {number[]} resonances
   * @returns {number} nearest resonance, or freq itself if array is empty
   */
  exports.snapToResonance = function(freq, resonances) {
    if (!resonances || resonances.length === 0) return freq;
    return resonances.reduce(function(closest, r) {
      return Math.abs(r - freq) < Math.abs(closest - freq) ? r : closest;
    });
  };

  /**
   * Compute average level for a frequency band from FFT data.
   * @param {Uint8Array|number[]} frequencyData - byte frequency data
   * @param {string} band - 'low', 'mid', 'high', or 'full'
   * @param {number} sampleRate
   * @param {number} fftSize
   * @returns {number} normalized level 0..1
   */
  exports.computeBandLevel = function(frequencyData, band, sampleRate, fftSize) {
    var binHz = sampleRate / fftSize;
    var start = 0, end = frequencyData.length;

    if (band === 'low') { start = 0; end = Math.floor(200 / binHz); }
    else if (band === 'mid') { start = Math.floor(200 / binHz); end = Math.floor(2000 / binHz); }
    else if (band === 'high') { start = Math.floor(2000 / binHz); end = frequencyData.length; }

    var sum = 0, count = 0;
    for (var i = start; i < end && i < frequencyData.length; i++) { sum += frequencyData[i]; count++; }
    return count > 0 ? (sum / count) / 255 : 0;
  };

  /**
   * One-pole exponential envelope follower with separate attack/release.
   * @param {number} currentGain - current envelope value
   * @param {number} targetLevel - target level from band analysis
   * @param {number} attackTime - attack time in seconds
   * @param {number} releaseTime - release time in seconds
   * @param {number} dt - time delta in seconds (default 1/60)
   * @returns {number} new envelope gain value
   */
  exports.envelopeFollow = function(currentGain, targetLevel, attackTime, releaseTime, dt) {
    if (dt === undefined) dt = 1 / 60;
    var tau = Math.max(targetLevel > currentGain ? attackTime : releaseTime, 0.001);
    var alpha = 1 - Math.exp(-dt / tau);
    return currentGain + alpha * (targetLevel - currentGain);
  };

})(typeof module !== 'undefined' ? module.exports : (window.DSP = {}));
