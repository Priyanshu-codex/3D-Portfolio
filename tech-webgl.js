// tech-webgl.js
const techContainer = document.getElementById('tech-canvas-container');

if (techContainer && typeof THREE !== 'undefined') {
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let techRenderer;
  try {
    techRenderer = new THREE.WebGLRenderer({ alpha: true, antialias: false });
  } catch (err) {
    console.warn('Tech WebGL shader unavailable:', err);
  }

  if (techRenderer) {
    const techScene = new THREE.Scene();
    
    // Create camera with orthographic projection for flat 2D shader effects
    const techCamera = new THREE.OrthographicCamera( -1, 1, 1, -1, 0.1, 10 );
    techCamera.position.z = 1;

    // Make it responsive to its container, not the full window
    const width = Math.max(1, techContainer.clientWidth);
    const height = Math.max(1, techContainer.clientHeight);
    const isTouchDevice = window.matchMedia('(hover: none), (pointer: coarse)').matches;
    const getTechPixelRatio = () => Math.min(window.devicePixelRatio || 1, isTouchDevice ? 1.5 : 2);
    const pixelRatio = getTechPixelRatio();
    techRenderer.setSize(width, height);
    techRenderer.setPixelRatio(pixelRatio);
    techContainer.appendChild(techRenderer.domElement);

    // Uniform variables for our shader
    const uniforms = {
      u_time: { type: "f", value: 1.0 },
      u_resolution: { type: "v2", value: new THREE.Vector2(width * pixelRatio, height * pixelRatio) },
      u_mouse: { type: "v2", value: new THREE.Vector2(0, 0) }
    };

    // The custom Shader material:
    // We use a simplex/fractal noise to create a smooth, dark, rolling liquid distortion effect.
    const techMaterial = new THREE.ShaderMaterial({
      uniforms: uniforms,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float u_time;
        uniform vec2 u_resolution;
        uniform vec2 u_mouse;
        varying vec2 vUv;

        // Basic standard hash-based pseudo-random
        float random (in vec2 st) {
            return fract(sin(dot(st.xy, vec2(12.9898,78.233))) * 43758.5453123);
        }

        // 2D Noise based on Morgan McGuire @morgan3d
        float noise (in vec2 st) {
            vec2 i = floor(st);
            vec2 f = fract(st);

            float a = random(i);
            float b = random(i + vec2(1.0, 0.0));
            float c = random(i + vec2(0.0, 1.0));
            float d = random(i + vec2(1.0, 1.0));

            vec2 u = f * f * (3.0 - 2.0 * f);

            return mix(a, b, u.x) +
                    (c - a)* u.y * (1.0 - u.x) +
                    (d - b) * u.x * u.y;
        }

        void main() {
            // Normalize pixel coordinates
            vec2 st = gl_FragCoord.xy / u_resolution.xy;
            
            // Mouse interaction (distort UV space based on mouse propinquity)
            float dist = distance(st, u_mouse);
            vec2 mouseWarp = (st - u_mouse) * smoothstep(0.5, 0.0, dist) * 0.1;
            
            // Generate moving liquid-like organic noise
            vec2 pos = vec2(st * 3.0) + mouseWarp;
            float n = noise(pos + u_time * 0.1);
            float n2 = noise(pos * 2.0 - u_time * 0.15);
            float pattern = noise(pos + n * 2.0 + n2 * 1.5);

            // Deep, dark premium aesthetic colors
            vec3 color1 = vec3(0.04, 0.02, 0.1); // deep royal purple
            vec3 color2 = vec3(0.0, 0.1, 0.2); // electric dark blue
            vec3 color3 = vec3(0.1, 0.0, 0.05); // dark neon magenta
            
            vec3 finalColor = mix(color1, color2, pattern);
            finalColor = mix(finalColor, color3, n2);
            
            // Multiply with a vignette to make edges fade smoothly into the black background
            float vignette = st.x * st.y * (1.0 - st.x) * (1.0 - st.y);
            vignette = smoothstep(0.0, 0.05, vignette);

            gl_FragColor = vec4(finalColor * vignette, 1.0);
        }
      `
    });

    const techGeometry = new THREE.PlaneGeometry(2, 2);
    const techMesh = new THREE.Mesh(techGeometry, techMaterial);
    techScene.add(techMesh);

    let techMouseX = 0;
    let techMouseY = 0;

    // Track absolute mouse & touch pos formatted to WebGL space
    const updateTechPointer = (clientX, clientY) => {
      techMouseX = clientX / Math.max(1, window.innerWidth);
      techMouseY = 1.0 - (clientY / Math.max(1, window.innerHeight));
      uniforms.u_mouse.value.x += (techMouseX - uniforms.u_mouse.value.x) * 0.1;
      uniforms.u_mouse.value.y += (techMouseY - uniforms.u_mouse.value.y) * 0.1;
    };
    window.addEventListener('mousemove', (e) => {
      updateTechPointer(e.clientX, e.clientY);
    }, { passive: true });
    window.addEventListener('touchmove', (e) => {
      const t = e.touches[0];
      if (t) updateTechPointer(t.clientX, t.clientY);
    }, { passive: true });

    let isVisible = true;
    let techRafId = null;

    function techAnimate() {
      if (document.hidden || !isVisible) {
        techRafId = null;
        return;
      }
      techRafId = requestAnimationFrame(techAnimate);
      uniforms.u_time.value += 0.01;
      techRenderer.render(techScene, techCamera);
    }

    function startTechLoop() {
      if (!prefersReducedMotion && !document.hidden && isVisible && !techRafId) {
        techAnimate();
      }
    }

    if (typeof IntersectionObserver !== 'undefined') {
      const techObserver = new IntersectionObserver((entries) => {
        isVisible = entries.some((entry) => entry.isIntersecting);
        if (isVisible) {
          startTechLoop();
        } else if (techRafId) {
          cancelAnimationFrame(techRafId);
          techRafId = null;
        }
      }, { rootMargin: '200px 0px' });
      techObserver.observe(techContainer);
    }

    if (prefersReducedMotion) {
      techRenderer.render(techScene, techCamera);
    } else {
      startTechLoop();
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && techRafId) {
        cancelAnimationFrame(techRafId);
        techRafId = null;
      } else {
        startTechLoop();
      }
    });

    const handleTechResize = () => {
      const newWidth = techContainer.clientWidth;
      const newHeight = techContainer.clientHeight;
      if (newWidth <= 0 || newHeight <= 0) return;
      const currentPixelRatio = getTechPixelRatio();
      techRenderer.setSize(newWidth, newHeight);
      techRenderer.setPixelRatio(currentPixelRatio);
      uniforms.u_resolution.value.x = newWidth * currentPixelRatio;
      uniforms.u_resolution.value.y = newHeight * currentPixelRatio;
      if (prefersReducedMotion) techRenderer.render(techScene, techCamera);
    };
    window.addEventListener('resize', handleTechResize, { passive: true });
    window.addEventListener('orientationchange', () => setTimeout(handleTechResize, 220), { passive: true });
  }
}
