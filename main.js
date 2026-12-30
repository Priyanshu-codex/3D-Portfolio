const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const hasFinePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

// Coalesce high-frequency input into a single visual update per display frame.
function frameLatest(callback) {
  let frame = null;
  let latest;
  const run = (...args) => {
    latest = args;
    if (frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      const next = latest;
      latest = undefined;
      callback(...next);
    });
  };
  run.cancel = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    latest = undefined;
  };
  return run;
}

// Initialize Lenis Smooth Scrolling (guarded if CDN failed or throws)
let lenis = null;
if (typeof Lenis !== 'undefined' && !prefersReducedMotion) {
  try {
    lenis = new Lenis({
      duration: 1.15,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      direction: 'vertical',
      gestureDirection: 'vertical',
      smooth: true,
      mouseMultiplier: 1,
      smoothTouch: false,
      touchMultiplier: 1.5,
      infinite: false,
    });
  } catch (err) {
    console.warn('Lenis initialization failed, falling back to native scroll:', err);
    lenis = null;
  }
}

// Setup GSAP with Lenis (single unified RAF loop via gsap.ticker)
const hasGSAP = typeof gsap !== 'undefined' && typeof ScrollTrigger !== 'undefined';
let resizeRefreshTimer = null;

function refreshScrollLayout() {
  if (lenis && typeof lenis.resize === 'function') {
    lenis.resize();
  }
  if (hasGSAP) {
    ScrollTrigger.refresh();
  }
}

if (hasGSAP) {
  gsap.registerPlugin(ScrollTrigger);

  if (lenis) {
    lenis.on('scroll', ScrollTrigger.update);

    gsap.ticker.add((time) => {
      lenis.raf(time * 1000);
    });

    gsap.ticker.lagSmoothing(0);
  }

  window.addEventListener('load', refreshScrollLayout);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(refreshScrollLayout).catch(() => {});
  }
  window.addEventListener('resize', () => {
    clearTimeout(resizeRefreshTimer);
    resizeRefreshTimer = setTimeout(refreshScrollLayout, 180);
  }, { passive: true });
} else if (lenis) {
  let lenisRafId = null;
  function lenisRaf(time) {
    if (document.hidden) {
      lenisRafId = null;
      return;
    }
    lenis.raf(time);
    lenisRafId = requestAnimationFrame(lenisRaf);
  }
  lenisRafId = requestAnimationFrame(lenisRaf);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && lenisRafId) {
      cancelAnimationFrame(lenisRafId);
      lenisRafId = null;
    } else if (!document.hidden && !lenisRafId) {
      lenisRafId = requestAnimationFrame(lenisRaf);
    }
  });
}

// Smooth Anchor Navigation & "Start a Project" CTA
function scrollToTarget(selector) {
  const target = document.querySelector(selector);
  if (!target) return;

  if (lenis) {
    lenis.scrollTo(target, { duration: 1.15 });
  } else {
    target.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'start' });
  }
}

document.querySelectorAll('a[href^="#"]').forEach((link) => {
  const href = link.getAttribute('href');
  if (!href || href === '#') return;
  link.addEventListener('click', (e) => {
    const target = document.querySelector(href);
    if (!target) return;
    e.preventDefault();
    scrollToTarget(href);
  });
});

// Custom Cursor Logic (only for fine-pointer devices)
const cursorDot = document.querySelector('.cursor-dot');
const cursorOutline = document.querySelector('.cursor-outline');
if (hasFinePointer && cursorDot && cursorOutline) {
  let mouseX = 0;
  let mouseY = 0;
  let outlineX = 0;
  let outlineY = 0;
  let cursorStarted = false;
  let cursorRafId = null;

  // Move composited transforms instead of layout-affecting left/top properties.
  // Stop requesting frames once the outline catches up; restart on input.
  let lastCursorFrame = null;
  function animateCursor(timestamp) {
    cursorRafId = null;
    if (document.hidden) return;
    const dt = lastCursorFrame === null ? 1000 / 60 : Math.min(50, timestamp - lastCursorFrame);
    lastCursorFrame = timestamp;
    const alpha = 1 - Math.pow(0.85, dt / (1000 / 60));
    outlineX += (mouseX - outlineX) * alpha;
    outlineY += (mouseY - outlineY) * alpha;

    const settled = Math.hypot(mouseX - outlineX, mouseY - outlineY) < 0.1;
    if (settled) {
      outlineX = mouseX;
      outlineY = mouseY;
      lastCursorFrame = null;
    }

    cursorOutline.style.transform = `translate3d(${outlineX}px, ${outlineY}px, 0) translate(-50%, -50%)`;
    cursorDot.style.transform = `translate3d(${mouseX}px, ${mouseY}px, 0) translate(-50%, -50%)`;
    if (!settled) cursorRafId = requestAnimationFrame(animateCursor);
  }

  window.addEventListener('mousemove', (e) => {
    mouseX = e.clientX;
    mouseY = e.clientY;
    if (!cursorStarted) {
      cursorStarted = true;
      outlineX = mouseX;
      outlineY = mouseY;
      document.body.classList.add('cursor-active');
    }
    if (cursorRafId === null && !document.hidden) {
      lastCursorFrame = null;
      cursorRafId = requestAnimationFrame(animateCursor);
    }
  }, { passive: true });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (cursorRafId !== null) cancelAnimationFrame(cursorRafId);
      cursorRafId = null;
      lastCursorFrame = null;
    } else if (cursorStarted && cursorRafId === null) {
      cursorRafId = requestAnimationFrame(animateCursor);
    }
  });
}

// Magnetic Elements Logic
const magneticElements = hasFinePointer && hasGSAP ? document.querySelectorAll('.magnetic') : [];
magneticElements.forEach((el) => {
  const move = frameLatest((e) => {
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left - rect.width / 2;
    const y = e.clientY - rect.top - rect.height / 2;
    
    gsap.to(el, {
      x: x * 0.4,
      y: y * 0.4,
      duration: 0.5,
      ease: "power2.out",
      overwrite: "auto"
    });

    // Add hover state to cursor
    document.body.classList.add('cursor-hover');
  });
  
  el.addEventListener('mousemove', move, { passive: true });
  el.addEventListener('mouseleave', () => {
    move.cancel();
    gsap.to(el, {
      x: 0,
      y: 0,
      duration: 0.5,
      ease: "power2.out",
      overwrite: "auto"
    });
    
    // Remove hover state from cursor
    document.body.classList.remove('cursor-hover');
  });
});

// Interaction for Hovering any link or button
const interactiveElements = hasFinePointer ? document.querySelectorAll('a, button, .magnetic-card') : [];
interactiveElements.forEach(el => {
  el.addEventListener('mouseenter', () => {
    document.body.classList.add('cursor-hover');
  });
  el.addEventListener('mouseleave', () => {
    document.body.classList.remove('cursor-hover');
  });
});

