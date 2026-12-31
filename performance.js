/**
 * Centralized Adaptive Performance System
 * Detects hardware capability, WebGL strength, network hints, pointer type,
 * reduced-motion preference, and sustained runtime frame times.
 * Switches smoothly between 'low', 'medium', and 'high' tiers with hysteresis
 * and cooldown periods to prevent oscillation.
 */
(function () {
  'use strict';

  var TIER_ORDER = ['low', 'medium', 'high'];

  var TIER_PRESETS = {
    high: {
      tier: 'high',
      maxDPR: 2.0,
      touchMaxDPR: 1.5,
      waterScale: 1.0,
      waterPixelBudget: 1800000,
      waterHighPrecision: true,
      waterMaxRipples: 12,
      waterOctaves: 4,
      waterTargetFPS: 60,
      wireframeSegments: 64,
      techShaderScale: 1.0,
      techPixelBudget: 800000,
      techShaderTargetFPS: 60,
      techShaderOctaves: 3,
      techHighPrecision: true,
      allowIdleFloats: true,
      allowFilterBlur: true,
      blurScale: 1.0,
      allowCursorSmoothing: true,
      animationComplexity: 'full',
      bgAmbientEnabled: true
    },
    medium: {
      tier: 'medium',
      maxDPR: 1.5,
      touchMaxDPR: 1.25,
      waterScale: 0.65,
      waterPixelBudget: 1200000,
      waterHighPrecision: true,
      waterMaxRipples: 8,
      waterOctaves: 3,
      waterTargetFPS: 60,
      wireframeSegments: 44,
      techShaderScale: 0.65,
      techPixelBudget: 500000,
      techShaderTargetFPS: 30,
      techShaderOctaves: 2,
      techHighPrecision: false,
      allowIdleFloats: true,
      allowFilterBlur: true,
      blurScale: 0.6,
      allowCursorSmoothing: true,
      animationComplexity: 'balanced',
      bgAmbientEnabled: true
    },
    low: {
      tier: 'low',
      maxDPR: 1.0,
      touchMaxDPR: 1.0,
      waterScale: 0.35,
      waterPixelBudget: 700000,
      waterHighPrecision: false,
      waterMaxRipples: 4,
      waterOctaves: 2,
      waterTargetFPS: 24,
      wireframeSegments: 24,
      techShaderScale: 0.4,
      techPixelBudget: 350000,
      techShaderTargetFPS: 20,
      techShaderOctaves: 2,
      techHighPrecision: false,
      allowIdleFloats: false,
      allowFilterBlur: false,
      blurScale: 0,
      allowCursorSmoothing: false,
      animationComplexity: 'light',
      bgAmbientEnabled: true
    }
  };

  var reducedMotionQuery = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  var coarsePointerQuery = window.matchMedia
    ? window.matchMedia('(hover: none), (pointer: coarse)')
    : null;

  var prefersReducedMotion = reducedMotionQuery ? reducedMotionQuery.matches : false;
  var isTouchDevice = coarsePointerQuery ? coarsePointerQuery.matches : false;

  var gpuInfo = {
    supported: true,
    webgl2: false,
    maxTextureSize: 0,
    renderer: '',
    isSoftware: false,
    isLowGPU: false,
    probed: false
  };

  function inspectGLContext(gl) {
    if (!gl) {
      gpuInfo.supported = false;
      gpuInfo.probed = true;
      return gpuInfo;
    }

    gpuInfo.supported = true;
    gpuInfo.probed = true;
    try {
      gpuInfo.webgl2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
      gpuInfo.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 0;
      var dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        gpuInfo.renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
      }
      var r = gpuInfo.renderer.toLowerCase();
      gpuInfo.isSoftware = /swiftshader|llvmpipe|software|basic render driver|mesa offscreen|subzero/.test(r);
      gpuInfo.isLowGPU = /mali-4|mali-t|adreno\s*(3|4|50\d|51\d)|powervr|videocore|intel.*hd\s*(4|5|6)?\d\d\b|uhd\s*600|uhd\s*605/.test(r);
    } catch (_) {}

    var nextTier = computeInitialTier();
    initialTier = nextTier;
    if (nextTier !== currentTier) {
      setTier(nextTier, 'gpu-detected');
    } else {
      applyDomAttributes(currentTier);
    }
    return gpuInfo;
  }

  var memoryGB = typeof navigator.deviceMemory === 'number' ? navigator.deviceMemory : null;
  var cpuCores = typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : null;
  var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection || null;
  var saveData = Boolean(conn && conn.saveData);
  var effectiveType = conn && conn.effectiveType ? String(conn.effectiveType) : '';

  function computeInitialTier() {
    var score = 0;

    // CPU cores
    if (cpuCores !== null) {
      if (cpuCores >= 8) score += 2;
      else if (cpuCores >= 4) score += 1;
      else score -= 1;
    }

    // RAM (not available on Safari/Firefox -> neutral 0)
    if (memoryGB !== null) {
      if (memoryGB >= 8) score += 2;
      else if (memoryGB >= 4) score += 1;
      else if (memoryGB <= 2) score -= 2;
      else score -= 1;
    }

    // GPU capabilities (populated lazily from actual renderer context, zero throwaway contexts)
    if (gpuInfo.probed) {
      if (!gpuInfo.supported || gpuInfo.isSoftware) return 'low';
      if (gpuInfo.isLowGPU) score -= 2;
      if (gpuInfo.webgl2 && gpuInfo.maxTextureSize >= 8192) score += 1;
      else if (gpuInfo.maxTextureSize > 0 && gpuInfo.maxTextureSize < 4096) score -= 1;
    }

    // Viewport pixel load (not sole factor — combined with hardware)
    var dpr = window.devicePixelRatio || 1;
    var pixelCount = window.innerWidth * window.innerHeight * Math.min(dpr, 2) * Math.min(dpr, 2);
    if (isTouchDevice) {
      score -= 1;
      if (pixelCount > 3000000) score -= 1;
    }

    // Network saver / constrained connection
    if (saveData || /^(slow-2g|2g)$/.test(effectiveType)) {
      score -= 2;
    } else if (effectiveType === '3g') {
      score -= 1;
    }

    if (prefersReducedMotion) return 'low';

    if (score >= 3) return 'high';
    if (score >= 0) return 'medium';
    return 'low';
  }

  var initialTier = computeInitialTier();
  var currentTier = initialTier;
  var listeners = [];
  var lastSwitchTime = performance.now();
  var SWITCH_COOLDOWN_MS = 8000;
  var autoUpgrades = 0;
  var MAX_AUTO_UPGRADES = 2;

  // Frame-time sampling state (windowed trimmed mean to ignore GC blips)
  var frameSamples = [];
  var WINDOW_SIZE_MS = 1800;
  var windowStartTime = performance.now();
  var slowWindows = 0;
  var fastWindows = 0;
  var lastKnownFPS = 60;

  // Hysteresis thresholds
  var DOWNGRADE_FRAME_MS = 26.5; // < ~37.7 FPS sustained
  var UPGRADE_FRAME_MS = 17.8;   // > ~56.1 FPS sustained

  function buildSettings(tier) {
    var preset = TIER_PRESETS[tier] || TIER_PRESETS.medium;
    var copy = {};
    for (var k in preset) {
      if (Object.prototype.hasOwnProperty.call(preset, k)) {
        copy[k] = preset[k];
      }
    }
    copy.isTouchDevice = isTouchDevice;
    copy.prefersReducedMotion = prefersReducedMotion;
    copy.webglSupported = gpuInfo.supported;
    copy.effectiveMaxDPR = Math.min(
      window.devicePixelRatio || 1,
      isTouchDevice ? preset.touchMaxDPR : preset.maxDPR
    );
    return copy;
  }

  function applyDomAttributes(tier) {
    var root = document.documentElement;
    if (!root) return;
    root.setAttribute('data-perf-tier', tier);
    root.setAttribute('data-webgl', gpuInfo.supported ? 'supported' : 'fallback');
    root.setAttribute('data-pointer', isTouchDevice ? 'coarse' : 'fine');
  }

  applyDomAttributes(currentTier);

  function setTier(nextTier, reason) {
    if (TIER_ORDER.indexOf(nextTier) === -1 || nextTier === currentTier) return false;
    var prev = currentTier;
    currentTier = nextTier;
    lastSwitchTime = performance.now();
    slowWindows = 0;
    fastWindows = 0;
    frameSamples.length = 0;
    windowStartTime = lastSwitchTime;
    applyDomAttributes(currentTier);

    var settings = buildSettings(currentTier);
    for (var i = 0; i < listeners.length; i++) {
      try {
        listeners[i](currentTier, settings, reason, prev);
      } catch (err) {
        console.warn('PortfolioPerf listener error:', err);
      }
    }
    return true;
  }

  function trimmedMean(arr) {
    if (arr.length === 0) return 16.67;
    var sorted = arr.slice().sort(function (a, b) { return a - b; });
    var trim = Math.floor(sorted.length * 0.1);
    var start = trim;
    var end = sorted.length - trim;
    if (end <= start) return sorted[Math.floor(sorted.length / 2)];
    var sum = 0;
    for (var i = start; i < end; i++) sum += sorted[i];
    return sum / (end - start);
  }

  function recordFrame(dtMs) {
    if (document.hidden || prefersReducedMotion) return;
    // Ignore absurdly long deltas (e.g. tab switch, debugger pause, first frame)
    if (!(dtMs > 1 && dtMs < 150)) return;

    frameSamples.push(dtMs);
    var now = performance.now();
    if (now - windowStartTime < WINDOW_SIZE_MS || frameSamples.length < 18) return;

    var avgMs = trimmedMean(frameSamples);
    lastKnownFPS = Math.min(120, Math.max(1, Math.round(1000 / avgMs)));

    frameSamples.length = 0;
    windowStartTime = now;

    if (now - lastSwitchTime < SWITCH_COOLDOWN_MS) return;

    var idx = TIER_ORDER.indexOf(currentTier);
    var initialIdx = TIER_ORDER.indexOf(initialTier);

    if (avgMs > DOWNGRADE_FRAME_MS && idx > 0) {
      slowWindows += 1;
      fastWindows = 0;
      if (slowWindows >= 2) {
        setTier(TIER_ORDER[idx - 1], 'runtime-fps-drop');
      }
    } else if (
      avgMs < UPGRADE_FRAME_MS &&
      idx < initialIdx &&
      !saveData &&
      !prefersReducedMotion &&
      autoUpgrades < MAX_AUTO_UPGRADES
    ) {
      fastWindows += 1;
      slowWindows = 0;
      if (fastWindows >= 4) {
        autoUpgrades += 1;
        setTier(TIER_ORDER[idx + 1], 'runtime-fps-recovery');
      }
    } else {
      slowWindows = 0;
      fastWindows = 0;
    }
  }

  if (reducedMotionQuery) {
    var onMotionChange = function (e) {
      prefersReducedMotion = e.matches;
      if (prefersReducedMotion) {
        setTier('low', 'reduced-motion');
      } else {
        setTier(computeInitialTier(), 'motion-restored');
      }
    };
    if (typeof reducedMotionQuery.addEventListener === 'function') {
      reducedMotionQuery.addEventListener('change', onMotionChange);
    } else if (typeof reducedMotionQuery.addListener === 'function') {
      reducedMotionQuery.addListener(onMotionChange);
    }
  }

  if (coarsePointerQuery) {
    var onPointerChange = function (e) {
      isTouchDevice = e.matches;
      applyDomAttributes(currentTier);
      var settings = buildSettings(currentTier);
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i](currentTier, settings, 'pointer-change', currentTier);
        } catch (_) {}
      }
    };
    if (typeof coarsePointerQuery.addEventListener === 'function') {
      coarsePointerQuery.addEventListener('change', onPointerChange);
    }
  }

  window.PortfolioPerf = {
    getTier: function () { return currentTier; },
    getInitialTier: function () { return initialTier; },
    getSettings: function () { return buildSettings(currentTier); },
    getEffectiveDPR: function () {
      var preset = TIER_PRESETS[currentTier] || TIER_PRESETS.medium;
      return Math.min(window.devicePixelRatio || 1, isTouchDevice ? preset.touchMaxDPR : preset.maxDPR);
    },
    getBudgetedDPR: function (width, height, pixelBudget, scale) {
      var w = Math.max(1, width);
      var h = Math.max(1, height);
      var dprCap = this.getEffectiveDPR();
      var budgetCap = pixelBudget > 0 ? Math.sqrt(pixelBudget / (w * h)) : dprCap;
      // Never raise DPR above the pixel budget, even on ultra-wide, 4K, or 8K displays.
      return Math.min(dprCap, budgetCap) * (typeof scale === 'number' ? scale : 1);
    },
    getFPS: function () { return lastKnownFPS; },
    getDiagnostics: function () {
      return {
        tier: currentTier,
        initialTier: initialTier,
        fps: lastKnownFPS,
        gpu: gpuInfo,
        cpuCores: cpuCores,
        memoryGB: memoryGB,
        saveData: saveData,
        effectiveType: effectiveType,
        isTouchDevice: isTouchDevice,
        prefersReducedMotion: prefersReducedMotion,
        effectiveDPR: this.getEffectiveDPR(),
        settings: buildSettings(currentTier)
      };
    },
    recordFrame: recordFrame,
    attachGL: inspectGLContext,
    setTier: setTier,
    onChange: function (fn) {
      if (typeof fn !== 'function') return function () {};
      listeners.push(fn);
      return function () {
        var i = listeners.indexOf(fn);
        if (i !== -1) listeners.splice(i, 1);
      };
    },
    observeVisibility: function (el, onChange, options) {
      if (!el || typeof onChange !== 'function') return null;
      if (typeof IntersectionObserver === 'undefined') {
        onChange(true);
        return null;
      }
      var obs = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].target === el) {
            onChange(entries[i].isIntersecting, entries[i]);
          }
        }
      }, options || { rootMargin: '120px 0px' });
      obs.observe(el);
      return obs;
    }
  };
})();
