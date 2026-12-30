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
    scene.fog = new THREE.FogExp2(0x090514, 0.002); // matches body bg color

    const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.z = 100;
    camera.position.y = 20;

    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(renderer.domElement);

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
    const clock = new THREE.Clock();
    const positionAttribute = geometry.attributes.position;

    // Interacting with scroll
    let scrollY = window.scrollY;
    window.addEventListener('scroll', () => {
      scrollY = window.scrollY;
    }, { passive: true });

    let rafId = null;

    function renderFrame(elapsedTime) {
      // Animate vertices (Liquid Wave Effect)
      for (let i = 0; i < positionAttribute.count; i++) {
        const x = positionAttribute.getX(i);
        const y = positionAttribute.getY(i);

        // Create a complex wave using sine and cosine functions
        const z =
          Math.sin(x * 0.05 + elapsedTime * 0.5) * 5 +
          Math.cos(y * 0.05 + elapsedTime * 0.3) * 5 +
          Math.sin((x + y) * 0.02 + elapsedTime * 0.8) * 3;

        positionAttribute.setZ(i, z);
      }

      positionAttribute.needsUpdate = true;

      // React to scroll: slightly move the plane and rotate based on scroll
      plane.position.y = -20 + scrollY * 0.01;
      camera.position.z = 100 - scrollY * 0.01;

      // Rotate slowly over time
      plane.rotation.z = elapsedTime * 0.05;

      renderer.render(scene, camera);
    }

    // Render Loop
    function animate() {
      if (document.hidden) {
        rafId = null;
        return;
      }
      rafId = requestAnimationFrame(animate);
      renderFrame(clock.getElapsedTime());
    }

    if (prefersReducedMotion) {
      renderFrame(0);
    } else {
      animate();
    }

    document.addEventListener('visibilitychange', () => {
      if (prefersReducedMotion) return;
      if (document.hidden && rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      } else if (!document.hidden && !rafId) {
        animate();
      }
    });

    // Handle Resize
    window.addEventListener('resize', () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      if (prefersReducedMotion) renderFrame(0);
    });
  }
}