// --- Animations ---
if (hasGSAP) {

// Hero Scroll Split Animation
gsap.to('#title-first', {
  yPercent: -20, opacity: 0, scale: 0.9, ease: 'power2.out',
  scrollTrigger: { trigger: '#hero', start: 'top top', end: 'bottom center', scrub: true }
});

gsap.to('#title-last', {
  yPercent: -20, opacity: 0, scale: 0.9, ease: 'power2.out',
  scrollTrigger: { trigger: '#hero', start: 'top top', end: 'bottom center', scrub: true }
});


// About Text Reveal Animation
const revealTexts = document.querySelectorAll('.reveal-text');
revealTexts.forEach(text => {
  gsap.fromTo(text, 
    { y: 50, opacity: 0 },
    {
      y: 0,
      opacity: 1,
      duration: 1,
      ease: 'power3.out',
      scrollTrigger: {
        trigger: text,
        start: 'top 85%',
        end: 'bottom 60%',
        scrub: false,
        toggleActions: "play none none reverse"
      }
    }
  );
});


// Principles Bento Grid: Multi-Directional Scroll-Driven Assembly
const principlesSection = document.getElementById('principles');
const principleCards = gsap.utils.toArray('.principle-card');
if (principlesSection && principleCards.length > 0 && !prefersReducedMotion) {
  const principlesMedia = gsap.matchMedia();

  const buildPrinciplesAssembly = (offsets, startPos, endPos) => {
    const tl = gsap.timeline({
      scrollTrigger: {
        trigger: '.principles-bento-grid',
        start: startPos,
        end: endPos,
        scrub: 1,
        invalidateOnRefresh: true
      }
    });

    const cardSelectors = [
      { selector: '.principle-latest-tech', offset: offsets.left, at: 0 },
      { selector: '.principle-responsiveness', offset: offsets.top, at: 0.04 },
      { selector: '.principle-beautiful-ux', offset: offsets.right, at: 0.02 },
      { selector: '.principle-performance', offset: offsets.bottomLeft, at: 0.08 },
      { selector: '.principle-beautiful-ui', offset: offsets.bottomRight, at: 0.1 }
    ];

    cardSelectors.forEach(({ selector, offset, at }) => {
      const card = principlesSection.querySelector(selector);
      if (!card) return;
      tl.fromTo(
        card,
        {
          x: offset.x,
          y: offset.y,
          z: offset.z,
          rotation: offset.rotation,
          rotationX: offset.rotationX,
          rotationY: offset.rotationY,
          scale: offset.scale,
          opacity: 0
        },
        {
          x: 0,
          y: 0,
          z: 0,
          rotation: 0,
          rotationX: 0,
          rotationY: 0,
          scale: 1,
          opacity: 1,
          ease: 'power2.out',
          duration: 1
        },
        at
      );
    });

    return () => {
      tl.kill();
      gsap.set(principleCards, { clearProps: 'transform,opacity' });
    };
  };

  principlesMedia.add('(min-width: 1025px)', () =>
    buildPrinciplesAssembly(
      {
        left:        { x: -130, y: 0,   z: -90,  rotation: -4,   rotationX: 0,  rotationY: 8,  scale: 0.92 },
        top:         { x: 0,    y: -95, z: -80,  rotation: 2,    rotationX: 10, rotationY: 0,  scale: 0.93 },
        right:       { x: 130,  y: 0,   z: -90,  rotation: 4,    rotationX: 0,  rotationY: -8, scale: 0.92 },
        bottomLeft:  { x: -105, y: 95,  z: -100, rotation: -3,   rotationX: -8, rotationY: 6,  scale: 0.91 },
        bottomRight: { x: 105,  y: 95,  z: -100, rotation: 3,    rotationX: -8, rotationY: -6, scale: 0.91 }
      },
      'top 88%',
      'center 48%'
    )
  );

  principlesMedia.add('(min-width: 769px) and (max-width: 1024px)', () =>
    buildPrinciplesAssembly(
      {
        left:        { x: -85, y: 0,   z: -50, rotation: -2.5, rotationX: 0, rotationY: 4,  scale: 0.94 },
        top:         { x: 0,   y: -65, z: -50, rotation: 1.5,  rotationX: 6, rotationY: 0,  scale: 0.94 },
        right:       { x: 85,  y: 0,   z: -50, rotation: 2.5,  rotationX: 0, rotationY: -4, scale: 0.94 },
        bottomLeft:  { x: -75, y: 65,  z: -60, rotation: -2,   rotationX: -5, rotationY: 3, scale: 0.94 },
        bottomRight: { x: 75,  y: 65,  z: -60, rotation: 2,    rotationX: -5, rotationY: -3, scale: 0.94 }
      },
      'top 90%',
      'center 52%'
    )
  );

  principlesMedia.add('(max-width: 768px)', () =>
    buildPrinciplesAssembly(
      {
        left:        { x: -46, y: 0,   z: 0, rotation: -1.5, rotationX: 0, rotationY: 0, scale: 0.96 },
        top:         { x: 0,   y: -38, z: 0, rotation: 1,    rotationX: 0, rotationY: 0, scale: 0.96 },
        right:       { x: 46,  y: 0,   z: 0, rotation: 1.5,  rotationX: 0, rotationY: 0, scale: 0.96 },
        bottomLeft:  { x: -40, y: 40,  z: 0, rotation: -1.5, rotationX: 0, rotationY: 0, scale: 0.96 },
        bottomRight: { x: 40,  y: 40,  z: 0, rotation: 1.5,  rotationX: 0, rotationY: 0, scale: 0.96 }
      },
      'top 92%',
      'bottom 78%'
    )
  );

  // Interactive 3D Layer (operates strictly on .principle-card-inner & children
  // so it never conflicts with the ScrollTrigger assembly on .principle-card)
  principleCards.forEach((card, idx) => {
    const inner = card.querySelector('.principle-card-inner');
    const icon = card.querySelector('.principle-icon');
    const heading = card.querySelector('.principle-card-body h3');
    const desc = card.querySelector('.principle-card-body p');
    if (!inner) return;

    // Gentle idle floating on the icon (staggered per card)
    const iconFloat = icon
      ? gsap.to(icon, {
          y: -3.5,
          rotation: idx % 2 === 0 ? 4 : -4,
          duration: 2.6 + idx * 0.25,
          repeat: -1,
          yoyo: true,
          ease: 'sine.inOut'
        })
      : null;

    const applyInteractiveState = (nx, ny, zoomScale = 1.03, magFactor = 10) => {
      // nx, ny normalized in [-0.5, 0.5]
      const clampedX = Math.max(-0.5, Math.min(0.5, nx));
      const clampedY = Math.max(-0.5, Math.min(0.5, ny));

      const rotateY = clampedX * 16;
      const rotateX = -clampedY * 14;
      const moveX = clampedX * magFactor;
      const moveY = clampedY * magFactor;

      const shadowX = -clampedX * 26;
      const shadowY = 14 - clampedY * 18;

      inner.style.setProperty('--p-spot-x', `${((clampedX + 0.5) * 100).toFixed(2)}%`);
      inner.style.setProperty('--p-spot-y', `${((clampedY + 0.5) * 100).toFixed(2)}%`);
      inner.classList.add('is-interacting');

      gsap.to(inner, {
        x: moveX,
        y: moveY,
        rotateX,
        rotateY,
        scale: zoomScale,
        boxShadow: `${shadowX.toFixed(1)}px ${shadowY.toFixed(1)}px 36px rgba(17, 17, 17, 0.14)`,
        duration: 0.35,
        ease: 'power2.out',
        overwrite: 'auto'
      });

      if (icon) {
        if (iconFloat) iconFloat.pause();
        gsap.to(icon, {
          x: clampedX * 12,
          y: clampedY * 10 - 2,
          rotation: clampedX * 22,
          scale: 1.18,
          duration: 0.35,
          ease: 'power2.out',
          overwrite: 'auto'
        });
      }

      if (heading) {
        gsap.to(heading, {
          x: clampedX * 9,
          y: clampedY * 7,
          duration: 0.35,
          ease: 'power2.out',
          overwrite: 'auto'
        });
      }

      if (desc) {
        gsap.to(desc, {
          x: clampedX * 5,
          y: clampedY * 4,
          duration: 0.38,
          ease: 'power2.out',
          overwrite: 'auto'
        });
      }
    };

    const queueInteractiveState = frameLatest(applyInteractiveState);
    const resetInteractiveState = () => {
      queueInteractiveState.cancel();
      inner.classList.remove('is-interacting');

      gsap.to(inner, {
        x: 0,
        y: 0,
        rotateX: 0,
        rotateY: 0,
        scale: 1,
        boxShadow: '0px 0px 0px rgba(17, 17, 17, 0)',
        duration: 0.85,
        ease: 'elastic.out(1, 0.45)',
        overwrite: 'auto'
      });

      if (icon) {
        gsap.to(icon, {
          x: 0,
          y: 0,
          rotation: 0,
          scale: 1,
          duration: 0.75,
          ease: 'elastic.out(1, 0.45)',
          overwrite: 'auto',
          onComplete: () => {
            if (iconFloat) iconFloat.play();
          }
        });
      }

      if (heading) {
        gsap.to(heading, { x: 0, y: 0, duration: 0.7, ease: 'elastic.out(1, 0.5)', overwrite: 'auto' });
      }

      if (desc) {
        gsap.to(desc, { x: 0, y: 0, duration: 0.75, ease: 'elastic.out(1, 0.5)', overwrite: 'auto' });
      }
    };

    // Desktop mouse / pen tilt, magnetic follow, spotlight & parallax
    if (hasFinePointer) {
      const tilt = frameLatest((e) => {
        if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
        const rect = inner.getBoundingClientRect();
        const nx = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
        const ny = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
        applyInteractiveState(nx, ny, 1.03, 12);
      });

      inner.addEventListener('pointermove', tilt, { passive: true });
      inner.addEventListener('pointerleave', () => {
        tilt.cancel();
        resetInteractiveState();
      });
    }

    // Mobile / touch tap, press, and swipe response without blocking vertical scroll
    let touchStartX = 0;
    let touchStartY = 0;
    let activeTouchId = null;

    inner.addEventListener('touchstart', (e) => {
      if (activeTouchId !== null) return;
      const t = e.changedTouches[0];
      if (!t) return;
      activeTouchId = t.identifier;
      touchStartX = t.clientX;
      touchStartY = t.clientY;
      const rect = inner.getBoundingClientRect();
      const nx = (t.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
      const ny = (t.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
      applyInteractiveState(nx * 0.65, ny * 0.65, 0.985, 5);
    }, { passive: true });

    inner.addEventListener('touchmove', (e) => {
      if (activeTouchId === null) return;
      const t = Array.from(e.touches).find(touch => touch.identifier === activeTouchId);
      if (!t) return;
      const dx = t.clientX - touchStartX;
      const dy = t.clientY - touchStartY;
      // Only tilt horizontally for swipe gestures; let vertical scroll happen naturally
      if (Math.abs(dx) > Math.abs(dy) * 0.7) {
        const swipeX = Math.max(-0.5, Math.min(0.5, dx / 140));
        const swipeY = Math.max(-0.25, Math.min(0.25, dy / 220));
        queueInteractiveState(swipeX, swipeY, 1.015, 16);
      }
    }, { passive: true });

    const endTouch = (e) => {
      if (!Array.from(e.changedTouches).some(t => t.identifier === activeTouchId)) return;
      const remaining = e.targetTouches[0];
      if (remaining) {
        activeTouchId = remaining.identifier;
        touchStartX = remaining.clientX;
        touchStartY = remaining.clientY;
        return;
      }
      activeTouchId = null;
      resetInteractiveState();
    };
    inner.addEventListener('touchend', endTouch, { passive: true });
    inner.addEventListener('touchcancel', endTouch, { passive: true });
  });
}


// Tech Stack Organic Orbs: Reveal, Float, and 3D Tilt Matrix
const techOrbs = document.querySelectorAll('.tech-glass-orb');
if (techOrbs.length > 0) {
  const techMedia = gsap.matchMedia();

  techMedia.add('(min-width: 769px)', () => {
    // 1. Initial Reveal
    const revealTween = gsap.from(techOrbs, {
      scale: 0,
      rotationZ: "random(-30, 30)",
      duration: 1.5,
      stagger: 0.05,
      ease: "elastic.out(1, 0.5)",
      scrollTrigger: {
        trigger: '.tech-organic-container',
        start: 'top 70%',
      }
    });

    // Create Pinning Timeline for Z-axis Fly-Through
    const techSectionTl = gsap.timeline({
      scrollTrigger: {
        trigger: '.tech-section',
        start: 'top top',
        end: '+=2500', // Scroll distance to fly through
        scrub: 1,
        pin: true,
        invalidateOnRefresh: true,
      }
    });

    const cleanupHandlers = [];

    // 2. Interactive Matrix (3D Tilt + Floating + Fly Through)
    techOrbs.forEach(orb => {
      // Setup Z-depth
      const speed = parseFloat(orb.getAttribute('data-speed')) || 1;
      const zStart = parseFloat(orb.getAttribute('data-z')) || 0;
      gsap.set(orb, { z: zStart });

      // Start endless float
      const floatAnim = prefersReducedMotion ? null : gsap.to(orb, {
        y: "random(-20, 20)",
        x: "random(-20, 20)",
        rotationY: "random(-10, 10)",
        rotationX: "random(-10, 10)",
        duration: "random(3, 5)",
        repeat: -1,
        yoyo: true,
        ease: "sine.inOut"
      });

      // Camera Fly-Through Animation
      techSectionTl.to(orb, {
        z: zStart + (4000 * speed),
        opacity: 0, // Fades out as they approach and pass the camera
        ease: "power2.in",
        immediateRender: false // extremely important to stop breaking the reveal!
      }, 0);

      // 3D Tilt interaction
      if (hasFinePointer) {
        const onMove = frameLatest((e) => {
          if (floatAnim) floatAnim.pause();
          document.body.classList.add('cursor-hover');

          const rect = orb.getBoundingClientRect();
          const x = e.clientX - rect.left;
          const y = e.clientY - rect.top;

          const centerX = rect.width / 2;
          const centerY = rect.height / 2;

          const distX = x - centerX;
          const distY = y - centerY;

          const rotateX = (distY / centerY) * -25;
          const rotateY = (distX / centerX) * 25;

          gsap.to(orb, {
            x: distX * 0.3,
            y: distY * 0.3,
            rotateX: rotateX,
            rotateY: rotateY,
            duration: 0.6,
            ease: "power3.out",
            overwrite: "auto"
          });
        });

        const onLeave = () => {
          onMove.cancel();
          document.body.classList.remove('cursor-hover');

          gsap.to(orb, {
            x: 0,
            y: 0,
            rotateX: 0,
            rotateY: 0,
            duration: 1,
            ease: "elastic.out(1, 0.3)",
            overwrite: "auto",
            onComplete: () => {
              if (floatAnim) floatAnim.play();
            }
          });
        };

        orb.addEventListener('mousemove', onMove);
        orb.addEventListener('mouseleave', onLeave);
        cleanupHandlers.push(() => {
          onMove.cancel();
          orb.removeEventListener('mousemove', onMove);
          orb.removeEventListener('mouseleave', onLeave);
          if (floatAnim) floatAnim.kill();
        });
      } else if (floatAnim) {
        cleanupHandlers.push(() => floatAnim.kill());
      }
    });

    return () => {
      revealTween.kill();
      techSectionTl.kill();
      cleanupHandlers.forEach(fn => fn());
      gsap.set(techOrbs, { clearProps: 'transform,opacity' });
    };
  });

  techMedia.add('(max-width: 768px)', () => {
    gsap.set(techOrbs, { clearProps: 'transform,opacity' });
  });
}

// Lenis Horizontal Scroll Logic for Projects
const projectsWrapper = document.querySelector('.projects-pin-wrapper');
const projectsTrack = document.querySelector('.project-list');

if (projectsWrapper && projectsTrack) {
  function getScrollAmount() {
    const trackWidth = projectsTrack.scrollWidth;
    const distance = Math.max(0, trackWidth - window.innerWidth + 100);
    return -distance;
  }

  const horizontalTween = gsap.to(projectsTrack, {
    x: getScrollAmount,
    ease: "none"
  });

  ScrollTrigger.create({
    trigger: projectsWrapper,
    start: "top top",
    end: () => `+=${Math.max(0, projectsTrack.scrollWidth - window.innerWidth + 100)}`,
    pin: true,
    animation: horizontalTween,
    scrub: 1,
    invalidateOnRefresh: true
  });
}

// Form Reveal
gsap.fromTo('.glass-form',
  { y: 50, opacity: 0 },
  {
    y: 0,
    opacity: 1,
    duration: 1,
    ease: 'power3.out',
    scrollTrigger: {
      trigger: '.contact-section',
      start: 'top 75%',
    }
  }
);

if (document.querySelector('.social-tray') && document.querySelectorAll('.social-icon').length) {
  gsap.from('.social-icon', {
    y: 30,
    opacity: 0,
    duration: 0.8,
    stagger: 0.1,
    ease: 'back.out(1.7)',
    scrollTrigger: {
      trigger: '.social-tray',
      start: 'top 90%'
    }
  });
}

// Copy Email Interaction (copies real email from mailto without breaking mailto behavior)
const footerCopyEmail = document.getElementById('footer-copy-email');
if (footerCopyEmail) {
  footerCopyEmail.addEventListener('click', () => {
    const href = footerCopyEmail.getAttribute('href') || '';
    const emailToCopy = href.replace(/^mailto:/i, '').split('?')[0].trim();
    if (!emailToCopy) return;

    const showCopiedFeedback = () => {
      const originalText = footerCopyEmail.getAttribute('data-tooltip') || 'Copy Email';
      footerCopyEmail.setAttribute('data-tooltip', 'Copied!');

      if (hasGSAP) {
        gsap.to(footerCopyEmail, {
          boxShadow: "0 0 30px rgba(255,0,85, 0.8)",
          borderColor: "rgba(255,0,85, 1)",
          duration: 0.2,
          yoyo: true,
          repeat: 1
        });
      }

      setTimeout(() => {
        footerCopyEmail.setAttribute('data-tooltip', originalText);
      }, 2000);
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(emailToCopy).then(showCopiedFeedback).catch(() => {});
    }
  });
}

// --- Freelance Experience Module Animations ---

// 1. Entry Gate
gsap.to('.freelance-entry-text', {
  opacity: 1,
  scale: 1.2,
  z: 100,
  ease: "power2.out",
  scrollTrigger: {
    trigger: '.freelance-entry',
    start: 'top 80%',
    end: 'bottom 20%',
    scrub: 1,
  }
});

// 2. Identity Reveal
const identityLines = document.querySelectorAll('.identity-line');
identityLines.forEach((line) => {
  gsap.to(line, {
    opacity: 1,
    y: 0,
    ease: "power2.out",
    scrollTrigger: {
      trigger: line,
      start: 'top 85%',
      end: 'top 50%',
      scrub: 1
    }
  });
});

// 3 & 4. Capabilities Stacked Cards Sequence

// Split Capabilities Title Text
const capsTitle = document.getElementById('capabilities-title');
if (capsTitle) {
  const text = capsTitle.innerText;
  capsTitle.innerHTML = text.split('').map(char => `<span class="char">${char === ' ' ? '&nbsp;' : char}</span>`).join('');
  
  // Animate specific letters in Title on enter
  gsap.from('#capabilities-title .char', {
    y: 100,
    rotationX: -90,
    opacity: 0,
    stagger: 0.05,
    duration: 1,
    ease: "back.out(1.5)",
    scrollTrigger: {
      trigger: '.capabilities-header',
      start: 'top 80%',
      toggleActions: "play none none reverse"
    }
  });
}

// Setup Cards Stack Setup
const stackCards = gsap.utils.toArray('.stack-card');
if(stackCards.length > 0) {
  const stackMedia = gsap.matchMedia();

  stackMedia.add('(min-width: 769px) and (min-height: 681px)', () => {
    gsap.set(stackCards, {
      y: 0,
      scale: (i) => 1 - (i * 0.04),
      zIndex: (i) => stackCards.length - i,
      opacity: (i) => i === 0 ? 1 : 0,
      filter: 'blur(0px)',
      transformOrigin: 'top center'
    });

    const capabilitiesPinTl = gsap.timeline({
      scrollTrigger: {
        trigger: '#capabilities-pin',
        start: 'center center',
        end: () => `+=${Math.max(window.innerHeight * 3.2, 2400)}`,
        pin: true,
        scrub: 1.2,
        anticipatePin: 1,
        invalidateOnRefresh: true
      }
    });

    stackCards.forEach((card, i) => {
      const slotStart = i * 1.35;

      if (i !== stackCards.length - 1) {
        capabilitiesPinTl.to(card, {
          scale: 0.88,
          y: -24,
          opacity: 0,
          filter: 'blur(8px)',
          ease: 'power1.inOut',
          duration: 1.1
        }, slotStart);
      }

      if (stackCards[i + 1]) {
        capabilitiesPinTl.fromTo(stackCards[i + 1],
          { y: 48, scale: 0.92, opacity: 0, filter: 'blur(6px)' },
          { y: 0, scale: 1, opacity: 1, filter: 'blur(0px)', duration: 1.1, ease: 'power2.out' },
          slotStart + 0.25
        );
      }
    });

    return () => {
      capabilitiesPinTl.kill();
      gsap.set(stackCards, { clearProps: 'transform,opacity,filter,zIndex' });
    };
  });

  stackMedia.add('(max-width: 768px), (max-height: 680px)', () => {
    gsap.set(stackCards, {
      clearProps: 'transform,opacity,filter,zIndex'
    });
  });

  // Micro Interaction: Hover and Click functionality on inner cards
  stackCards.forEach(card => {
    const inner = card.querySelector('.card-inner');
    if (!inner) return;
    
    // Cursor change for premium feel
    inner.addEventListener('mouseenter', () => document.body.classList.add('cursor-hover'));
    inner.addEventListener('mouseleave', () => document.body.classList.remove('cursor-hover'));

    // Optional click expansion logic
    inner.addEventListener('click', () => {
      // Toggle a localized glow bump instead of massive fullscreen to prevent breaking the pinned rect
      if(!card.classList.contains('clicked')) {
        gsap.to(inner, { scale: 0.98, duration: 0.2, yoyo: true, repeat: 1 });
        card.classList.add('clicked');
      } else {
        card.classList.remove('clicked');
      }
    });
  });
}

// 5. Asymmetric Pinned Process Journey
const processSection = document.getElementById('process-pin');
if (processSection) {
  const processSteps = document.querySelectorAll('.process-step');
  const numberTrack = document.querySelector('.anchor-number-track');

  // FIX: Activate the first step immediately so the section is never fully blank on enter
  if (processSteps.length > 0) {
    processSteps[0].classList.add('active');
  }

  const getStepHeight = () => (numberTrack && numberTrack.children[0])
    ? numberTrack.children[0].offsetHeight
    : 250;

  const activateStep = (index) => {
    processSteps.forEach(s => s.classList.remove('active'));
    processSteps[index].classList.add('active');
    gsap.to(numberTrack, {
      y: -(index * getStepHeight()),
      duration: 0.5,
      ease: 'power3.out'
    });
  };

  // FIX: Use start: 'top 70%' / end: 'bottom 40%' so steps activate as they
  // enter the mid-viewport — previously 'top 60%' / 'bottom 60%' caused steps
  // to miss the trigger window on shorter viewport heights.
  processSteps.forEach((step, index) => {
    ScrollTrigger.create({
      trigger: step,
      start: 'top 70%',
      end: 'bottom 40%',
      onEnter: () => activateStep(index),
      onEnterBack: () => activateStep(index),
    });
  });
}

// 7. Final Call-to-Action
gsap.from('.insane-heading', {
  scale: 0.8,
  opacity: 0,
  filter: "blur(10px)",
  ease: "power3.out",
  scrollTrigger: {
    trigger: '.freelance-cta',
    start: 'top 80%',
    end: 'top 40%',
    scrub: 1
  }
});

// Extra magnetic logic for the huge CTA button
const bigCta = document.querySelector('.cta-big-btn');
if(bigCta) {
  const move = frameLatest((e) => {
    const rect = bigCta.getBoundingClientRect();
    const x = e.clientX - rect.left - rect.width / 2;
    const y = e.clientY - rect.top - rect.height / 2;
    
    gsap.to(bigCta, {
      x: x * 0.2,
      y: y * 0.2,
      duration: 0.5,
      ease: "power2.out",
      overwrite: "auto"
    });

    document.body.classList.add('cursor-hover');
  });
  
  bigCta.addEventListener('mousemove', move, { passive: true });
  bigCta.addEventListener('mouseleave', () => {
    move.cancel();
    gsap.to(bigCta, {
      x: 0,
      y: 0,
      duration: 0.5,
      ease: "power2.out",
      overwrite: "auto"
    });

    document.body.classList.remove('cursor-hover');
  });
}

// --- Additional: Enhanced Journey (Experience) & "Let's Talk" animations ---

// Add pulsing to timeline dots and directional content slide based on index
const enhancedTimelineItems = document.querySelectorAll('.timeline-item');
enhancedTimelineItems.forEach((item, idx) => {
  const dot = item.querySelector('.timeline-dot');
  const content = item.querySelector('.timeline-content');
  const dir = idx % 2 === 0 ? -1 : 1; // alternate left/right

  // Dot scale + pulse on enter
  ScrollTrigger.create({
    trigger: item,
    start: 'top 85%',
    end: 'bottom 40%',
    onEnter: () => {
      if (dot) dot.classList.add('pulse');
      gsap.to(dot, { scale: 1.15, duration: 0.45, ease: 'power2.out' });
    },
    onLeaveBack: () => {
      if (dot) dot.classList.remove('pulse');
      gsap.to(dot, { scale: 1, duration: 0.35, ease: 'power2.out' });
    }
  });

  // Content directional slide/fade
  gsap.fromTo(content || item,
    { x: 80 * dir, opacity: 0, filter: 'blur(6px)' },
    {
      x: 0,
      opacity: 1,
      filter: 'blur(0px)',
      duration: 0.9,
      ease: 'power3.out',
      scrollTrigger: {
        trigger: item,
        start: 'top 88%',
        toggleActions: 'play none none reverse'
      }
    }
  );
});

// Contact form: staggered inputs + submit button micro-bounce when in view
const contactInputs = document.querySelectorAll('.glass-form .input-group');
if (contactInputs.length) {
  gsap.from(contactInputs, {
    y: 20,
    opacity: 0,
    duration: 0.8,
    stagger: 0.12,
    ease: 'power3.out',
    scrollTrigger: {
      trigger: '.contact-section',
      start: 'top 78%'
    }
  });

  const submitBtn = document.querySelector('.btn-submit');
  if (submitBtn) {
    gsap.from(submitBtn, {
      y: 14,
      opacity: 0,
      duration: 0.9,
      ease: 'bounce.out',
      delay: 0.15,
      scrollTrigger: {
        trigger: '.contact-section',
        start: 'top 78%'
      }
    });
  }
}

} // end if (hasGSAP)

// "Start a Project" CTA click handler (works even if GSAP fails)
const bigCtaBtn = document.querySelector('.cta-big-btn');
if (bigCtaBtn) {
  bigCtaBtn.addEventListener('click', () => {
    scrollToTarget('#contact');
  });
}

// ════════════════════════════════════════════════════════════════════════════
// LIVE TIME & DATE
// ════════════════════════════════════════════════════════════════════════════
function updateTimeAndDate() {
  const timeEl = document.getElementById('live-time');
  const dateEl = document.getElementById('live-date');
  if (!timeEl || !dateEl) return;
  
  const now = new Date();
  
  // Format Time
  let hours = now.getHours();
  const minutes = now.getMinutes().toString().padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12; 
  timeEl.textContent = `${hours}:${minutes} ${ampm}`;
  
  // Format Date
  const options = { month: 'short', day: 'numeric', year: 'numeric' };
  dateEl.textContent = now.toLocaleDateString('en-US', options);
}
updateTimeAndDate();
setInterval(updateTimeAndDate, 1000);

// ════════════════════════════════════════════════════════════════════════════
// INTERACTIVE "HELLO!" -> "HELLOOOOOOOO!" GREETING ANIMATION
// ════════════════════════════════════════════════════════════════════════════
(function initHelloGreeting() {
  const greeting = document.getElementById('hello-greeting');
  if (!greeting) return;

  const wave = greeting.querySelector('.hello-wave');
  const word = greeting.querySelector('.hello-word');
  const extraOs = greeting.querySelectorAll('.hello-extra-o');
  const bang = greeting.querySelector('.hello-bang');
  if (!extraOs.length || !hasGSAP) return;

  // Measure the exact natural width of a single "o" so expansion is shift-free
  const sampleO = greeting.querySelector('.hello-o-core');
  const getOWidth = () => {
    if (!sampleO) return 10;
    const w = sampleO.getBoundingClientRect().width;
    return w > 0 ? w : 10;
  };

  let isExpanded = false;
  let tapResetTimer = null;

  const expandHello = () => {
    if (isExpanded) return;
    isExpanded = true;
    const targetW = getOWidth();

    if (prefersReducedMotion) {
      gsap.set(extraOs, { width: targetW, opacity: 1, scale: 1 });
      return;
    }

    if (wave) {
      gsap.fromTo(
        wave,
        { rotation: 0 },
        { rotation: 18, duration: 0.16, yoyo: true, repeat: 3, ease: 'sine.inOut', overwrite: 'auto' }
      );
    }

    if (word) {
      gsap.to(word, { letterSpacing: '0.02em', duration: 0.35, ease: 'power2.out', overwrite: 'auto' });
    }

    gsap.to(extraOs, {
      width: targetW,
      opacity: 1,
      scale: 1,
      duration: 0.42,
      stagger: 0.045,
      ease: 'elastic.out(1, 0.52)',
      overwrite: 'auto'
    });

    if (bang) {
      gsap.to(bang, {
        y: -2,
        rotation: 8,
        duration: 0.25,
        delay: 0.22,
        yoyo: true,
        repeat: 1,
        ease: 'power2.out',
        overwrite: 'auto'
      });
    }
  };

  const collapseHello = () => {
    if (!isExpanded) return;
    isExpanded = false;
    clearTimeout(tapResetTimer);

    if (prefersReducedMotion) {
      gsap.set(extraOs, { width: 0, opacity: 0, scale: 0.4 });
      return;
    }

    if (word) {
      gsap.to(word, { letterSpacing: '0em', duration: 0.28, ease: 'power2.out', overwrite: 'auto' });
    }

    gsap.to(extraOs, {
      width: 0,
      opacity: 0,
      scale: 0.4,
      duration: 0.26,
      stagger: { each: 0.025, from: 'end' },
      ease: 'power2.inOut',
      overwrite: 'auto'
    });
  };

  if (hasFinePointer) {
    greeting.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse' || e.pointerType === 'pen') expandHello();
    });
    greeting.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse' || e.pointerType === 'pen') collapseHello();
    });
  }

  // Mobile / keyboard tap interaction
  let lastActivationPointer = '';
  greeting.addEventListener('pointerdown', (e) => {
    lastActivationPointer = e.pointerType;
  });
  greeting.addEventListener('click', (e) => {
    // Clicks from keyboard/screen reader have detail 0; touch can coexist
    // with a fine primary pointer on hybrid devices.
    const mouseHoverClick = e.detail !== 0 && hasFinePointer &&
      (e.pointerType || lastActivationPointer) !== 'touch';
    lastActivationPointer = '';
    if (mouseHoverClick) return;
    clearTimeout(tapResetTimer);
    if (isExpanded) collapseHello();
    else {
      expandHello();
      tapResetTimer = setTimeout(collapseHello, 1600);
    }
  });
})();

