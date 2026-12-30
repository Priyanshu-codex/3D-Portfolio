const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const hasFinePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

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

  // Smoothly move outline using requestAnimationFrame
  function animateCursor() {
    const distX = mouseX - outlineX;
    const distY = mouseY - outlineY;

    outlineX = outlineX + distX * 0.15;
    outlineY = outlineY + distY * 0.15;

    cursorOutline.style.left = `${outlineX}px`;
    cursorOutline.style.top = `${outlineY}px`;

    cursorRafId = requestAnimationFrame(animateCursor);
  }

  window.addEventListener('mousemove', (e) => {
    mouseX = e.clientX;
    mouseY = e.clientY;

    if (!cursorStarted) {
      cursorStarted = true;
      outlineX = mouseX;
      outlineY = mouseY;
      document.body.classList.add('cursor-active');
      if (!cursorRafId) animateCursor();
    }

    // Directly move dot
    cursorDot.style.left = `${mouseX}px`;
    cursorDot.style.top = `${mouseY}px`;
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && cursorRafId) {
      cancelAnimationFrame(cursorRafId);
      cursorRafId = null;
    } else if (!document.hidden && cursorStarted && !cursorRafId) {
      animateCursor();
    }
  });
}

// Magnetic Elements Logic
const magneticElements = hasFinePointer && hasGSAP ? document.querySelectorAll('.magnetic') : [];
magneticElements.forEach((el) => {
  el.addEventListener('mousemove', (e) => {
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left - rect.width / 2;
    const y = e.clientY - rect.top - rect.height / 2;
    
    gsap.to(el, {
      x: x * 0.4,
      y: y * 0.4,
      duration: 0.5,
      ease: "power2.out"
    });
    
    // Add hover state to cursor
    document.body.classList.add('cursor-hover');
  });
  
  el.addEventListener('mouseleave', () => {
    gsap.to(el, {
      x: 0,
      y: 0,
      duration: 0.5,
      ease: "power2.out"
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
        const onMove = (e) => {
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
        };

        const onLeave = () => {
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
  bigCta.addEventListener('mousemove', (e) => {
    const rect = bigCta.getBoundingClientRect();
    const x = e.clientX - rect.left - rect.width / 2;
    const y = e.clientY - rect.top - rect.height / 2;
    
    gsap.to(bigCta, {
      x: x * 0.2,
      y: y * 0.2,
      duration: 0.5,
      ease: "power2.out"
    });
    
    document.body.classList.add('cursor-hover');
  });
  
  bigCta.addEventListener('mouseleave', () => {
    gsap.to(bigCta, {
      x: 0,
      y: 0,
      duration: 0.5,
      ease: "power2.out"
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
  const letters = [];
  let letterCounter = 0;

  lines.forEach((line) => {
    const rawText = line.textContent.trim();
    if (!rawText) return;
    const frag = document.createDocumentFragment();
    for (const ch of rawText) {
      const span = document.createElement('span');
      span.className = 'hero-letter';
      span.setAttribute('aria-hidden', 'true');
      span.dataset.letterIndex = String(letterCounter);
      span.dataset.accent = letterColors[letterCounter % letterColors.length];
      span.textContent = ch;
      frag.appendChild(span);
      letters.push(span);
      letterCounter++;
    }
    line.textContent = '';
    line.appendChild(frag);
  });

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
    const el = document.elementFromPoint(clientX, clientY);
    if (el && el.classList && el.classList.contains('hero-letter')) {
      return parseInt(el.dataset.letterIndex, 10);
    }
    return -1;
  }

  letters.forEach((letter) => {
    const idx = parseInt(letter.dataset.letterIndex, 10);
    letter.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
        applyLetterWave(idx);
      }
    });
  });

  heroTitle.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
      const idx = getLetterIndexAtPoint(e.clientX, e.clientY);
      if (idx >= 0) applyLetterWave(idx);
    }
  });

  heroTitle.addEventListener('pointerleave', resetAllLetters);

  // Touch support: drag or tap across letters
  heroTitle.addEventListener('touchstart', (e) => {
    const touch = e.touches[0];
    if (!touch) return;
    const idx = getLetterIndexAtPoint(touch.clientX, touch.clientY);
    if (idx >= 0) applyLetterWave(idx);
  }, { passive: true });

  heroTitle.addEventListener('touchmove', (e) => {
    const touch = e.touches[0];
    if (!touch) return;
    const idx = getLetterIndexAtPoint(touch.clientX, touch.clientY);
    if (idx >= 0) {
      applyLetterWave(idx);
    } else {
      resetAllLetters();
    }
  }, { passive: true });

  heroTitle.addEventListener('touchend', () => {
    setTimeout(resetAllLetters, 260);
  }, { passive: true });

  heroTitle.addEventListener('touchcancel', resetAllLetters, { passive: true });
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
