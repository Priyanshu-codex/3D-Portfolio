/**
 * Optimized Fixed Background WebGL Scene
 * Merges the adaptive PortfolioPerf architecture (lazy idle boot, GPU vertex-shader terrain,
 * offscreen scaled RenderTarget blit, u_hasRipples fast-path, FPS throttling, context loss/restore,
 * occlusion pause, disposal, CSS fallback) with origin/main's PR #2/#3 improvements
 * (strict ultra-high-res pixel budget, dFdx/dFdy single-tap normals, coalesced pendingPointer,
 * single PointerEvent path with legacy fallback, visibility velocity reset, coalesced resize).
 */
(function () {
  'use strict';

  var container = document.getElementById('webgl-container');
  if (!container) return;

  var perf = window.PortfolioPerf || null;
  var coarsePointer = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

  function getSettings() {
    if (perf) return perf.getSettings();
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return {
      tier: reduced ? 'low' : (coarsePointer ? 'medium' : 'high'),
      effectiveMaxDPR: Math.min(window.devicePixelRatio || 1, coarsePointer ? 1.5 : 2),
      waterScale: coarsePointer ? 0.65 : 1.0,
      waterPixelBudget: coarsePointer ? 700000 : 1800000,
      waterHighPrecision: true,
      waterMaxRipples: coarsePointer ? 8 : 12,
      waterOctaves: coarsePointer ? 3 : 4,
      waterTargetFPS: reduced ? 24 : 60,
      wireframeSegments: coarsePointer ? 44 : 64,
      prefersReducedMotion: reduced,
      webglSupported: true
    };
  }

  function enableFallback() {
    container.classList.add('webgl-fallback');
    document.documentElement.setAttribute('data-webgl', 'fallback');
  }

  if (typeof THREE === 'undefined') {
    enableFallback();
    return;
  }

  function bootScene() {
    var settings = getSettings();
    var renderer = null;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: settings.tier === 'high',
        powerPreference: settings.tier === 'low' ? 'low-power' : 'default',
        stencil: false
      });
    } catch (err) {
      console.warn('WebGL background unavailable, using CSS fallback:', err);
      enableFallback();
      return;
    }

    // Inspect the actual WebGL context once (avoids a throwaway probe context).
    if (perf && typeof perf.attachGL === 'function') {
      perf.attachGL(renderer.getContext());
      settings = getSettings();
    }

    var canvas = renderer.domElement;
    renderer.autoClear = false;
    container.appendChild(canvas);

    var viewportWidth = Math.max(1, window.innerWidth);
    var viewportHeight = Math.max(1, window.innerHeight);
    var renderRatio = 1;

    function computeRenderRatio(w, h, s) {
      var budget = coarsePointer
        ? Math.min(s.waterPixelBudget || 700000, 700000)
        : (s.waterPixelBudget || 1800000);
      if (perf && typeof perf.getBudgetedDPR === 'function') {
        return perf.getBudgetedDPR(w, h, budget, 1);
      }
      var dprCap = Math.min(window.devicePixelRatio || 1, coarsePointer ? 1.5 : 2);
      // Never raise DPR above the pixel budget, even on ultra-wide, 4K, or 8K displays.
      return Math.min(dprCap, Math.sqrt(budget / Math.max(1, w * h)));
    }

    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(75, viewportWidth / viewportHeight, 0.1, 1000);
    camera.position.set(0, 20, 100);

    // ── Pass 1: Interactive Liquid Water Shader ──
    var MAX_RIPPLES = 12;
    var rippleUniforms = [];
    for (var i = 0; i < MAX_RIPPLES; i++) {
      rippleUniforms.push(new THREE.Vector4(-10, -10, -100, 0));
    }

    var waterScene = new THREE.Scene();
    var waterCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    // Single height evaluation per fragment when hardware derivatives are available.
    // Legacy contexts retain the original finite-difference path.
    var useDerivatives = Boolean(
      (renderer.capabilities && renderer.capabilities.isWebGL2) ||
      (renderer.extensions && renderer.extensions.has('OES_standard_derivatives'))
    );

    var waterUniforms = {
      u_time: { value: 0 },
      u_pixelRatio: { value: renderRatio },
      u_resolution: { value: new THREE.Vector2(viewportWidth, viewportHeight) },
      u_ripples: { value: rippleUniforms },
      u_pointer: { value: new THREE.Vector2(0.5, 0.5) },
      u_pointerVel: { value: new THREE.Vector2(0, 0) },
      u_octaves: { value: settings.waterOctaves },
      u_maxRipples: { value: settings.waterMaxRipples },
      u_hasRipples: { value: 0.0 }
    };

    var normalCalcShader = useDerivatives
      ? [
          '  // Screen-space derivatives share work across adjacent fragments (1 tap vs 3).',
          '  vec2 slope = -vec2(dFdx(hC), dFdy(hC)) * (1.5 * max(0.35, u_pixelRatio));'
        ].join('\n')
      : [
          '  vec2 eps = vec2(1.5 / max(1.0, u_resolution.x), 1.5 / max(1.0, u_resolution.y));',
          '  float hR = waterHeight(vUv + vec2(eps.x, 0.0), aspect);',
          '  float hU = waterHeight(vUv + vec2(0.0, eps.y), aspect);',
          '  vec2 slope = vec2(hC - hR, hC - hU);'
        ].join('\n');

    var waterMaterial = new THREE.ShaderMaterial({
      extensions: { derivatives: useDerivatives },
      uniforms: waterUniforms,
      depthWrite: false,
      depthTest: false,
      transparent: false,
      vertexShader: [
        'varying vec2 vUv;',
        'void main() {',
        '  vUv = uv;',
        '  gl_Position = vec4(position.xy, 0.0, 1.0);',
        '}'
      ].join('\n'),
      fragmentShader: [
        '#ifdef GL_FRAGMENT_PRECISION_HIGH',
        'precision highp float;',
        '#else',
        'precision mediump float;',
        '#endif',
        'uniform float u_time;',
        'uniform float u_pixelRatio;',
        'uniform vec2 u_resolution;',
        'uniform vec4 u_ripples[' + MAX_RIPPLES + '];',
        'uniform vec2 u_pointer;',
        'uniform vec2 u_pointerVel;',
        'uniform float u_octaves;',
        'uniform float u_maxRipples;',
        'uniform float u_hasRipples;',
        'varying vec2 vUv;',

        'float waterHeight(vec2 uv, float aspect) {',
        '  vec2 p = vec2(uv.x * aspect, uv.y);',
        '  float h = sin(p.x * 3.1 + u_time * 0.42 + cos(p.y * 2.4 - u_time * 0.28) * 1.15) * 0.016;',
        '  h += sin(p.y * 4.2 - u_time * 0.36 + sin(p.x * 2.8 + u_time * 0.22) * 0.9) * 0.013;',
        '  if (u_octaves >= 3.0) {',
        '    h += cos((p.x + p.y) * 5.8 + u_time * 0.55) * 0.006;',
        '  }',
        '  if (u_octaves >= 4.0) {',
        '    h += sin((p.x * 0.7 - p.y * 1.3) * 8.5 - u_time * 0.48) * 0.003;',
        '  }',

        '  float speed = clamp(length(u_pointerVel), 0.0, 1.5);',
        '  if (speed > 0.004) {',
        '    vec2 dp = vec2((uv.x - u_pointer.x) * aspect, uv.y - u_pointer.y);',
        '    float dPtr = length(dp);',
        '    if (dPtr < 0.65) {',
        '      vec2 dir = u_pointerVel / max(0.0001, length(u_pointerVel));',
        '      float aligned = dot(dp, dir);',
        '      h += sin(dPtr * 36.0 - u_time * 7.5 + aligned * 12.0) * exp(-dPtr * 7.5) * speed * 0.032;',
        '    }',
        '  }',

        '  if (u_hasRipples > 0.5) {',
        '    for (int i = 0; i < ' + MAX_RIPPLES + '; i++) {',
        '      if (float(i) >= u_maxRipples) break;',
        '      vec4 r = u_ripples[i];',
        '      float age = u_time - r.z;',
        '      if (age > 0.0 && age < 4.2 && r.w > 0.001) {',
        '        vec2 dVec = vec2((uv.x - r.x) * aspect, uv.y - r.y);',
        '        float dist = length(dVec);',
        '        float radius = age * 0.36;',
        '        float band = dist - radius;',
        '        if (abs(band) < 0.45) {',
        '          float fade = exp(-age * 1.15) * exp(-dist * 1.2);',
        '          float envelope = exp(-band * band * 75.0) * fade;',
        '          float ring = sin(band * 48.0) * envelope;',
        '          float trail = 0.0;',
        '          if (u_octaves >= 3.0) {',
        '            float b2 = band + 0.045;',
        '            trail = sin(b2 * 32.0) * exp(-b2 * b2 * 42.0) * exp(-age * 1.35) * 0.45;',
        '          }',
        '          h += (ring + trail) * r.w * 0.055;',
        '        }',
        '      }',
        '    }',
        '  }',
        '  return h;',
        '}',

        'void main() {',
        '  float aspect = u_resolution.x / max(1.0, u_resolution.y);',
        '  float hC = waterHeight(vUv, aspect);',
        normalCalcShader,
        '  vec3 normal = normalize(vec3(slope * 38.0, 1.0));',

        '  vec3 light1 = normalize(vec3(-0.45, 0.65, 1.0));',
        '  vec3 light2 = normalize(vec3(0.55, -0.35, 0.9));',
        '  vec3 viewDir = vec3(0.0, 0.0, 1.0);',

        '  float diff1 = max(dot(normal, light1), 0.0);',
        '  float spec1 = pow(max(dot(reflect(-light1, normal), viewDir), 0.0), 42.0);',
        '  float spec2 = (u_octaves >= 3.0) ? pow(max(dot(reflect(-light2, normal), viewDir), 0.0), 28.0) : 0.0;',

        '  float slopeMag = length(normal.xy);',
        '  float caustic = smoothstep(0.02, 0.36, slopeMag) * 0.085;',
        '  float tint = clamp((diff1 - 0.72) * 0.35 + hC * 1.6, -0.08, 0.09);',

        '  vec3 baseWhite = vec3(0.961, 0.961, 0.961);',
        '  vec3 silverShadow = vec3(0.845, 0.858, 0.875);',
        '  vec3 pearlHighlight = vec3(1.0, 1.0, 1.0);',

        '  vec3 color = mix(baseWhite, silverShadow, clamp(caustic - tint * 0.55, 0.0, 0.55));',
        '  color = mix(color, pearlHighlight, clamp(spec1 * 0.85 + spec2 * 0.45 + max(tint, 0.0) * 1.5, 0.0, 0.92));',
        '  gl_FragColor = vec4(color, 1.0);',
        '}'
      ].join('\n')
    });

    var quadGeo = new THREE.PlaneGeometry(2, 2);
    var waterQuad = new THREE.Mesh(quadGeo, waterMaterial);
    waterScene.add(waterQuad);

    // Offscreen scaled blit pass for medium/low tiers (keeps wireframe sharp while lowering fragment cost)
    var blitScene = new THREE.Scene();
    var blitUniforms = { tDiffuse: { value: null } };
    var blitMaterial = new THREE.ShaderMaterial({
      uniforms: blitUniforms,
      depthWrite: false,
      depthTest: false,
      vertexShader: [
        'varying vec2 vUv;',
        'void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }'
      ].join('\n'),
      fragmentShader: [
        'precision mediump float;',
        'uniform sampler2D tDiffuse;',
        'varying vec2 vUv;',
        'void main() { gl_FragColor = texture2D(tDiffuse, vUv); }'
      ].join('\n')
    });
    var blitQuad = new THREE.Mesh(quadGeo, blitMaterial);
    blitScene.add(blitQuad);

    var waterTarget = null;
    var waterTargetW = 0;
    var waterTargetH = 0;

    function ensureWaterTarget(viewW, viewH, ratio, scale) {
      if (scale >= 0.99) {
        if (waterTarget) {
          waterTarget.dispose();
          waterTarget = null;
          blitUniforms.tDiffuse.value = null;
        }
        return;
      }
      var targetW = Math.max(64, Math.round(viewW * ratio * scale));
      var targetH = Math.max(64, Math.round(viewH * ratio * scale));
      if (waterTarget && waterTargetW === targetW && waterTargetH === targetH) return;
      if (waterTarget) waterTarget.dispose();
      waterTargetW = targetW;
      waterTargetH = targetH;
      waterTarget = new THREE.WebGLRenderTarget(targetW, targetH, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        stencilBuffer: false
      });
      blitUniforms.tDiffuse.value = waterTarget.texture;
    }

    // ── Pass 2: GPU-Driven Wireframe Liquid Topology ──
    var terrainUniforms = {
      u_time: { value: 0 },
      u_color: { value: new THREE.Color(0x00d9f5) },
      u_emissive: { value: new THREE.Color(0x7c3aed) },
      u_opacity: { value: 0.25 }
    };

    var terrainMaterial = new THREE.ShaderMaterial({
      uniforms: terrainUniforms,
      wireframe: true,
      transparent: true,
      depthWrite: false,
      vertexShader: [
        'uniform float u_time;',
        'varying float vCrest;',
        'varying float vFog;',
        'void main() {',
        '  vec3 pos = position;',
        '  float z =',
        '    sin(pos.x * 0.05 + u_time * 0.5) * 5.0 +',
        '    cos(pos.y * 0.05 + u_time * 0.3) * 5.0 +',
        '    sin((pos.x + pos.y) * 0.02 + u_time * 0.8) * 3.0;',
        '  pos.z += z;',
        '  vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);',
        '  float dist = -mvPosition.z;',
        '  vFog = clamp(1.0 - exp(-pow(dist * 0.0028, 2.0)), 0.0, 0.72);',
        '  vCrest = clamp((z + 13.0) / 26.0, 0.0, 1.0);',
        '  gl_Position = projectionMatrix * mvPosition;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'precision mediump float;',
        'uniform vec3 u_color;',
        'uniform vec3 u_emissive;',
        'uniform float u_opacity;',
        'varying float vCrest;',
        'varying float vFog;',
        'void main() {',
        '  vec3 col = mix(u_color, u_emissive, (1.0 - vCrest) * 0.45 + vFog * 0.35);',
        '  float alpha = u_opacity * (1.0 - vFog * 0.55);',
        '  gl_FragColor = vec4(col, alpha);',
        '}'
      ].join('\n')
    });

    var currentSegments = settings.wireframeSegments || 44;
    var terrainGeo = new THREE.PlaneGeometry(400, 400, currentSegments, currentSegments);
    var plane = new THREE.Mesh(terrainGeo, terrainMaterial);
    plane.rotation.x = -Math.PI / 2;
    scene.add(plane);

    function rebuildTerrainGeometry(nextSegments) {
      if (nextSegments === currentSegments) return;
      currentSegments = nextSegments;
      var nextGeo = new THREE.PlaneGeometry(400, 400, nextSegments, nextSegments);
      plane.geometry = nextGeo;
      terrainGeo.dispose();
      terrainGeo = nextGeo;
    }

    // ── Pointer & Ripple Ring Buffer (coalesced once per frame, zero duplicate touch events) ──
    var rippleIndex = 0;
    var lastRippleTime = -1;
    var lastPtrX = 0.5;
    var lastPtrY = 0.5;
    var ptrInitialized = false;
    var pendingPointer = null;
    var elapsed = 0;

    function addRipple(normX, normY, strength) {
      rippleUniforms[rippleIndex].set(normX, normY, elapsed, strength);
      rippleIndex = (rippleIndex + 1) % MAX_RIPPLES;
      lastRippleTime = elapsed;
    }

    function handlePointerMove(clientX, clientY, isTouch) {
      var nx = clientX / viewportWidth;
      var ny = 1.0 - clientY / viewportHeight;

      if (!ptrInitialized) {
        ptrInitialized = true;
        lastPtrX = nx;
        lastPtrY = ny;
      }

      var vx = (nx - lastPtrX) * 16.0;
      var vy = (ny - lastPtrY) * 16.0;
      var speed = Math.hypot(vx, vy);

      waterUniforms.u_pointer.value.set(nx, ny);
      waterUniforms.u_pointerVel.value.set(
        waterUniforms.u_pointerVel.value.x * 0.6 + vx * 0.4,
        waterUniforms.u_pointerVel.value.y * 0.6 + vy * 0.4
      );

      var minInterval = isTouch ? 0.085 : 0.065;
      if (speed > 0.035 && elapsed - lastRippleTime > minInterval) {
        addRipple(nx, ny, Math.min(1.0, 0.35 + speed * 0.55));
      }

      lastPtrX = nx;
      lastPtrY = ny;
    }

    var supportsPointerEvent = 'PointerEvent' in window;
    var onPointerMove = function (e) {
      if (settings.prefersReducedMotion) return;
      pendingPointer = [e.clientX, e.clientY, e.pointerType === 'touch'];
    };
    var onPointerDown = function (e) {
      if (settings.prefersReducedMotion) return;
      addRipple(e.clientX / viewportWidth, 1.0 - e.clientY / viewportHeight, 1.35);
    };
    var onLegacyTouchMove = function (e) {
      if (settings.prefersReducedMotion) return;
      var t = e.touches[0];
      if (t) pendingPointer = [t.clientX, t.clientY, true];
    };
    var onLegacyTouchStart = function (e) {
      if (settings.prefersReducedMotion) return;
      var t = e.changedTouches[0];
      if (t) addRipple(t.clientX / viewportWidth, 1.0 - t.clientY / viewportHeight, 1.35);
    };
    var onLegacyMouseMove = function (e) {
      if (settings.prefersReducedMotion) return;
      pendingPointer = [e.clientX, e.clientY, false];
    };
    var onLegacyMouseDown = function (e) {
      if (settings.prefersReducedMotion) return;
      addRipple(e.clientX / viewportWidth, 1.0 - e.clientY / viewportHeight, 1.35);
    };

    if (supportsPointerEvent) {
      window.addEventListener('pointermove', onPointerMove, { passive: true });
      window.addEventListener('pointerdown', onPointerDown, { passive: true });
    } else {
      window.addEventListener('touchmove', onLegacyTouchMove, { passive: true });
      window.addEventListener('touchstart', onLegacyTouchStart, { passive: true });
      window.addEventListener('mousemove', onLegacyMouseMove, { passive: true });
      window.addEventListener('mousedown', onLegacyMouseDown, { passive: true });
    }

    var scrollY = window.scrollY;
    var onScroll = function () { scrollY = window.scrollY; };
    window.addEventListener('scroll', onScroll, { passive: true });

    // ── Sizing & Adaptive Quality ──
    function syncSizeAndQuality() {
      settings = getSettings();
      viewportWidth = Math.max(1, window.innerWidth);
      viewportHeight = Math.max(1, window.innerHeight);
      renderRatio = computeRenderRatio(viewportWidth, viewportHeight, settings);

      camera.aspect = viewportWidth / viewportHeight;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(renderRatio);
      renderer.setSize(viewportWidth, viewportHeight, true);

      var scale = settings.waterScale || 1.0;
      waterUniforms.u_resolution.value.set(viewportWidth, viewportHeight);
      waterUniforms.u_pixelRatio.value = renderRatio * scale;
      waterUniforms.u_octaves.value = settings.waterOctaves || 3;
      waterUniforms.u_maxRipples.value = settings.waterMaxRipples || 8;

      ensureWaterTarget(viewportWidth, viewportHeight, renderRatio, scale);
      rebuildTerrainGeometry(settings.wireframeSegments || 44);
    }

    syncSizeAndQuality();

    // ── Render Loop (coalesced resize, delta-time, FPS cap, occlusion/visibility pause) ──
    var rafId = null;
    var contextLost = false;
    var isOccluded = false;
    var resizePending = false;
    var lastFrameTime = null;
    var lastRenderTime = null;

    function renderFrame(dtSec) {
      if (contextLost) return;
      elapsed += dtSec;

      if (pendingPointer) {
        handlePointerMove(pendingPointer[0], pendingPointer[1], pendingPointer[2]);
        pendingPointer = null;
      }

      var maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      var scrollFrac = Math.min(1, Math.max(0, scrollY / maxScroll));
      var depthWave = Math.sin(scrollFrac * Math.PI * 2.0);
      var depthCos = Math.cos(scrollFrac * Math.PI * 2.0);

      // Keep the WebGL universe continuously framed across the entire page height
      // while adding smooth spatial depth & parallax as the user scrolls.
      plane.position.y = -18 + Math.sin(scrollFrac * Math.PI) * 6.0;
      camera.position.z = 92 + depthCos * 14.0;
      camera.position.y = 20 + depthWave * 4.5;
      plane.rotation.z = elapsed * 0.05 + scrollFrac * Math.PI * 0.65;

      waterUniforms.u_time.value = elapsed;
      terrainUniforms.u_time.value = elapsed;
      // Fast path: skip the 12-iteration ripple loop when no ripple is active
      waterUniforms.u_hasRipples.value = (lastRippleTime >= 0 && (elapsed - lastRippleTime) < 4.4) ? 1.0 : 0.0;

      // Frame-rate-independent pointer wake damping
      var damp = Math.pow(0.92, Math.min(dtSec * 60, 4));
      waterUniforms.u_pointerVel.value.multiplyScalar(damp);

      if (waterTarget) {
        renderer.setRenderTarget(waterTarget);
        renderer.render(waterScene, waterCamera);
        renderer.setRenderTarget(null);
        renderer.render(blitScene, waterCamera);
      } else {
        renderer.setRenderTarget(null);
        renderer.render(waterScene, waterCamera);
      }

      renderer.clearDepth();
      renderer.render(scene, camera);
    }

    function animate(now) {
      rafId = null;
      if (document.hidden || isOccluded || contextLost || settings.prefersReducedMotion) return;

      if (resizePending) {
        resizePending = false;
        syncSizeAndQuality();
      }

      var rawDtMs = lastFrameTime === null ? 1000 / 60 : now - lastFrameTime;
      lastFrameTime = now;
      if (perf && rawDtMs < 250) perf.recordFrame(rawDtMs);

      var minIntervalMs = 1000 / Math.max(15, settings.waterTargetFPS || 60);
      if (lastRenderTime === null || now - lastRenderTime >= minIntervalMs - 1.5) {
        var dtSec = lastRenderTime === null ? 0 : Math.min((now - lastRenderTime) / 1000, 0.05);
        lastRenderTime = now;
        renderFrame(dtSec);
      }

      rafId = requestAnimationFrame(animate);
    }

    function startLoop() {
      if (rafId !== null || document.hidden || isOccluded || contextLost || settings.prefersReducedMotion) return;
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
    }

    renderFrame(0);
    startLoop();

    // Context loss & restoration
    var onContextLost = function (e) {
      e.preventDefault();
      contextLost = true;
      stopLoop();
      enableFallback();
    };
    var onContextRestored = function () {
      contextLost = false;
      container.classList.remove('webgl-fallback');
      document.documentElement.setAttribute('data-webgl', 'supported');
      syncSizeAndQuality();
      renderFrame(0);
      startLoop();
    };
    canvas.addEventListener('webglcontextlost', onContextLost, false);
    canvas.addEventListener('webglcontextrestored', onContextRestored, false);

    // Visibility pause/resume with pointer velocity reset
    var onVisibilityChange = function () {
      if (document.hidden) {
        stopLoop();
        pendingPointer = null;
        waterUniforms.u_pointerVel.value.set(0, 0);
      } else {
        startLoop();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    // Coalesce resize bursts into the animation loop rather than reallocating repeatedly
    var onResize = function () {
      resizePending = true;
      if (settings.prefersReducedMotion) {
        resizePending = false;
        syncSizeAndQuality();
        renderFrame(0);
      }
    };
    var onOrientation = function () {
      setTimeout(onResize, 220);
    };
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('orientationchange', onOrientation, { passive: true });

    var unsubscribePerf = perf
      ? perf.onChange(function () {
          syncSizeAndQuality();
          if (settings.prefersReducedMotion) {
            stopLoop();
            renderFrame(0);
          } else {
            startLoop();
          }
        })
      : function () {};

    function dispose() {
      stopLoop();
      unsubscribePerf();
      if (supportsPointerEvent) {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerdown', onPointerDown);
      } else {
        window.removeEventListener('touchmove', onLegacyTouchMove);
        window.removeEventListener('touchstart', onLegacyTouchStart);
        window.removeEventListener('mousemove', onLegacyMouseMove);
        window.removeEventListener('mousedown', onLegacyMouseDown);
      }
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onOrientation);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);

      if (waterTarget) waterTarget.dispose();
      quadGeo.dispose();
      waterMaterial.dispose();
      blitMaterial.dispose();
      terrainGeo.dispose();
      terrainMaterial.dispose();
      renderer.dispose();
    }

    window.PortfolioWebGL = {
      setOccluded: function (occluded) {
        var next = Boolean(occluded);
        if (next === isOccluded) return;
        isOccluded = next;
        if (isOccluded) stopLoop();
        else startLoop();
      },
      dispose: dispose
    };

    window.addEventListener('beforeunload', dispose, { once: true });
  }

  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(bootScene, { timeout: 600 });
  } else if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(function () { setTimeout(bootScene, 0); });
  } else {
    setTimeout(bootScene, 16);
  }
})();