// Subtle scale + touch press feedback for top-right hero social icons
(function initHeroSocialIcons() {
  if (!hasGSAP || prefersReducedMotion) return;
  document.querySelectorAll('.hero-social-link').forEach((link) => {
    link.addEventListener('mouseenter', () => {
      gsap.to(link, { scale: 1.18, duration: 0.28, ease: 'back.out(2)', overwrite: 'auto' });
    });
    link.addEventListener('mouseleave', () => {
      gsap.to(link, { scale: 1, duration: 0.35, ease: 'elastic.out(1, 0.5)', overwrite: 'auto' });
    });
    link.addEventListener('touchstart', () => {
      gsap.to(link, { scale: 1.14, duration: 0.16, ease: 'power2.out', overwrite: 'auto' });
    }, { passive: true });
    link.addEventListener('touchend', () => {
      gsap.to(link, { scale: 1, duration: 0.3, ease: 'elastic.out(1, 0.5)', overwrite: 'auto' });
    }, { passive: true });
  });
})();

// ════════════════════════════════════════════════════════════════════════════
// INTERACTIVE LETTER-BY-LETTER HERO NAME ANIMATION
// ════════════════════════════════════════════════════════════════════════════
(function initInteractiveHeroName() {
  const heroTitle = document.querySelector('.hero-title');
  const lines = [
    document.getElementById('title-first'),
    document.getElementById('title-last')
  ].filter(Boolean);

  if (!heroTitle || lines.length === 0) return;

  // Curated independent accent colors harmonized with the portfolio palette
  const letterColors = [
    '#0071e3', '#5e5ce6', '#ff3b30', '#00a896', '#ff9500',
    '#af52de', '#0a84ff', '#e83e8c', '#20c997',
    '#6610f2', '#fd7e14', '#17a2b8', '#e63946', '#4361ee',
    '#2ec4b6', '#ff595e'
  ];

  const baseColor = '#111111';
  const surnameEl = document.getElementById('title-last');
  const firstEl = document.getElementById('title-first');
  let letters = [];

  const splitGraphemes = (text, lang) => {
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
      try {
        const seg = new Intl.Segmenter(lang || 'en', { granularity: 'grapheme' });
        return Array.from(seg.segment(text), (s) => s.segment);
      } catch (_) {}
    }
    // Group combining marks, joiners and Devanagari conjuncts without Segmenter.
    const clusters = [];
    let joinNext = false;
    for (const cp of text) {
      const mark = /[\u0300-\u036f\u0900-\u0903\u093a-\u094f\u0951-\u0957\u0962-\u0963\ufe00-\ufe0f]/.test(cp);
      if (clusters.length && (mark || joinNext || cp === '\u200d' || cp === '\u200c')) {
        clusters[clusters.length - 1] += cp;
      } else clusters.push(cp);
      joinNext = cp === '\u094d' || cp === '\u200d';
    }
    return clusters;
  };

  const buildLineSpans = (line, text, lang, startIdx) => {
    const frag = document.createDocumentFragment();
    const created = [];
    const chars = splitGraphemes(text, lang);
    chars.forEach((ch, i) => {
      const idx = startIdx + i;
      const span = document.createElement('span');
      span.className = 'hero-letter';
      span.setAttribute('aria-hidden', 'true');
      span.dataset.letterIndex = String(idx);
      span.dataset.accent = letterColors[idx % letterColors.length];
      span.textContent = ch;
      span.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
          applyLetterWave(idx);
        }
      });
      frag.appendChild(span);
      created.push(span);
    });
    line.textContent = '';
    line.appendChild(frag);
    return created;
  };

  let firstLetters = [];
  if (firstEl) {
    firstLetters = buildLineSpans(firstEl, firstEl.textContent.trim(), 'en', 0);
    // Anchor the speaker icon directly to the last letter ("u") of "Priyanshu"
    const speakerBtn = document.getElementById('sound-toggle');
    const lastFirstLetter = firstLetters[firstLetters.length - 1];
    if (speakerBtn && lastFirstLetter) {
      lastFirstLetter.classList.add('hero-letter-anchor');
      // Hide just the decorative glyph, never the interactive speaker child.
      const glyph = document.createElement('span');
      glyph.setAttribute('aria-hidden', 'true');
      glyph.textContent = lastFirstLetter.textContent;
      lastFirstLetter.textContent = '';
      lastFirstLetter.removeAttribute('aria-hidden');
      lastFirstLetter.append(glyph, speakerBtn);
    }
  }
  let surnameLetters = [];
  if (surnameEl) {
    surnameEl.dataset.lang = 'en';
    surnameLetters = buildLineSpans(surnameEl, surnameEl.textContent.trim(), 'en', firstLetters.length);
  }
  letters = firstLetters.concat(surnameLetters);

  if (letters.length === 0) return;

  let activeIndex = -1;

  function applyLetterWave(targetIndex) {
    if (targetIndex === activeIndex) return;
    activeIndex = targetIndex;

    letters.forEach((letter, idx) => {
      const dist = Math.abs(idx - targetIndex);
      const accent = letter.dataset.accent;
      let color = baseColor;
      let y = 0;
      let scale = 1;
      let duration = 0.45;
      let ease = 'power2.out';

      if (dist === 0) {
        color = accent;
        y = prefersReducedMotion ? 0 : -8;
        scale = prefersReducedMotion ? 1 : 1.045;
        duration = 0.28;
        ease = 'power3.out';
      } else if (dist === 1) {
        color = accent;
        y = prefersReducedMotion ? 0 : -4;
        scale = prefersReducedMotion ? 1 : 1.02;
        duration = 0.34;
        ease = 'power2.out';
      } else if (dist === 2) {
        y = prefersReducedMotion ? 0 : -1.5;
        scale = prefersReducedMotion ? 1 : 1.006;
        duration = 0.38;
      }

      if (hasGSAP) {
        gsap.to(letter, {
          color,
          y,
          scale,
          duration,
          ease,
          overwrite: 'auto'
        });
      } else {
        letter.style.color = color;
        letter.style.transform = `translateY(${y}px) scale(${scale})`;
      }
    });
  }

  function resetAllLetters() {
    if (activeIndex === -1) return;
    activeIndex = -1;

    letters.forEach((letter) => {
      if (hasGSAP) {
        gsap.to(letter, {
          color: baseColor,
          y: 0,
          scale: 1,
          duration: 0.5,
          ease: 'power3.out',
          overwrite: 'auto'
        });
      } else {
        letter.style.color = baseColor;
        letter.style.transform = '';
      }
    });
  }

  function getLetterIndexAtPoint(clientX, clientY) {
    const hit = document.elementFromPoint(clientX, clientY);
    const el = hit && !hit.closest('button') ? hit.closest('.hero-letter') : null;
    if (el) {
      return parseInt(el.dataset.letterIndex, 10);
    }
    return -1;
  }

  // Multilingual surname switcher: Mahobia -> महोबिया -> 마호비아 -> マホビア -> Mahobia
  if (surnameEl && hasGSAP && !prefersReducedMotion) {
    const surnameSequence = [
      { text: 'Mahobia', lang: 'en' },
      { text: 'महोबिया', lang: 'hi' },
      { text: '마호비아', lang: 'ko' },
      { text: 'マホビア', lang: 'ja' }
    ];
    let seqIndex = 0;
    let isSwitching = false;

    let pendingCall = null;

    const scheduleNext = () => {
      if (pendingCall) pendingCall.kill();
      pendingCall = gsap.delayedCall(1.5, cycleSurname);
    };

    const cycleSurname = () => {
      if (document.hidden || isSwitching) {
        scheduleNext();
        return;
      }
      isSwitching = true;

      const nextIndex = (seqIndex + 1) % surnameSequence.length;
      const nextItem = surnameSequence[nextIndex];
      const currentSpans = surnameLetters;

      gsap.to(currentSpans, {
        opacity: 0,
        filter: 'blur(6px)',
        duration: 0.8,
        ease: 'sine.inOut',
        overwrite: 'auto',
        onComplete: () => {
          seqIndex = nextIndex;
          activeIndex = -1;
          surnameEl.dataset.lang = nextItem.lang;
          surnameEl.setAttribute('lang', nextItem.lang);
          surnameLetters = buildLineSpans(surnameEl, nextItem.text, nextItem.lang, firstLetters.length);
          letters = firstLetters.concat(surnameLetters);

          gsap.fromTo(
            surnameLetters,
            { opacity: 0, filter: 'blur(6px)' },
            {
              opacity: 1,
              filter: 'blur(0px)',
              duration: 0.8,
              ease: 'sine.inOut',
              onComplete: () => {
                isSwitching = false;
                scheduleNext();
              }
            }
          );
        }
      });
    };

    scheduleNext();
  }

  const heroMove = frameLatest((e) => {
    if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
      const idx = getLetterIndexAtPoint(e.clientX, e.clientY);
      if (idx >= 0) applyLetterWave(idx);
    }
  });

  heroTitle.addEventListener('pointermove', heroMove, { passive: true });
  heroTitle.addEventListener('pointerleave', () => {
    heroMove.cancel();
    resetAllLetters();
  });

  // Touch support: drag or tap across letters
  heroTitle.addEventListener('touchstart', (e) => {
    const touch = e.touches[0];
    if (!touch) return;
    const idx = getLetterIndexAtPoint(touch.clientX, touch.clientY);
    if (idx >= 0) applyLetterWave(idx);
  }, { passive: true });

  const heroTouchMove = frameLatest((e) => {
    const touch = e.touches[0];
    if (!touch) return;
    const idx = getLetterIndexAtPoint(touch.clientX, touch.clientY);
    if (idx >= 0) {
      applyLetterWave(idx);
    } else {
      resetAllLetters();
    }
  });
  heroTitle.addEventListener('touchmove', heroTouchMove, { passive: true });

  heroTitle.addEventListener('touchend', (e) => {
    if (e.targetTouches.length) return;
    heroTouchMove.cancel();
    setTimeout(resetAllLetters, 260);
  }, { passive: true });

  heroTitle.addEventListener('touchcancel', () => {
    heroTouchMove.cancel();
    resetAllLetters();
  }, { passive: true });
})();

