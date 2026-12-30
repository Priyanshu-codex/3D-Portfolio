/**
 * Optimized Tech Stack GLSL Shader Backdrop
 * Merges lazy initialization, PortfolioPerf tier scaling, occlusion signaling, context loss/restore,
 * and CSS fallback with origin/main's PR #2/#3 improvements (strict pixel budget even below 0.35 ratio,
 * getDrawingBufferSize resolution sync, unified pointermove, ResizeObserver, coalesced resize).
 */
(function () {
  'use strict';

  var techContainer = document.getElementById('tech-canvas-container');
  var techSection = document.getElementById('tech-stack');
  if (!techContainer) return;

  var perf = window.PortfolioPerf || null;
  var coarsePointer = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

  function getSettings() {
    if (perf) return perf.getSettings();
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return {
      tier: reduced ? 'low' : (coarsePointer ? 'medium' : 'high'),
      effectiveMaxDPR: Math.min(window.devicePixelRatio || 1, coarsePointer ? 1.5 : 2),
      techShaderScale: coarsePointer ? 0.65 : 1.0,
      techPixelBudget: coarsePointer ? 350000 : 800000,
      techShaderTargetFPS: coarsePointer ? 30 : 60,
      techShaderOctaves: coarsePointer ? 2 : 3,
      prefersReducedMotion: reduced,
      webglSupported: true
    };
  }

  var settings = getSettings();
  var initialized = false;
  var isVisible = false;
  var contextLost = false;
  var pendingResize = false;
  var techRenderer = null;
  var techScene = null;
  var techCamera = null;
  var techGeo = null;
  var techMaterial = null;
  var uniforms = null;
  var rafId = null;
  var lastFrameTime = null;
  var lastRenderTime = null;
  var techMouseX = 0.5;
  var techMouseY = 0.5;
  var resizeObserver = null;
  var unsubscribePerf = function () {};

  function enableFallback() {
    techContainer.classList.add('tech-webgl-fallback');
  }

  function chooseRatio(w, h) {
    var budget = coarsePointer
      ? Math.min(settings.techPixelBudget || 350000, 350000)
      : (settings.techPixelBudget || 800000);
    var scale = settings.techShaderScale || 0.65;
    if (perf && typeof perf.getBudgetedDPR === 'function') {
      return perf.getBudgetedDPR(w, h, budget, scale);
    }
    // Preserve the pixel budget even when it requires a ratio below 0.35.
    return Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(budget / Math.max(1, w * h))) * scale;
  }

  function syncSizeAndQuality() {
    if (!techRenderer || !uniforms) return;
    settings = getSettings();
    var w = Math.max(1, techContainer.clientWidth);
    var h = Math.max(1, techContainer.clientHeight);
    var ratio = chooseRatio(w, h);

    techRenderer.setPixelRatio(ratio);
    techRenderer.setSize(w, h);
    techRenderer.getDrawingBufferSize(uniforms.u_resolution.value);
    uniforms.u_octaves.value = settings.techShaderOctaves || 2;

    if (settings.prefersReducedMotion && !contextLost) {
      techRenderer.render(techScene, techCamera);
    }
  }

  function updateOcclusion() {
    if (!techSection || !window.PortfolioWebGL) return;
    var rect = techSection.getBoundingClientRect();
    var coversViewport = rect.top <= 2 && rect.bottom >= window.innerHeight - 2;
    window.PortfolioWebGL.setOccluded(coversViewport);
  }

  function initWebGL() {
    if (initialized) return;
    initialized = true;

    if (typeof THREE === 'undefined') {
      enableFallback();
      return;
    }

    settings = getSettings();
    try {
      techRenderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: false,
        powerPreference: settings.tier === 'low' ? 'low-power' : 'default',
        depth: false,
        stencil: false
      });
    } catch (err) {
      console.warn('Tech WebGL shader unavailable, using CSS fallback:', err);
      enableFallback();
      return;
    }

    techScene = new THREE.Scene();
    techCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    techCamera.position.z = 1;

    uniforms = {
      u_time: { value: 1.0 },
      u_resolution: { value: new THREE.Vector2(1, 1) },
      u_mouse: { value: new THREE.Vector2(0.5, 0.5) },
      u_octaves: { value: settings.techShaderOctaves || 2 }
    };

    techMaterial = new THREE.ShaderMaterial({
      uniforms: uniforms,
      depthWrite: false,
      depthTest: false,
      vertexShader: [
        'varying vec2 vUv;',
        'void main() {',
        '  vUv = uv;',
        '  gl_Position = vec4(position, 1.0);',
        '}'
      ].join('\n'),
      fragmentShader: [
        '#ifdef GL_FRAGMENT_PRECISION_HIGH',
        'precision highp float;',
        '#else',
        'precision mediump float;',
        '#endif',
        'uniform float u_time;',
        'uniform vec2 u_resolution;',
        'uniform vec2 u_mouse;',
        'uniform float u_octaves;',
        'varying vec2 vUv;',

        'float random(in vec2 st) {',
        '  return fract(sin(dot(st.xy, vec2(12.9898, 78.233))) * 43758.5453123);',
        '}',

        'float noise(in vec2 st) {',
        '  vec2 i = floor(st);',
        '  vec2 f = fract(st);',
        '  float a = random(i);',
        '  float b = random(i + vec2(1.0, 0.0));',
        '  float c = random(i + vec2(0.0, 1.0));',
        '  float d = random(i + vec2(1.0, 1.0));',
        '  vec2 u = f * f * (3.0 - 2.0 * f);',
        '  return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;',
        '}',

        'void main() {',
        '  vec2 st = gl_FragCoord.xy / max(vec2(1.0), u_resolution.xy);',
        '  float dist = distance(st, u_mouse);',
        '  vec2 mouseWarp = (st - u_mouse) * smoothstep(0.5, 0.0, dist) * 0.1;',
        '  vec2 pos = st * 3.0 + mouseWarp;',
        '  float n = noise(pos + u_time * 0.1);',
        '  float n2 = noise(pos * 2.0 - u_time * 0.15);',
        '  float pattern = (u_octaves >= 3.0) ? noise(pos + n * 2.0 + n2 * 1.5) : mix(n, n2, 0.5);',

        '  vec3 color1 = vec3(0.04, 0.02, 0.1);',
        '  vec3 color2 = vec3(0.0, 0.1, 0.2);',
        '  vec3 color3 = vec3(0.1, 0.0, 0.05);',
        '  vec3 finalColor = mix(color1, color2, pattern);',
        '  finalColor = mix(finalColor, color3, n2);',

        '  float vignette = st.x * st.y * (1.0 - st.x) * (1.0 - st.y);',
        '  vignette = smoothstep(0.0, 0.05, vignette);',
        '  gl_FragColor = vec4(finalColor * vignette, 1.0);',
        '}'
      ].join('\n')
    });

    techGeo = new THREE.PlaneGeometry(2, 2);
    var techMesh = new THREE.Mesh(techGeo, techMaterial);
    techScene.add(techMesh);

    var canvas = techRenderer.domElement;
    techContainer.appendChild(canvas);
    syncSizeAndQuality();

    canvas.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();
      contextLost = true;
      stopLoop();
      enableFallback();
    }, false);

    canvas.addEventListener('webglcontextrestored', function () {
      contextLost = false;
      techContainer.classList.remove('tech-webgl-fallback');
      syncSizeAndQuality();
      startLoop();
    }, false);

    unsubscribePerf = perf
      ? perf.onChange(function () {
          pendingResize = true;
          if (settings.prefersReducedMotion) {
            pendingResize = false;
            syncSizeAndQuality();
            stopLoop();
          } else {
            startLoop();
          }
        })
      : function () {};

    techRenderer.render(techScene, techCamera);
    startLoop();
  }

  // Unified PointerEvent input (interpolated once per rendered frame, not per event)
  var onPointerMove = function (e) {
    if (!isVisible) return;
    techMouseX = e.clientX / Math.max(1, window.innerWidth);
    techMouseY = 1.0 - e.clientY / Math.max(1, window.innerHeight);
  };
  var supportsPointerEvent = 'PointerEvent' in window;
  var onLegacyTouchMove = function (e) {
    if (!isVisible) return;
    var t = e.touches[0];
    if (t) {
      techMouseX = t.clientX / Math.max(1, window.innerWidth);
      techMouseY = 1.0 - t.clientY / Math.max(1, window.innerHeight);
    }
  };
  if (supportsPointerEvent) {
    window.addEventListener('pointermove', onPointerMove, { passive: true });
  } else {
    window.addEventListener('mousemove', onPointerMove, { passive: true });
    window.addEventListener('touchmove', onLegacyTouchMove, { passive: true });
  }

  function animate(now) {
    rafId = null;
    if (document.hidden || !isVisible || contextLost || settings.prefersReducedMotion) return;

    if (pendingResize) {
      pendingResize = false;
      syncSizeAndQuality();
    }

    var rawDtMs = lastFrameTime === null ? 1000 / 60 : now - lastFrameTime;
    lastFrameTime = now;
    if (perf && rawDtMs < 250) perf.recordFrame(rawDtMs);

    var minIntervalMs = 1000 / Math.max(15, settings.techShaderTargetFPS || 30);
    if (lastRenderTime === null || now - lastRenderTime >= minIntervalMs - 1.5) {
      var dtSec = lastRenderTime === null ? 0 : Math.min((now - lastRenderTime) / 1000, 0.06);
      lastRenderTime = now;
      uniforms.u_time.value += dtSec * 0.6;
      var alpha = 1 - Math.pow(0.9, Math.min(dtSec * 60, 4));
      uniforms.u_mouse.value.x += (techMouseX - uniforms.u_mouse.value.x) * alpha;
      uniforms.u_mouse.value.y += (techMouseY - uniforms.u_mouse.value.y) * alpha;
      techRenderer.render(techScene, techCamera);
      updateOcclusion();
    }

    rafId = requestAnimationFrame(animate);
  }

  function startLoop() {
    if (!initialized || !techRenderer || contextLost || document.hidden || !isVisible || settings.prefersReducedMotion || rafId !== null) {
      return;
    }
    lastFrameTime = null;
    lastRenderTime = null;
    rafId = requestAnimationFrame(animate);
  }

  function stopLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastFrameTime = null;
    lastRenderTime = null;
    if (window.PortfolioWebGL) {
      window.PortfolioWebGL.setOccluded(false);
    }
  }

  if (typeof IntersectionObserver !== 'undefined') {
    var lazyObserver = new IntersectionObserver(function (entries) {
      if (entries.some(function (e) { return e.isIntersecting; })) {
        initWebGL();
        lazyObserver.disconnect();
      }
    }, { rootMargin: '500px 0px' });
    lazyObserver.observe(techContainer);

    var visibilityObserver = new IntersectionObserver(function (entries) {
      isVisible = entries.some(function (e) { return e.isIntersecting; });
      if (isVisible) {
        if (!initialized) initWebGL();
        startLoop();
      } else {
        stopLoop();
      }
    }, { rootMargin: '200px 0px' });
    visibilityObserver.observe(techContainer);
  } else {
    isVisible = true;
    initWebGL();
  }

  var onVisibilityChange = function () {
    if (document.hidden) stopLoop();
    else if (isVisible) startLoop();
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  var requestResize = function () {
    pendingResize = true;
    if (initialized && settings.prefersReducedMotion) {
      pendingResize = false;
      syncSizeAndQuality();
    }
  };
  window.addEventListener('resize', requestResize, { passive: true });
  window.addEventListener('orientationchange', function () { setTimeout(requestResize, 220); }, { passive: true });
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(requestResize);
    resizeObserver.observe(techContainer);
  }

  window.addEventListener('beforeunload', function () {
    stopLoop();
    unsubscribePerf();
    if (resizeObserver) resizeObserver.disconnect();
    if (supportsPointerEvent) {
      window.removeEventListener('pointermove', onPointerMove);
    } else {
      window.removeEventListener('mousemove', onPointerMove);
      window.removeEventListener('touchmove', onLegacyTouchMove);
    }
    window.removeEventListener('resize', requestResize);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    if (techGeo) techGeo.dispose();
    if (techMaterial) techMaterial.dispose();
    if (techRenderer) techRenderer.dispose();
  }, { once: true });
})();
