/**
 * Cinematic 3D Hyperspace Warp Tunnel
 * Dedicated WebGL scene for the "You are entering my freelance universe" section (.freelance-entry).
 * Features:
 *  - Inside-out THREE.CylinderGeometry (radius 4, length 80) with PerspectiveCamera(90°)
 *  - FogExp2(#090514, 0.04)
 *  - Custom GLSL shader: horizontal/vertical racing grid lines, cyan (#00f0ff) to purple (#8800FF)
 *    depth gradient, Z-depth twist (z * 0.15), breathing pulse (1 + 0.12 * sin(t * 3)), and
 *    speed-driven vertical streaks (pow(lineV, 2.0) * u_speed)
 *  - 300 lightweight radial THREE.LineSegments with additive blending
 *  - Global controller API: window.__warpTunnel.{setSpeed, setOpacity, getState, destroy}
 *  - ScrollTrigger reveal surge + pause when off-screen + WebGL context loss + reduced motion support
 */
(function () {
  'use strict';

  var STREAK_COUNT = 300;
  var TUNNEL_RADIUS = 4.0;
  var TUNNEL_LENGTH = 80.0;
  var FOG_DENSITY = 0.04;
  var MIN_SPEED = 0;
  var MAX_SPEED = 6;
  var CRUISE_SPEED = 1.0;
  var REVEAL_PEAK_SPEED = 2.6;

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function initWarpTunnel() {
    var container = document.getElementById('warp-tunnel-container');
    var section = container ? container.closest('.freelance-entry') : document.querySelector('.freelance-entry');
    if (!container || !section) return null;

    // Prevent duplicate initialization / duplicate global controller
    if (window.__warpTunnel && typeof window.__warpTunnel.destroy === 'function') {
      return window.__warpTunnel;
    }

    var perf = window.PortfolioPerf || null;
    var coarsePointer = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    var reducedMotionQuery = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    var prefersReducedMotion = !!(reducedMotionQuery && reducedMotionQuery.matches);

    var initialized = false;
    var destroyed = false;
    var isVisible = false;
    var contextLost = false;
    var renderer = null;
    var scene = null;
    var camera = null;
    var tunnelGeo = null;
    var tunnelMat = null;
    var tunnelMesh = null;
    var tunnelMeshBack = null;
    var streaksGeo = null;
    var streaksMat = null;
    var streaks = null;
    var uniforms = null;
    var rafId = null;
    var scrollTriggerInstance = null;
    var observer = null;
    var resizeObserver = null;
    var revealTween = null;

    var simTime = 0;
    var lastFrameTs = null;
    var currentSpeed = CRUISE_SPEED;
    var targetSpeed = CRUISE_SPEED;
    var currentOpacity = prefersReducedMotion ? 0.85 : 0.0;
    var targetOpacity = prefersReducedMotion ? 0.85 : 0.0;
    var manualOpacityOverride = false;
    var manualSpeedOverride = false;

    function getPixelRatio(w, h) {
      var budget = coarsePointer ? 420000 : 1200000;
      if (perf && typeof perf.getBudgetedDPR === 'function') {
        return perf.getBudgetedDPR(w, h, budget, coarsePointer ? 0.85 : 1.0);
      }
      return Math.min(window.devicePixelRatio || 1, coarsePointer ? 1.25 : 1.75);
    }

    function enableFallback() {
      container.classList.add('warp-fallback');
    }

    function syncSize() {
      if (!renderer || !camera || destroyed) return;
      var w = Math.max(1, container.clientWidth || window.innerWidth);
      var h = Math.max(1, container.clientHeight || window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(getPixelRatio(w, h));
      renderer.setSize(w, h);
      if (prefersReducedMotion && !contextLost) {
        renderer.render(scene, camera);
      }
    }

    function updateStreakOpacity() {
      if (!streaksMat) return;
      streaksMat.opacity = clamp(currentSpeed * 0.8, 0, 1) * currentOpacity;
    }

    function renderFrame(ts) {
      if (destroyed) return;
      if (!isVisible || contextLost || document.hidden) {
        rafId = null;
        lastFrameTs = null;
        return;
      }

      if (lastFrameTs === null) lastFrameTs = ts;
      var dt = Math.min(0.05, Math.max(0.001, (ts - lastFrameTs) / 1000));
      lastFrameTs = ts;

      // Smooth interpolation toward target speed & opacity
      currentSpeed += (targetSpeed - currentSpeed) * Math.min(1, dt * 6.0);
      currentOpacity += (targetOpacity - currentOpacity) * Math.min(1, dt * 4.5);

      simTime += dt * Math.max(0.05, currentSpeed);
      var t = simTime;

      // Camera flies forward continuously through the 80-unit tunnel
      camera.position.z = (t * 3.5) % TUNNEL_LENGTH - (TUNNEL_LENGTH * 0.5);

      // Update shader uniforms
      uniforms.u_time.value = t;
      uniforms.u_speed.value = currentSpeed;
      uniforms.u_opacity.value = currentOpacity;

      // Rotate & loop 300 cyan light streaks around camera
      if (streaks) {
        streaks.rotation.z = t * 0.2;
        streaks.position.z = camera.position.z;
        updateStreakOpacity();
      }

      renderer.render(scene, camera);

      if (!prefersReducedMotion) {
        rafId = window.requestAnimationFrame(renderFrame);
      } else {
        rafId = null;
      }
    }

    function startLoop() {
      if (destroyed || !initialized || contextLost || document.hidden || !isVisible) return;
      if (prefersReducedMotion) {
        renderer.render(scene, camera);
        return;
      }
      if (rafId === null) {
        lastFrameTs = null;
        rafId = window.requestAnimationFrame(renderFrame);
      }
    }

    function stopLoop() {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      lastFrameTs = null;
    }

    function onVisibilityChange() {
      if (document.hidden) stopLoop();
      else startLoop();
    }

    function onContextLost(e) {
      e.preventDefault();
      contextLost = true;
      stopLoop();
      enableFallback();
    }

    function onContextRestored() {
      contextLost = false;
      container.classList.remove('warp-fallback');
      syncSize();
      startLoop();
    }

    function buildScene() {
      if (initialized || destroyed) return;
      initialized = true;

      if (typeof THREE === 'undefined') {
        enableFallback();
        return;
      }

      try {
        renderer = new THREE.WebGLRenderer({
          alpha: true,
          antialias: !coarsePointer,
          powerPreference: coarsePointer ? 'low-power' : 'high-performance',
          depth: true,
          stencil: false
        });
      } catch (err) {
        console.warn('Warp tunnel WebGL unavailable, using CSS fallback:', err);
        enableFallback();
        return;
      }

      renderer.setClearColor(0x000000, 0);
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.background = 'transparent';
      container.appendChild(renderer.domElement);

      renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
      renderer.domElement.addEventListener('webglcontextrestored', onContextRestored, false);

      scene = new THREE.Scene();

      var w = Math.max(1, container.clientWidth || window.innerWidth);
      var h = Math.max(1, container.clientHeight || window.innerHeight);
      camera = new THREE.PerspectiveCamera(90, w / h, 0.1, 100);
      camera.position.set(0, 0, -40);
      camera.lookAt(0, 0, 100);

      // Inside-out CylinderGeometry (radius: 4, length: 80) rotated to align along Z axis
      var radialSegs = coarsePointer ? 32 : 48;
      var heightSegs = coarsePointer ? 48 : 80;
      tunnelGeo = new THREE.CylinderGeometry(
        TUNNEL_RADIUS,
        TUNNEL_RADIUS,
        TUNNEL_LENGTH,
        radialSegs,
        heightSegs,
        true
      );
      tunnelGeo.rotateX(Math.PI / 2);

      uniforms = {
        u_time: { value: 0.0 },
        u_speed: { value: currentSpeed },
        u_opacity: { value: currentOpacity },
        u_fogDensity: { value: FOG_DENSITY }
      };

      var vertexShader = [
        'uniform float u_time;',
        'varying vec2 vUv;',
        'varying float vDepth;',
        'varying float vViewDist;',
        'void main() {',
        '  vUv = uv;',
        '  vec3 pos = position;',
        '  // Breathing pulse effect',
        '  float pulse = 1.0 + 0.12 * sin(u_time * 3.0);',
        '  pos.xy *= pulse;',
        '  // Twist along tunnel Z depth',
        '  float angle = pos.z * 0.15;',
        '  float s = sin(angle);',
        '  float c = cos(angle);',
        '  pos.xy = mat2(c, -s, s, c) * pos.xy;',
        '  vDepth = (pos.z + 40.0) / 80.0;',
        '  vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);',
        '  vViewDist = -mvPosition.z;',
        '  gl_Position = projectionMatrix * mvPosition;',
        '}'
      ].join('\n');

      var fragmentShader = [
        'uniform float u_time;',
        'uniform float u_speed;',
        'uniform float u_opacity;',
        'uniform float u_fogDensity;',
        'varying vec2 vUv;',
        'varying float vDepth;',
        'varying float vViewDist;',
        'void main() {',
        '  // Horizontal and vertical racing grid lines (razor-sharp filaments)',
        '  float rawH = abs(sin(vUv.x * 28.0));',
        '  float rawV = abs(sin(vUv.y * 80.0 - u_time * 3.2));',
        '  float lineH = smoothstep(0.935, 1.0, rawH);',
        '  float lineV = smoothstep(0.92, 1.0, rawV);',
        '  // Depth-based cyan to purple gradient',
        '  float grad = clamp(0.5 + 0.5 * sin(vDepth * 6.28318 + u_time * 0.45), 0.0, 1.0);',
        '  // Speed streaks boosted by pow(lineV, 2.0) * u_speed',
        '  float streakBoost = pow(lineV, 2.0) * max(0.25, u_speed);',
        '  float grid = max(lineH * 0.72, lineV * 0.92);',
        '  float energy = grid + streakBoost * 0.78;',
        '  // Subtle ambient tunnel glow with soft near-camera & distance fade to transparent',
        '  float nearFade = smoothstep(0.0, 6.5, vViewDist);',
        '  float fogFactor = 1.0 - exp(-pow(vViewDist * u_fogDensity, 2.0));',
        '  vec3 richCyan = vec3(0.0, 0.72, 0.92);',
        '  vec3 richPurple = vec3(0.46, 0.05, 0.92);',
        '  vec3 col = mix(richCyan, richPurple, grad) * (0.85 + energy * 0.35);',
        '  float alpha = clamp(energy * 0.85 * nearFade * (1.0 - fogFactor * 0.88), 0.0, 1.0) * u_opacity;',
        '  gl_FragColor = vec4(col, alpha);',
        '}'
      ].join('\n');

      tunnelMat = new THREE.ShaderMaterial({
        uniforms: uniforms,
        vertexShader: vertexShader,
        fragmentShader: fragmentShader,
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false
      });

      // Dual seamless segments so camera always sees continuous infinite tunnel depth
      tunnelMesh = new THREE.Mesh(tunnelGeo, tunnelMat);
      tunnelMesh.position.z = 0;
      scene.add(tunnelMesh);

      tunnelMeshBack = new THREE.Mesh(tunnelGeo, tunnelMat);
      tunnelMeshBack.position.z = TUNNEL_LENGTH;
      scene.add(tunnelMeshBack);

      // 300 radial cyan light streaks (single GPU LineSegments draw call)
      var positions = new Float32Array(STREAK_COUNT * 2 * 3);
      for (var i = 0; i < STREAK_COUNT; i++) {
        var theta = Math.random() * Math.PI * 2;
        var radius = 1.0 + Math.random() * 2.5; // 1.0 - 3.5 units
        var length = 0.4 + Math.random() * 2.0; // 0.4 - 2.4 units
        var zStart = (Math.random() - 0.5) * TUNNEL_LENGTH;
        var x = Math.cos(theta) * radius;
        var y = Math.sin(theta) * radius;
        var base = i * 6;
        positions[base] = x;
        positions[base + 1] = y;
        positions[base + 2] = zStart;
        positions[base + 3] = x;
        positions[base + 4] = y;
        positions[base + 5] = zStart + length;
      }

      streaksGeo = new THREE.BufferGeometry();
      streaksGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

      streaksMat = new THREE.LineBasicMaterial({
        color: 0x0099cc,
        transparent: true,
        opacity: clamp(currentSpeed * 0.8, 0, 1) * currentOpacity,
        depthWrite: false
      });

      streaks = new THREE.LineSegments(streaksGeo, streaksMat);
      scene.add(streaks);

      syncSize();
    }

    function triggerRevealSequence() {
      if (destroyed || prefersReducedMotion) return;

      if (!manualOpacityOverride) targetOpacity = 1.0;
      if (!manualSpeedOverride) {
        if (revealTween) revealTween.kill();
        if (typeof gsap !== 'undefined') {
          var proxy = { s: currentSpeed };
          revealTween = gsap.timeline()
            .to(proxy, {
              s: REVEAL_PEAK_SPEED,
              duration: 0.75,
              ease: 'power3.out',
              onUpdate: function () {
                if (!manualSpeedOverride) targetSpeed = proxy.s;
              }
            })
            .to(proxy, {
              s: CRUISE_SPEED,
              duration: 1.6,
              ease: 'power2.out',
              onUpdate: function () {
                if (!manualSpeedOverride) targetSpeed = proxy.s;
              }
            });
        } else {
          targetSpeed = REVEAL_PEAK_SPEED;
          window.setTimeout(function () {
            if (!manualSpeedOverride && !destroyed) targetSpeed = CRUISE_SPEED;
          }, 900);
        }
      }
    }

    function setupScrollIntegration() {
      if (typeof ScrollTrigger === 'undefined' || scrollTriggerInstance) return;
      // Avoid duplicate ScrollTrigger registrations
      var existing = typeof ScrollTrigger.getById === 'function'
        ? ScrollTrigger.getById('warp-tunnel-reveal')
        : null;
      if (existing) {
        scrollTriggerInstance = existing;
        return;
      }

      scrollTriggerInstance = ScrollTrigger.create({
        id: 'warp-tunnel-reveal',
        trigger: section,
        start: 'top 85%',
        end: 'bottom 15%',
        onEnter: function () {
          buildScene();
          isVisible = true;
          triggerRevealSequence();
          startLoop();
        },
        onEnterBack: function () {
          buildScene();
          isVisible = true;
          triggerRevealSequence();
          startLoop();
        },
        onLeave: function () {
          isVisible = false;
          if (!manualOpacityOverride && !prefersReducedMotion) targetOpacity = 0.0;
          stopLoop();
        },
        onLeaveBack: function () {
          isVisible = false;
          if (!manualOpacityOverride && !prefersReducedMotion) targetOpacity = 0.0;
          stopLoop();
        }
      });
    }

    // Lazy initialize WebGL when the section nears viewport
    if ('IntersectionObserver' in window) {
      observer = new IntersectionObserver(function (entries) {
        var entry = entries[0];
        if (!entry) return;
        if (entry.isIntersecting) {
          buildScene();
          isVisible = true;
          if (prefersReducedMotion) {
            targetOpacity = 0.85;
            currentOpacity = 0.85;
            if (uniforms) uniforms.u_opacity.value = 0.85;
            updateStreakOpacity();
            if (renderer && scene && camera && !contextLost) {
              renderer.render(scene, camera);
            }
          } else {
            triggerRevealSequence();
            startLoop();
          }
        } else {
          isVisible = false;
          stopLoop();
        }
      }, { rootMargin: '320px 0px' });
      observer.observe(section);
    } else {
      buildScene();
      isVisible = true;
      triggerRevealSequence();
      startLoop();
    }

    if ('ResizeObserver' in window) {
      resizeObserver = new ResizeObserver(function () {
        if (initialized) syncSize();
      });
      resizeObserver.observe(container);
    }
    window.addEventListener('resize', syncSize, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);

    // Wire ScrollTrigger cleanly after scripts settle
    if (typeof ScrollTrigger !== 'undefined') {
      setupScrollIntegration();
    } else {
      window.addEventListener('load', setupScrollIntegration, { once: true });
    }

    function setSpeed(value) {
      var num = Number(value);
      if (!Number.isFinite(num)) return currentSpeed;
      manualSpeedOverride = true;
      targetSpeed = clamp(num, MIN_SPEED, MAX_SPEED);
      currentSpeed = targetSpeed;
      if (uniforms) uniforms.u_speed.value = currentSpeed;
      updateStreakOpacity();
      if (initialized && !contextLost && renderer && scene && camera && !rafId) {
        renderer.render(scene, camera);
      }
      return currentSpeed;
    }

    function setOpacity(value) {
      var num = Number(value);
      if (!Number.isFinite(num)) return currentOpacity;
      manualOpacityOverride = true;
      targetOpacity = clamp(num, 0, 1);
      currentOpacity = targetOpacity;
      if (uniforms) uniforms.u_opacity.value = currentOpacity;
      updateStreakOpacity();
      if (initialized && !contextLost && renderer && scene && camera && !rafId) {
        renderer.render(scene, camera);
      }
      return currentOpacity;
    }

    function getState() {
      return {
        initialized: initialized,
        visible: isVisible,
        speed: currentSpeed,
        opacity: currentOpacity,
        streakCount: STREAK_COUNT,
        radius: TUNNEL_RADIUS,
        length: TUNNEL_LENGTH,
        reducedMotion: prefersReducedMotion
      };
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      stopLoop();
      if (revealTween) {
        revealTween.kill();
        revealTween = null;
      }
      if (scrollTriggerInstance) {
        scrollTriggerInstance.kill();
        scrollTriggerInstance = null;
      }
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      window.removeEventListener('resize', syncSize);
      document.removeEventListener('visibilitychange', onVisibilityChange);

      if (renderer && renderer.domElement) {
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
        renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      }
      if (tunnelGeo) tunnelGeo.dispose();
      if (tunnelMat) tunnelMat.dispose();
      if (streaksGeo) streaksGeo.dispose();
      if (streaksMat) streaksMat.dispose();
      if (renderer) renderer.dispose();

      renderer = null;
      scene = null;
      camera = null;
      tunnelGeo = null;
      tunnelMat = null;
      tunnelMesh = null;
      tunnelMeshBack = null;
      streaksGeo = null;
      streaksMat = null;
      streaks = null;
      uniforms = null;

      try {
        delete window.__warpTunnel;
      } catch (_) {
        window.__warpTunnel = undefined;
      }
    }

    var controller = {
      setSpeed: setSpeed,
      setOpacity: setOpacity,
      getState: getState,
      destroy: destroy
    };

    window.__warpTunnel = controller;
    return controller;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initWarpTunnel, { once: true });
  } else {
    initWarpTunnel();
  }
})();
