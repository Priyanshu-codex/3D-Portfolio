// webgl.js
const container = document.getElementById('webgl-container');

if (container && typeof THREE !== 'undefined') {
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  } catch (err) {
    console.warn('WebGL background unavailable:', err);
  }

  if (renderer) {
    // Basic Setup
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x090514, 0.002); // matches existing scene setup

    const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.z = 100;
    camera.position.y = 20;

    // Render at a device-aware pixel budget; CSS dimensions and all effects stay intact.
    const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
    const pixelBudget = coarsePointer ? 700000 : 1800000;
    let quality = 1;
    let viewportWidth = Math.max(1, window.innerWidth);
    let viewportHeight = Math.max(1, window.innerHeight);
    let renderRatio = 1;
    function resizeRenderer() {
      viewportWidth = Math.max(1, window.innerWidth);
      viewportHeight = Math.max(1, window.innerHeight);
      const ceiling = Math.min(window.devicePixelRatio || 1, 2,
        Math.sqrt(pixelBudget / (viewportWidth * viewportHeight)));
      // Never raise the ratio above the pixel budget, even on ultra-wide/8K displays.
      renderRatio = ceiling * quality;
      renderer.setPixelRatio(renderRatio);
      renderer.setSize(viewportWidth, viewportHeight);
    }
    resizeRenderer();
    renderer.autoClear = false;
    container.appendChild(renderer.domElement);

    // ── Interactive Liquid Water Shader Layer (same WebGL context & RAF loop) ──
    const MAX_RIPPLES = 12;
    const rippleUniforms = [];
    for (let i = 0; i < MAX_RIPPLES; i++) {
      rippleUniforms.push(new THREE.Vector4(-10, -10, -100, 0));
    }

    const waterScene = new THREE.Scene();
    const waterCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const waterUniforms = {
      u_time: { value: 0 },
      u_pixelRatio: { value: renderRatio },
      u_resolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
      u_ripples: { value: rippleUniforms },
      u_pointer: { value: new THREE.Vector2(0.5, 0.5) },
      u_pointerVel: { value: new THREE.Vector2(0, 0) }
    };

    // One height evaluation per fragment when hardware derivatives are available.
    // Legacy contexts retain the original finite-difference path.
    const useDerivatives = renderer.capabilities.isWebGL2 ||
      renderer.extensions.has('OES_standard_derivatives');
    const waterMaterial = new THREE.ShaderMaterial({
      extensions: { derivatives: useDerivatives },
      uniforms: waterUniforms,
      depthWrite: false,
      depthTest: false,
      transparent: true,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        uniform float u_time;
        uniform float u_pixelRatio;
        uniform vec2 u_resolution;
        uniform vec4 u_ripples[${MAX_RIPPLES}];
        uniform vec2 u_pointer;
        uniform vec2 u_pointerVel;
        varying vec2 vUv;

        // Smooth ambient multi-directional water height + interactive ripple superposition
        float waterHeight(vec2 uv, float aspect) {
          vec2 p = vec2(uv.x * aspect, uv.y);

          // Slow, organic ambient liquid flow (subtle white/silver water surface)
          float h = 0.0;
          h += sin(p.x * 3.1 + u_time * 0.42 + cos(p.y * 2.4 - u_time * 0.28) * 1.15) * 0.016;
          h += sin(p.y * 4.2 - u_time * 0.36 + sin(p.x * 2.8 + u_time * 0.22) * 0.9) * 0.013;
          h += cos((p.x + p.y) * 5.8 + u_time * 0.55) * 0.006;
          h += sin((p.x * 0.7 - p.y * 1.3) * 8.5 - u_time * 0.48) * 0.003;

          // Subtle directional wake right around active pointer movement
          vec2 dp = vec2((uv.x - u_pointer.x) * aspect, uv.y - u_pointer.y);
          float dPtr = length(dp);
          float speed = clamp(length(u_pointerVel), 0.0, 1.5);
          if (speed > 0.001) {
            vec2 dir = normalize(u_pointerVel + vec2(0.0001));
            float aligned = dot(dp, dir);
            h += sin(dPtr * 36.0 - u_time * 7.5 + aligned * 12.0) * exp(-dPtr * 7.5) * speed * 0.032;
          }

          // Expanding circular ripples from mouse moves, clicks, and touch interactions
          for (int i = 0; i < ${MAX_RIPPLES}; i++) {
            vec4 r = u_ripples[i];
            float age = u_time - r.z;
            if (age > 0.0 && age < 4.5 && r.w > 0.001) {
              vec2 dVec = vec2((uv.x - r.x) * aspect, uv.y - r.y);
              float dist = length(dVec);
              float radius = age * 0.36;
              float band = dist - radius;

              // Wave packet envelope with fluid damping over distance and time
              float envelope = exp(-band * band * 75.0) * exp(-age * 1.15) * exp(-dist * 1.2);
              float ring = sin(band * 48.0) * envelope;

              // Secondary trailing harmonic for crisp liquid realism
              float trail = sin((band + 0.045) * 32.0) * exp(-(band + 0.045) * (band + 0.045) * 42.0) * exp(-age * 1.35) * 0.45;
              h += (ring + trail) * r.w * 0.055;
            }
          }

          return h;
        }

        void main() {
          float aspect = u_resolution.x / max(1.0, u_resolution.y);
          vec2 eps = vec2(1.5 / max(1.0, u_resolution.x), 1.5 / max(1.0, u_resolution.y));

          // Finite-difference surface normal for crisp refraction & silver specular highlights
          float hC = waterHeight(vUv, aspect);
          ${useDerivatives ? `
          // Screen-space derivatives already share work across adjacent fragments.
          // Scale to the original 1.5 CSS-pixel normal sample distance.
          vec2 slope = -vec2(dFdx(hC), dFdy(hC)) * (1.5 * u_pixelRatio);
          ` : `
          float hR = waterHeight(vUv + vec2(eps.x, 0.0), aspect);
          float hU = waterHeight(vUv + vec2(0.0, eps.y), aspect);
          vec2 slope = vec2(hC - hR, hC - hU);
          `}
          vec3 normal = normalize(vec3(slope * 38.0, 1.0));

          // Subtle refracted studio light directions (clear water over bright white floor)
          vec3 light1 = normalize(vec3(-0.45, 0.65, 1.0));
          vec3 light2 = normalize(vec3(0.55, -0.35, 0.9));
          vec3 viewDir = vec3(0.0, 0.0, 1.0);

          float diff1 = max(dot(normal, light1), 0.0);
          float spec1 = pow(max(dot(reflect(-light1, normal), viewDir), 0.0), 42.0);
          float spec2 = pow(max(dot(reflect(-light2, normal), viewDir), 0.0), 28.0);

          // Soft silver-grey refraction shading on wave troughs & bright pearl crests
          float slopeMag = length(normal.xy);
          float caustic = smoothstep(0.02, 0.36, slopeMag) * 0.085;
          float tint = clamp((diff1 - 0.72) * 0.35 + hC * 1.6, -0.08, 0.09);

          vec3 baseWhite = vec3(0.961, 0.961, 0.961); // matches #f5f5f5
          vec3 silverShadow = vec3(0.845, 0.858, 0.875);
          vec3 pearlHighlight = vec3(1.0, 1.0, 1.0);

          vec3 color = mix(baseWhite, silverShadow, clamp(caustic - tint * 0.55, 0.0, 0.55));
          color = mix(color, pearlHighlight, clamp(spec1 * 0.85 + spec2 * 0.45 + max(tint, 0.0) * 1.5, 0.0, 0.92));

          gl_FragColor = vec4(color, 1.0);
        }
      `
    });

    const waterQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), waterMaterial);
    waterScene.add(waterQuad);

    // Ripple emitter state (ring buffer)
    let rippleIndex = 0;
    let lastRippleTime = 0;
    let lastPtrX = 0.5;
    let lastPtrY = 0.5;
    let ptrInitialized = false;

    const addRipple = (normX, normY, strength) => {
      rippleUniforms[rippleIndex].set(normX, normY, waterUniforms.u_time.value, strength);
      rippleIndex = (rippleIndex + 1) % MAX_RIPPLES;
    };

    const handlePointerMove = (clientX, clientY, isTouch) => {
      const nx = clientX / Math.max(1, window.innerWidth);
      const ny = 1.0 - clientY / Math.max(1, window.innerHeight);

      if (!ptrInitialized) {
        ptrInitialized = true;
        lastPtrX = nx;
        lastPtrY = ny;
      }

      const vx = (nx - lastPtrX) * 16.0;
      const vy = (ny - lastPtrY) * 16.0;
      const speed = Math.hypot(vx, vy);

      waterUniforms.u_pointer.value.set(nx, ny);
      waterUniforms.u_pointerVel.value.set(
        waterUniforms.u_pointerVel.value.x * 0.6 + vx * 0.4,
        waterUniforms.u_pointerVel.value.y * 0.6 + vy * 0.4
      );

      const now = waterUniforms.u_time.value;
      const minInterval = isTouch ? 0.075 : 0.065;
      if (speed > 0.035 && now - lastRippleTime > minInterval) {
        addRipple(nx, ny, Math.min(1.0, 0.35 + speed * 0.55));
        lastRippleTime = now;
      }

      lastPtrX = nx;
      lastPtrY = ny;
    };

    let pendingPointer = null;
    if (!prefersReducedMotion) {
      window.addEventListener('pointermove', (e) => {
        pendingPointer = [e.clientX, e.clientY, e.pointerType === 'touch'];
      }, { passive: true });

      window.addEventListener('pointerdown', (e) => {
        const nx = e.clientX / Math.max(1, window.innerWidth);
        const ny = 1.0 - e.clientY / Math.max(1, window.innerHeight);
        addRipple(nx, ny, 1.35);
      }, { passive: true });

      // Pointer Events already include touch; avoid processing the same gesture twice.
      if (!('PointerEvent' in window)) {
        window.addEventListener('touchmove', (e) => {
          const t = e.touches[0];
          if (t) pendingPointer = [t.clientX, t.clientY, true];
        }, { passive: true });
        window.addEventListener('touchstart', (e) => {
          const t = e.changedTouches[0];
          if (t) addRipple(t.clientX / viewportWidth, 1 - t.clientY / viewportHeight, 1.35);
        }, { passive: true });
        window.addEventListener('mousemove', (e) => {
          pendingPointer = [e.clientX, e.clientY, false];
        }, { passive: true });
        window.addEventListener('mousedown', (e) => {
          addRipple(e.clientX / viewportWidth, 1 - e.clientY / viewportHeight, 1.35);
        }, { passive: true });
      }
    }

    // Geometry & Material
    // We'll create a wireframe/solid hybrid plane to simulate a data/liquid topology
    const geometry = new THREE.PlaneGeometry(400, 400, 64, 64);

    // Soft gradient-like material
    const material = new THREE.MeshStandardMaterial({
      color: 0x00f0ff,
      wireframe: true,
      wireframeLinewidth: 1,
      emissive: 0x8800ff,
      emissiveIntensity: 0.6,
      transparent: true,
      opacity: 0.25,
    });

    const plane = new THREE.Mesh(geometry, material);
    plane.rotation.x = -Math.PI / 2;
    scene.add(plane);

    // Lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
    scene.add(ambientLight);

    const pointLight = new THREE.PointLight(0xffffff, 1);
    pointLight.position.set(0, 50, 0);
    scene.add(pointLight);

    // Animation / Vertex Displacement Logic
    // Offload the exact original terrain wave formula to the vertex shader.
    // No per-frame geometry upload or CPU trigonometry for thousands of vertices.
    const terrainTime = { value: 0 };
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTerrainTime = terrainTime;
      shader.vertexShader = 'uniform float uTerrainTime;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        transformed.z += sin(position.x * 0.05 + uTerrainTime * 0.5) * 5.0
          + cos(position.y * 0.05 + uTerrainTime * 0.3) * 5.0
          + sin((position.x + position.y) * 0.02 + uTerrainTime * 0.8) * 3.0;
      `);
    };

    // Interacting with scroll
    let scrollY = window.scrollY;
    window.addEventListener('scroll', () => {
      scrollY = window.scrollY;
    }, { passive: true });

    let rafId = null;
    let lastFrame = null;
    let elapsed = 0;
    let sampleMs = 0;
    let sampleCount = 0;
    let stableWindows = 0;
    let resizePending = false;

    function renderFrame(elapsedTime, dt = 1 / 60) {
      terrainTime.value = elapsedTime;
      waterUniforms.u_time.value = elapsedTime;
      if (pendingPointer) {
        handlePointerMove(...pendingPointer);
        pendingPointer = null;
      }

      // React to scroll: slightly move the plane and rotate based on scroll
      plane.position.y = -20 + scrollY * 0.01;
      camera.position.z = 100 - scrollY * 0.01;

      // Update liquid water uniform clock & damp pointer wake smoothly
      waterUniforms.u_pointerVel.value.multiplyScalar(Math.pow(0.92, dt * 60));

      // Rotate slowly over time
      plane.rotation.z = elapsedTime * 0.05;

      // Pass 1: Clear white/silver liquid water surface; Pass 2: Existing 3D wireframe terrain
      renderer.clear();
      renderer.render(waterScene, waterCamera);
      renderer.clearDepth();
      renderer.render(scene, camera);
    }

    function syncSize() {
      resizeRenderer();
      camera.aspect = viewportWidth / viewportHeight;
      camera.updateProjectionMatrix();
      waterUniforms.u_resolution.value.set(viewportWidth, viewportHeight);
      waterUniforms.u_pixelRatio.value = renderRatio;
    }

    // Hysteresis: reduce pixel workload when frames are consistently late,
    // recover detail gradually when there is sustained headroom.
    function adaptQuality(dtMs) {
      sampleMs += dtMs;
      sampleCount++;
      if (sampleMs < 1400) return;
      const avg = sampleMs / sampleCount;
      const before = quality;
      if (avg > 22) {
        quality = Math.max(0.5, quality * 0.85);
        stableWindows = 0;
      } else if (avg < 17.8) {
        if (++stableWindows >= 4) {
          quality = Math.min(1, quality + 0.08);
          stableWindows = 0;
        }
      } else stableWindows = 0;
      sampleMs = 0;
      sampleCount = 0;
      if (quality !== before) syncSize();
    }

    function animate(timestamp) {
      rafId = null;
      if (document.hidden) return;
      const rawDelta = lastFrame === null ? 1000 / 60 : timestamp - lastFrame;
      lastFrame = timestamp;
      const dt = Math.min(50, Math.max(0, rawDelta)) / 1000;
      elapsed += dt;
      if (resizePending) {
        resizePending = false;
        syncSize();
      }
      if (rawDelta < 250) adaptQuality(rawDelta);
      renderFrame(elapsed, dt);
      rafId = requestAnimationFrame(animate);
    }

    function startLoop() {
      if (!prefersReducedMotion && !document.hidden && rafId === null) {
        lastFrame = null;
        rafId = requestAnimationFrame(animate);
      }
    }

    if (prefersReducedMotion) renderFrame(0);
    else startLoop();

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null;
        lastFrame = null;
        pendingPointer = null;
        waterUniforms.u_pointerVel.value.set(0, 0);
        sampleMs = sampleCount = stableWindows = 0;
      } else startLoop();
    });

    // Coalesce resize bursts into the animation loop rather than reallocating twice.
    window.addEventListener('resize', () => {
      resizePending = true;
      if (prefersReducedMotion) {
        resizePending = false;
        syncSize();
        renderFrame(0);
      }
    }, { passive: true });
  }
}
