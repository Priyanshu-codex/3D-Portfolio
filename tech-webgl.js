/**
 * Optimized Tech Stack GLSL Shader Backdrop
 * - Lazy-initializes its WebGL context ONLY when #tech-stack approaches the viewport
 *   (keeps initial page load at a single WebGL context with zero shader compile overhead).
 * - Scales internal rendering resolution & FPS dynamically via PortfolioPerf.
 * - Uses true delta-time animation, pauses off-screen and on hidden tabs,
 *   signals occlusion to webgl.js when filling the viewport, and handles context loss.
 */
(function () {
  'use strict';

  var techContainer = document.getElementById('tech-canvas-container');
  var techSection = document.getElementById('tech-stack');
  if (!techContainer) return;

  var perf = window.PortfolioPerf || null;
  var getSettings = function () {
    if (perf) return perf.getSettings();
    var isTouch = window.matchMedia && window.matchMedia('(hover: none), (pointer: coarse)').matches;
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return {
      tier: reduced ? 'low' : (isTouch ? 'medium' : 'high'),
      effectiveMaxDPR: Math.min(window.devicePixelRatio || 1, isTouch ? 1.5 : 2),
      techShaderScale: isTouch ? 0.65 : 1.0,
      techShaderTargetFPS: isTouch ? 30 : 60,
      techShaderOctaves: isTouch ? 2 : 3,
      prefersReducedMotion: reduced,
      webglSupported: true
    };
  };

  var settings = getSettings();
  var initialized = false;
  var isVisible = false;
  var contextLost = false;
  var techRenderer = null;
  var techScene = null;
  var techCamera = null;
  var techGeo = null;
  var techMaterial = null;
  var uniforms = null;
  var rafId = null;
  var lastRenderTime = 0;
  var techMouseX = 0.5;
  var techMouseY = 0.5;
  var resizeTimer = null;
  var unsubscribePerf = function () {};

  function enableFallback() {
    techContainer.classList.add('tech-webgl-fallback');
  }

  function applySizeAndQuality() {
    if (!techRenderer || !uniforms) return;
    settings = getSettings();
    var newW = Math.max(1, techContainer.clientWidth);
    var newH = Math.max(1, techContainer.clientHeight);
    var scale = settings.techShaderScale || 0.7;
    var dpr = settings.effectiveMaxDPR || 1;
    var renderW = Math.max(64, Math.round(newW * dpr * scale));
    var renderH = Math.max(64, Math.round(newH * dpr * scale));

    // Set drawing buffer to scaled resolution while CSS keeps canvas 100% full-bleed
    techRenderer.setPixelRatio(1);
    techRenderer.setSize(renderW, renderH, false);
    techRenderer.domElement.style.width = '100%';
    techRenderer.domElement.style.height = '100%';

    uniforms.u_resolution.value.set(renderW, renderH);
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
    applySizeAndQuality();

    canvas.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();
      contextLost = true;
      stopLoop();
      enableFallback();
    }, false);

    canvas.addEventListener('webglcontextrestored', function () {
      contextLost = false;
      techContainer.classList.remove('tech-webgl-fallback');
      applySizeAndQuality();
      startLoop();
    }, false);

    unsubscribePerf = perf
      ? perf.onChange(function () {
          applySizeAndQuality();
          if (settings.prefersReducedMotion) stopLoop();
          else startLoop();
        })
      : function () {};

    techRenderer.render(techScene, techCamera);
    startLoop();
  }

  function updateTechPointer(clientX, clientY) {
    techMouseX = clientX / Math.max(1, window.innerWidth);
    techMouseY = 1.0 - clientY / Math.max(1, window.innerHeight);
  }

  var onMouseMove = function (e) {
    if (!isVisible) return;
    updateTechPointer(e.clientX, e.clientY);
  };
  var onTouchMove = function (e) {
    if (!isVisible) return;
    var t = e.touches[0];
    if (t) updateTechPointer(t.clientX, t.clientY);
  };
  window.addEventListener('mousemove', onMouseMove, { passive: true });
  window.addEventListener('touchmove', onTouchMove, { passive: true });

  function animate(now) {
    if (document.hidden || !isVisible || contextLost || settings.prefersReducedMotion) {
      rafId = null;
      return;
    }
    rafId = requestAnimationFrame(animate);

    var minIntervalMs = 1000 / Math.max(15, settings.techShaderTargetFPS || 30);
    if (now - lastRenderTime < minIntervalMs - 1.5) return;

    var dtSec = Math.min((now - lastRenderTime) / 1000, 0.06);
    lastRenderTime = now;

    // Preserve original speed (~0.6 units/sec at 60fps where +=0.01/frame)
    uniforms.u_time.value += dtSec * 0.6;
    var lerp = 1.0 - Math.pow(0.9, Math.min(dtSec * 60, 4));
    uniforms.u_mouse.value.x += (techMouseX - uniforms.u_mouse.value.x) * lerp;
    uniforms.u_mouse.value.y += (techMouseY - uniforms.u_mouse.value.y) * lerp;

    techRenderer.render(techScene, techCamera);
    updateOcclusion();
  }

  function startLoop() {
    if (!initialized || !techRenderer || contextLost || document.hidden || !isVisible || settings.prefersReducedMotion || rafId) {
      return;
    }
    lastRenderTime = performance.now();
    rafId = requestAnimationFrame(animate);
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (window.PortfolioWebGL) {
      window.PortfolioWebGL.setOccluded(false);
    }
  }

  // Observe near viewport for lazy initialization (500px margin) and active rendering (200px margin)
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

  var onResize = function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(applySizeAndQuality, 160);
  };
  var onOrientation = function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(applySizeAndQuality, 260);
  };
  window.addEventListener('resize', onResize, { passive: true });
  window.addEventListener('orientationchange', onOrientation, { passive: true });

  window.addEventListener('beforeunload', function () {
    stopLoop();
    clearTimeout(resizeTimer);
    unsubscribePerf();
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('orientationchange', onOrientation);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    if (techGeo) techGeo.dispose();
    if (techMaterial) techMaterial.dispose();
    if (techRenderer) techRenderer.dispose();
  }, { once: true });
})();