// ════════════════════════════════════════════════════════════════════════════
// NAME PRONUNCIATION (WEB SPEECH SYNTHESIS API)
// ════════════════════════════════════════════════════════════════════════════
const soundToggle = document.getElementById('sound-toggle');

if (soundToggle) {
  const synth = ('speechSynthesis' in window) ? window.speechSynthesis : null;
  let isSpeaking = false;
  let safetyTimer = null;
  let cachedVoices = [];

  const setSpeakingUI = (speaking) => {
    isSpeaking = speaking;
    soundToggle.classList.toggle('playing', speaking);
    soundToggle.setAttribute('aria-pressed', String(speaking));
    soundToggle.setAttribute(
      'aria-label',
      speaking ? 'Pronouncing Priyanshu Mahobia' : 'Pronounce Priyanshu Mahobia'
    );
  };

  const stopSpeakingReset = () => {
    clearTimeout(safetyTimer);
    safetyTimer = null;
    setSpeakingUI(false);
  };

  const loadVoices = () => {
    if (!synth) return [];
    cachedVoices = synth.getVoices() || [];
    return cachedVoices;
  };

  const pickPreferredVoice = () => {
    const voices = cachedVoices.length ? cachedVoices : loadVoices();
    if (!voices.length) return null;

    // 1. Prefer natural Indian English voices
    const indianEnglish = voices.filter((v) =>
      /^en[-_]in$/i.test(v.lang) ||
      /\b(india|indian|neerja|prabhat|rishi|veena|ravi|heera)\b/i.test(v.name)
    );
    if (indianEnglish.length) {
      const naturalIn = indianEnglish.find((v) => /natural|neural|google|microsoft|rishi|veena|neerja/i.test(v.name));
      return naturalIn || indianEnglish[0];
    }

    // 2. Fallback to any English voice
    const anyEnglish = voices.find((v) => /^en([-_]|$)/i.test(v.lang));
    if (anyEnglish) return anyEnglish;

    // 3. Fallback to first available voice
    return voices[0];
  };

  if (!synth) {
    soundToggle.disabled = true;
    soundToggle.setAttribute('title', 'Speech synthesis not supported in this browser');
  } else {
    loadVoices();
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', loadVoices);
    } else {
      synth.onvoiceschanged = loadVoices;
    }

    const speakName = () => {
      // Prevent overlapping or repeated playback
      if (isSpeaking || synth.speaking || synth.pending) return;

      const utterance = new SpeechSynthesisUtterance('Priyanshu Mahobia');
      utterance.lang = 'en-IN';
      utterance.rate = 0.92;
      utterance.pitch = 1.0;
      utterance.volume = 1.0;

      const preferredVoice = pickPreferredVoice();
      if (preferredVoice) {
        try {
          utterance.voice = preferredVoice;
        } catch (_) {}
        if (preferredVoice.lang) utterance.lang = preferredVoice.lang;
      }

      utterance.onstart = () => setSpeakingUI(true);
      utterance.onend = stopSpeakingReset;
      utterance.onerror = (err) => {
        console.warn('Speech synthesis error:', err);
        stopSpeakingReset();
      };

      setSpeakingUI(true);
      // Safety reset in case a browser does not emit onend
      safetyTimer = setTimeout(() => {
        try { synth.cancel(); } catch (_) {}
        stopSpeakingReset();
      }, 6000);

      try {
        synth.speak(utterance);
      } catch (err) {
        console.warn('Speech synthesis failed to start:', err);
        stopSpeakingReset();
      }
    };

    soundToggle.addEventListener('click', speakName);

    window.addEventListener('pagehide', () => {
      try { synth.cancel(); } catch (_) {}
      stopSpeakingReset();
    });
  }
}

// ════════════════════════════════════════════════════════════════════════════
// CLOSING TWO-ROW SEAMLESS REVERSING MARQUEE (GSAP)
// ════════════════════════════════════════════════════════════════════════════
(function initClosingMarquee() {
  const row1 = document.getElementById('marquee-row-1');
  const row2 = document.getElementById('marquee-row-2');
  if (!row1 || !row2 || !hasGSAP || prefersReducedMotion) return;

  const wrapHalf = gsap.utils.wrap(-50, 0);
  const baseSpeed = 1.76; // percent of total track per second (-5% slower)
  const state = { velocity: 1 }; // +1 = row1 right->left, row2 left->right

  let pos1 = 0;
  let pos2 = -50;
  let targetDir = 1;
  let reverseCall = null;

  const setRow1 = gsap.quickSetter(row1, 'xPercent');
  const setRow2 = gsap.quickSetter(row2, 'xPercent');
  setRow1(pos1);
  setRow2(pos2);

  // Keep the same continuous marquee phase, but avoid style writes offscreen.
  let marqueeVisible = true;
  if (typeof IntersectionObserver !== 'undefined') {
    const marqueeObserver = new IntersectionObserver(([entry]) => {
      marqueeVisible = entry.isIntersecting;
      if (marqueeVisible) {
        setRow1(pos1);
        setRow2(pos2);
      }
    }, { rootMargin: '200px 0px' });
    marqueeObserver.observe(row1.closest('.closing-marquee') || row1);
  }

  const scheduleReverse = () => {
    if (reverseCall) reverseCall.kill();
    reverseCall = gsap.delayedCall(10.0, () => {
      targetDir *= -1;
      gsap.to(state, {
        velocity: targetDir,
        duration: 1.4,
        ease: 'sine.inOut',
        onComplete: scheduleReverse
      });
    });
  };

  gsap.ticker.add((_, deltaTime) => {
    if (document.hidden) return;
    const dt = Math.min(deltaTime / 1000, 0.05);
    const step = baseSpeed * state.velocity * dt;

    pos1 = wrapHalf(pos1 - step);
    pos2 = wrapHalf(pos2 + step);

    if (marqueeVisible) {
      setRow1(pos1);
      setRow2(pos2);
    }
  });

  scheduleReverse();
})();
