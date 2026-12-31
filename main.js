/**
 * Portfolio Main Interaction & Animation Controller
 * Merges the adaptive PortfolioPerf system (off-screen pausing, minute-aligned clock,
 * cached layout metrics, ScrollTrigger ignoreMobileResize, safe Hello! clamping) with
 * origin/main's PR #2 refinements (frameLatest input coalescing, frame-rate-independent
 * cursor smoothing, multi-touch identifier tracking, Devanagari grapheme fallback,
 * hybrid pointer/keyboard Hello! activation, and continuous marquee phase tracking).
 */
(function () {
  'use strict';

  var perf = window.PortfolioPerf || null;
  var prefersReducedMotion = perf
    ? perf.getSettings().prefersReducedMotion
    : window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var hasFinePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  // Coalesce high-frequency input into a single visual update per display frame.
  function frameLatest(callback) {
    var frame = null;
    var latest;
    var run = function () {
      latest = arguments;
      if (frame !== null) return;
      frame = requestAnimationFrame(function () {
        frame = null;
        var next = latest;
        latest = undefined;
        callback.apply(null, next);
      });
    };
    run.cancel = function () {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      latest = undefined;
    };
    return run;
  }

  function getPerfSettings() {
    if (perf) return perf.getSettings();
    return {
      tier: prefersReducedMotion ? 'low' : (hasFinePointer ? 'high' : 'medium'),
      allowIdleFloats: !prefersReducedMotion,
      allowFilterBlur: !prefersReducedMotion,
      blurScale: prefersReducedMotion ? 0 : 1,
      allowCursorSmoothing: hasFinePointer && !prefersReducedMotion
    };
  }

  function observeEl(el, cb, opts) {
    if (!el || typeof cb !== 'function') return null;
    if (perf && typeof perf.observeVisibility === 'function') {
      return perf.observeVisibility(el, cb, opts);
    }
    if (typeof IntersectionObserver === 'undefined') {
      cb(true);
      return null;
    }
    var obs = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].target === el) cb(entries[i].isIntersecting);
      }
    }, opts || { rootMargin: '120px 0px' });
    obs.observe(el);
    return obs;
  }

  // Initialize Lenis Smooth Scrolling (guarded if CDN failed or throws)
  var lenis = null;
  if (typeof Lenis !== 'undefined' && !prefersReducedMotion) {
    try {
      lenis = new Lenis({
        duration: 1.15,
        easing: function (t) { return Math.min(1, 1.001 - Math.pow(2, -10 * t)); },
        direction: 'vertical',
        gestureDirection: 'vertical',
        smooth: true,
        mouseMultiplier: 1,
        smoothTouch: false,
        touchMultiplier: 1.5,
        infinite: false
      });
    } catch (err) {
      console.warn('Lenis initialization failed, falling back to native scroll:', err);
      lenis = null;
    }
  }

  // Setup GSAP with Lenis (single unified RAF loop via gsap.ticker)
  var hasGSAP = typeof gsap !== 'undefined' && typeof ScrollTrigger !== 'undefined';
  var resizeRefreshTimer = null;
  var lastViewportWidth = window.innerWidth;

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
    ScrollTrigger.config({
      ignoreMobileResize: true,
      limitCallbacks: true
    });

    if (lenis) {
      lenis.on('scroll', ScrollTrigger.update);
      gsap.ticker.add(function (time) {
        if (!document.hidden) lenis.raf(time * 1000);
      });
      gsap.ticker.lagSmoothing(0);
    }

    var refreshScheduled = false;
    var scheduleScrollRefresh = function () {
      if (refreshScheduled) return;
      refreshScheduled = true;
      setTimeout(function () {
        refreshScheduled = false;
        refreshScrollLayout();
      }, 120);
    };
    window.addEventListener('load', scheduleScrollRefresh, { once: true });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(scheduleScrollRefresh).catch(function () {});
    }
    window.addEventListener('resize', function () {
      var w = window.innerWidth;
      if (!hasFinePointer && w === lastViewportWidth) return;
      lastViewportWidth = w;
      clearTimeout(resizeRefreshTimer);
      resizeRefreshTimer = setTimeout(refreshScrollLayout, 200);
    }, { passive: true });
    window.addEventListener('orientationchange', function () {
      lastViewportWidth = window.innerWidth;
      clearTimeout(resizeRefreshTimer);
      resizeRefreshTimer = setTimeout(refreshScrollLayout, 300);
    }, { passive: true });
  } else if (lenis) {
    var lenisRafId = null;
    var lenisRaf = function (time) {
      if (document.hidden) {
        lenisRafId = null;
        return;
      }
      lenis.raf(time);
      lenisRafId = requestAnimationFrame(lenisRaf);
    };
    lenisRafId = requestAnimationFrame(lenisRaf);
    document.addEventListener('visibilitychange', function () {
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
    var target = document.querySelector(selector);
    if (!target) return;

    if (lenis) {
      lenis.scrollTo(target, { duration: 1.15 });
    } else {
      target.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'start' });
    }
  }

  document.querySelectorAll('a[href^="#"]').forEach(function (link) {
    var href = link.getAttribute('href');
    if (!href || href === '#') return;
    link.addEventListener('click', function (e) {
      var target = document.querySelector(href);
      if (!target) return;
      e.preventDefault();
      scrollToTarget(href);
    });
  });

  // ── Cosmic Energy Custom Cursor (GPU translate3d + Canvas 2D energy trails + click bursts) ──
  var cursorDot = document.querySelector('.cursor-dot');
  var cursorOutline = document.querySelector('.cursor-outline');
  var cursorCanvas = document.querySelector('.cursor-trail-canvas');
  var cursorRingArc = cursorOutline ? cursorOutline.querySelector('.cursor-ring-arc') : null;
  var cursorReticle = cursorOutline ? cursorOutline.querySelector('.cursor-reticle') : null;

  if (hasFinePointer && cursorDot && cursorOutline) {
    var ctx = (cursorCanvas && !prefersReducedMotion) ? cursorCanvas.getContext('2d') : null;
    var canvasW = window.innerWidth;
    var canvasH = window.innerHeight;
    var canvasDpr = Math.min(window.devicePixelRatio || 1, 2);

    var resizeCursorCanvas = function () {
      if (!ctx || !cursorCanvas) return;
      canvasW = window.innerWidth;
      canvasH = window.innerHeight;
      canvasDpr = Math.min(window.devicePixelRatio || 1, 2);
      cursorCanvas.width = Math.max(1, Math.round(canvasW * canvasDpr));
      cursorCanvas.height = Math.max(1, Math.round(canvasH * canvasDpr));
      ctx.setTransform(canvasDpr, 0, 0, canvasDpr, 0, 0);
    };
    resizeCursorCanvas();
    window.addEventListener('resize', resizeCursorCanvas, { passive: true });

    var mouseX = -100;
    var mouseY = -100;
    var prevMouseX = -100;
    var prevMouseY = -100;
    var outlineX = -100;
    var outlineY = -100;
    var ringAngle = 0;
    var speedSmooth = 0;
    var scrollBoost = 0;
    var lastScrollY = window.scrollY || 0;
    var cursorStarted = false;
    var cursorRafId = null;
    var lastCursorFrame = null;
    var activeCursorState = '';

    var ripples = [];

    var setCursorState = function (state) {
      if (state === activeCursorState) return;
      document.body.classList.remove(
        'cursor-state-cta',
        'cursor-state-project',
        'cursor-state-button',
        'cursor-state-link'
      );
      activeCursorState = state;
      if (state) document.body.classList.add('cursor-state-' + state);
    };

    var resolveCursorState = function (target) {
      if (!target || typeof target.closest !== 'function') return '';
      if (target.closest('.nav-cta, .cta-big-btn, a[href="#contact"]')) return 'cta';
      if (target.closest('.project-card, .magnetic-card')) return 'project';
      if (target.closest('button, .btn-submit')) return 'button';
      if (target.closest('a')) return 'link';
      return '';
    };

    var ensureLoop = function () {
      if (cursorRafId === null && !document.hidden) {
        lastCursorFrame = null;
        cursorRafId = requestAnimationFrame(animateCursor);
      }
    };

    var animateCursor = function (timestamp) {
      cursorRafId = null;
      if (document.hidden) return;

      var dtMs = lastCursorFrame === null ? 1000 / 60 : Math.min(50, timestamp - lastCursorFrame);
      lastCursorFrame = timestamp;
      var dt = dtMs / 1000;

      // Instant velocity for energy trail & subtle 3D reticle tilt
      var dxMove = mouseX - prevMouseX;
      var dyMove = mouseY - prevMouseY;
      prevMouseX = mouseX;
      prevMouseY = mouseY;
      var instSpeed = Math.hypot(dxMove, dyMove) / Math.max(0.008, dt);
      speedSmooth += (Math.min(2200, instSpeed) - speedSmooth) * Math.min(1, dt * 10);
      scrollBoost *= Math.pow(0.88, dtMs / 16.67);

      var settled;
      if (!getPerfSettings().allowCursorSmoothing || prefersReducedMotion) {
        outlineX = mouseX;
        outlineY = mouseY;
        settled = true;
      } else {
        var alpha = 1 - Math.pow(0.83, dtMs / (1000 / 60));
        outlineX += (mouseX - outlineX) * alpha;
        outlineY += (mouseY - outlineY) * alpha;
        settled = Math.hypot(mouseX - outlineX, mouseY - outlineY) < 0.15;
        if (settled) {
          outlineX = mouseX;
          outlineY = mouseY;
        }
      }

      // Dynamic ring rotation boosted by state, speed, and scroll velocity
      if (!prefersReducedMotion) {
        var baseRotSpeed = activeCursorState === 'button' || activeCursorState === 'cta' ? 140 : 62;
        ringAngle = (ringAngle + (baseRotSpeed + speedSmooth * 0.18 + scrollBoost * 4.2) * dt) % 360;
      }

      var tiltX = activeCursorState === 'project' ? Math.max(-18, Math.min(18, -dyMove * 1.1)) : 0;
      var tiltY = activeCursorState === 'project' ? Math.max(-18, Math.min(18, dxMove * 1.1)) : 0;

      // Subtle velocity-based scale breathing & ring glow (no trailing line)
      var ringScale = 1 + Math.min(0.14, speedSmooth / 2400);
      var dotScale = 1 + Math.min(0.22, speedSmooth / 1800);

      cursorDot.style.transform =
        'translate3d(' + mouseX + 'px, ' + mouseY + 'px, 0) translate(-50%, -50%) rotate(45deg) scale(' + dotScale.toFixed(3) + ')';
      cursorOutline.style.transform =
        'translate3d(' + outlineX + 'px, ' + outlineY + 'px, 0) translate(-50%, -50%) scale(' + ringScale.toFixed(3) + ')' +
        (activeCursorState === 'project' ? ' rotateX(' + tiltX.toFixed(1) + 'deg) rotateY(' + tiltY.toFixed(1) + 'deg)' : '');
      if (cursorRingArc && !prefersReducedMotion) {
        cursorRingArc.style.transform = 'rotate(' + ringAngle.toFixed(1) + 'deg)';
      }
      if (cursorReticle && activeCursorState === 'project' && !prefersReducedMotion) {
        cursorReticle.style.transform = 'scale(1) rotate(' + (-ringAngle * 0.25).toFixed(1) + 'deg)';
      }

      // Canvas 2D: click shockwave ripples only (no cursor trail or connected lines)
      var hasCanvasWork = false;
      if (ctx) {
        ctx.clearRect(0, 0, canvasW, canvasH);

        // Update & draw click ripples
        for (var k = ripples.length - 1; k >= 0; k--) {
          var rp = ripples[k];
          rp.life -= dt;
          if (rp.life <= 0) {
            ripples.splice(k, 1);
            continue;
          }
          hasCanvasWork = true;
          var progress = 1 - rp.life / rp.maxLife;
          var easeOut = 1 - Math.pow(1 - progress, 3);
          var radius = 10 + easeOut * rp.maxRadius;
          var rAlpha = (1 - progress) * 0.78;
          ctx.beginPath();
          ctx.arc(rp.x, rp.y, radius, 0, Math.PI * 2);
          ctx.strokeStyle = progress < 0.5
            ? 'rgba(0, 240, 255,' + rAlpha.toFixed(3) + ')'
            : 'rgba(136, 0, 255,' + rAlpha.toFixed(3) + ')';
          ctx.lineWidth = Math.max(0.8, 2.2 * (1 - progress));
          ctx.stroke();
        }
      }

      if (!settled || hasCanvasWork || speedSmooth > 4 || scrollBoost > 0.25 || activeCursorState) {
        cursorRafId = requestAnimationFrame(animateCursor);
      } else {
        lastCursorFrame = null;
      }
    };

    window.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'touch') return;
      mouseX = e.clientX;
      mouseY = e.clientY;
      if (!cursorStarted) {
        cursorStarted = true;
        prevMouseX = mouseX;
        prevMouseY = mouseY;
        outlineX = mouseX;
        outlineY = mouseY;
        document.body.classList.add('cursor-active');
      }
      ensureLoop();
    }, { passive: true });

    document.addEventListener('pointerover', function (e) {
      if (e.pointerType === 'touch') return;
      setCursorState(resolveCursorState(e.target));
      ensureLoop();
    }, { passive: true });

    document.addEventListener('pointerout', function (e) {
      if (e.pointerType === 'touch') return;
      if (!e.relatedTarget) setCursorState('');
    }, { passive: true });

    window.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch' || prefersReducedMotion || !ctx) return;
      ripples.push({ x: e.clientX, y: e.clientY, maxRadius: 46, life: 0.48, maxLife: 0.48 });
      ensureLoop();
    }, { passive: true });

    window.addEventListener('scroll', function () {
      if (prefersReducedMotion || !cursorStarted) return;
      var y = window.scrollY || 0;
      var delta = Math.abs(y - lastScrollY);
      lastScrollY = y;
      scrollBoost = Math.min(28, scrollBoost + Math.min(10, delta * 0.12));
      ensureLoop();
    }, { passive: true });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (cursorRafId !== null) cancelAnimationFrame(cursorRafId);
        cursorRafId = null;
        lastCursorFrame = null;
      } else if (cursorStarted) {
        ensureLoop();
      }
    });
  }

  // ── Magnetic Elements (frameLatest coalescing + gsap.quickTo + overwrite: 'auto') ──
  if (hasFinePointer && hasGSAP) {
    document.querySelectorAll('.magnetic').forEach(function (el) {
      var xTo = gsap.quickTo(el, 'x', { duration: 0.45, ease: 'power2.out' });
      var yTo = gsap.quickTo(el, 'y', { duration: 0.45, ease: 'power2.out' });
      var cachedRect = null;

      var move = frameLatest(function (e) {
        var rect = cachedRect || el.getBoundingClientRect();
        xTo((e.clientX - rect.left - rect.width / 2) * 0.4);
        yTo((e.clientY - rect.top - rect.height / 2) * 0.4);
        document.body.classList.add('cursor-hover');
      });

      el.addEventListener('mouseenter', function () {
        cachedRect = el.getBoundingClientRect();
        document.body.classList.add('cursor-hover');
      }, { passive: true });

      el.addEventListener('mousemove', move, { passive: true });

      el.addEventListener('mouseleave', function () {
        move.cancel();
        cachedRect = null;
        xTo(0);
        yTo(0);
        document.body.classList.remove('cursor-hover');
      }, { passive: true });
    });
  }

  // Hover states for links, buttons, project cards, and CTAs are handled by delegated pointerover above.

  // Track active idle float groups so PortfolioPerf tier changes can pause/resume them cleanly
  var floatControllers = [];
  if (perf) {
    perf.onChange(function (_tier, s) {
      prefersReducedMotion = s.prefersReducedMotion;
      floatControllers.forEach(function (ctrl) { ctrl.sync(); });
    });
  }

  // ── GSAP & ScrollTrigger Animations ──
  if (hasGSAP) {
    var blurFactor = getPerfSettings().blurScale;

    // Hero Scroll Split Animation
    gsap.to('#title-first', {
      yPercent: -20,
      opacity: 0,
      scale: 0.9,
      ease: 'power2.out',
      scrollTrigger: { trigger: '#hero', start: 'top top', end: 'bottom center', scrub: true }
    });

    gsap.to('#title-last', {
      yPercent: -20,
      opacity: 0,
      scale: 0.9,
      ease: 'power2.out',
      scrollTrigger: { trigger: '#hero', start: 'top top', end: 'bottom center', scrub: true }
    });

    // About Text Reveal Animation
    document.querySelectorAll('.reveal-text').forEach(function (text) {
      gsap.fromTo(text,
        { y: prefersReducedMotion ? 0 : 48, opacity: prefersReducedMotion ? 1 : 0 },
        {
          y: 0,
          opacity: 1,
          duration: prefersReducedMotion ? 0.01 : 0.95,
          ease: 'power3.out',
          scrollTrigger: {
            trigger: text,
            start: 'top 85%',
            end: 'bottom 60%',
            scrub: false,
            toggleActions: 'play none none reverse'
          }
        }
      );
    });

    // ── Principles Bento Grid: Multi-Directional Scroll-Driven Assembly ──
    var principlesSection = document.getElementById('principles');
    var principleCards = gsap.utils.toArray('.principle-card');
    if (principlesSection && principleCards.length > 0 && !prefersReducedMotion) {
      var principlesMedia = gsap.matchMedia();
      var principlesVisible = false;
      var principleIconFloats = [];

      var syncPrincipleFloats = function () {
        var allow = principlesVisible && getPerfSettings().allowIdleFloats && !document.hidden;
        principleIconFloats.forEach(function (tw) {
          if (allow) tw.play();
          else tw.pause();
        });
      };
      floatControllers.push({ sync: syncPrincipleFloats });
      observeEl(principlesSection, function (vis) {
        principlesVisible = vis;
        syncPrincipleFloats();
      }, { rootMargin: '120px 0px' });
      document.addEventListener('visibilitychange', syncPrincipleFloats);

      var buildPrinciplesAssembly = function (offsets, startPos, endPos) {
        var tl = gsap.timeline({
          scrollTrigger: {
            trigger: '.principles-bento-grid',
            start: startPos,
            end: endPos,
            scrub: 1,
            invalidateOnRefresh: true
          }
        });

        var cardSelectors = [
          { selector: '.principle-latest-tech', offset: offsets.left, at: 0 },
          { selector: '.principle-responsiveness', offset: offsets.top, at: 0.04 },
          { selector: '.principle-beautiful-ux', offset: offsets.right, at: 0.02 },
          { selector: '.principle-performance', offset: offsets.bottomLeft, at: 0.08 },
          { selector: '.principle-beautiful-ui', offset: offsets.bottomRight, at: 0.1 }
        ];

        cardSelectors.forEach(function (cfg) {
          var card = principlesSection.querySelector(cfg.selector);
          if (!card) return;
          tl.fromTo(
            card,
            {
              x: cfg.offset.x,
              y: cfg.offset.y,
              z: cfg.offset.z,
              rotation: cfg.offset.rotation,
              rotationX: cfg.offset.rotationX,
              rotationY: cfg.offset.rotationY,
              scale: cfg.offset.scale,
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
            cfg.at
          );
        });

        return function () {
          tl.kill();
          gsap.set(principleCards, { clearProps: 'transform,opacity' });
        };
      };

      principlesMedia.add('(min-width: 1025px)', function () {
        return buildPrinciplesAssembly(
          {
            left:        { x: -130, y: 0,   z: -90,  rotation: -4, rotationX: 0,  rotationY: 8,  scale: 0.92 },
            top:         { x: 0,    y: -95, z: -80,  rotation: 2,  rotationX: 10, rotationY: 0,  scale: 0.93 },
            right:       { x: 130,  y: 0,   z: -90,  rotation: 4,  rotationX: 0,  rotationY: -8, scale: 0.92 },
            bottomLeft:  { x: -105, y: 95,  z: -100, rotation: -3, rotationX: -8, rotationY: 6,  scale: 0.91 },
            bottomRight: { x: 105,  y: 95,  z: -100, rotation: 3,  rotationX: -8, rotationY: -6, scale: 0.91 }
          },
          'top 88%',
          'center 48%'
        );
      });

      principlesMedia.add('(min-width: 769px) and (max-width: 1024px)', function () {
        return buildPrinciplesAssembly(
          {
            left:        { x: -85, y: 0,   z: -50, rotation: -2.5, rotationX: 0,  rotationY: 4,  scale: 0.94 },
            top:         { x: 0,   y: -65, z: -50, rotation: 1.5,  rotationX: 6,  rotationY: 0,  scale: 0.94 },
            right:       { x: 85,  y: 0,   z: -50, rotation: 2.5,  rotationX: 0,  rotationY: -4, scale: 0.94 },
            bottomLeft:  { x: -75, y: 65,  z: -60, rotation: -2,   rotationX: -5, rotationY: 3,  scale: 0.94 },
            bottomRight: { x: 75,  y: 65,  z: -60, rotation: 2,    rotationX: -5, rotationY: -3, scale: 0.94 }
          },
          'top 90%',
          'center 52%'
        );
      });

      principlesMedia.add('(max-width: 768px)', function () {
        var mobileTweens = [];
        var mobileOffsets = [
          { selector: '.principle-latest-tech',    x: -36, y: 0,   rotation: -1.2 },
          { selector: '.principle-responsiveness', x: 0,   y: -28, rotation: 0.8 },
          { selector: '.principle-beautiful-ux',   x: 36,  y: 0,   rotation: 1.2 },
          { selector: '.principle-performance',    x: -30, y: 28,  rotation: -1.2 },
          { selector: '.principle-beautiful-ui',   x: 30,  y: 28,  rotation: 1.2 }
        ];

        mobileOffsets.forEach(function (cfg) {
          var card = principlesSection.querySelector(cfg.selector);
          if (!card) return;
          mobileTweens.push(
            gsap.fromTo(
              card,
              { x: cfg.x, y: cfg.y, rotation: cfg.rotation, scale: 0.96, opacity: 0 },
              {
                x: 0,
                y: 0,
                rotation: 0,
                scale: 1,
                opacity: 1,
                ease: 'power2.out',
                scrollTrigger: {
                  trigger: card,
                  start: 'top 95%',
                  end: 'top 65%',
                  scrub: 0.7,
                  invalidateOnRefresh: true
                }
              }
            )
          );
        });

        return function () {
          mobileTweens.forEach(function (tw) { tw.kill(); });
          gsap.set(principleCards, { clearProps: 'transform,opacity' });
        };
      });

      // Interactive 3D Layer (operates strictly on .principle-card-inner & children)
      principleCards.forEach(function (card, idx) {
        var inner = card.querySelector('.principle-card-inner');
        var icon = card.querySelector('.principle-icon');
        var heading = card.querySelector('.principle-card-body h3');
        var desc = card.querySelector('.principle-card-body p');
        if (!inner) return;

        var iconFloat = icon
          ? gsap.to(icon, {
              y: -3.5,
              rotation: idx % 2 === 0 ? 4 : -4,
              duration: 2.6 + idx * 0.25,
              repeat: -1,
              yoyo: true,
              ease: 'sine.inOut',
              paused: true
            })
          : null;
        if (iconFloat) principleIconFloats.push(iconFloat);

        var applyInteractiveState = function (nx, ny, zoomScale, magFactor) {
          var clampedX = Math.max(-0.5, Math.min(0.5, nx));
          var clampedY = Math.max(-0.5, Math.min(0.5, ny));

          var rotateY = clampedX * 16;
          var rotateX = -clampedY * 14;
          var moveX = clampedX * magFactor;
          var moveY = clampedY * magFactor;

          var shadowX = -clampedX * 26;
          var shadowY = 14 - clampedY * 18;

          inner.style.setProperty('--p-spot-x', ((clampedX + 0.5) * 100).toFixed(1) + '%');
          inner.style.setProperty('--p-spot-y', ((clampedY + 0.5) * 100).toFixed(1) + '%');
          inner.classList.add('is-interacting');

          gsap.to(inner, {
            x: moveX,
            y: moveY,
            rotateX: rotateX,
            rotateY: rotateY,
            scale: zoomScale,
            boxShadow: shadowX.toFixed(1) + 'px ' + shadowY.toFixed(1) + 'px 34px rgba(17, 17, 17, 0.14)',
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
            gsap.to(heading, { x: clampedX * 9, y: clampedY * 7, duration: 0.35, ease: 'power2.out', overwrite: 'auto' });
          }

          if (desc) {
            gsap.to(desc, { x: clampedX * 5, y: clampedY * 4, duration: 0.38, ease: 'power2.out', overwrite: 'auto' });
          }
        };

        var queueInteractiveState = frameLatest(applyInteractiveState);
        var resetInteractiveState = function () {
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
              onComplete: function () {
                if (iconFloat && principlesVisible && getPerfSettings().allowIdleFloats && !document.hidden) {
                  iconFloat.play();
                }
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

        if (hasFinePointer) {
          var tilt = frameLatest(function (e) {
            if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
            var rect = inner.getBoundingClientRect();
            var nx = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
            var ny = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
            applyInteractiveState(nx, ny, 1.03, 12);
          });

          inner.addEventListener('pointermove', tilt, { passive: true });
          inner.addEventListener('pointerleave', function () {
            tilt.cancel();
            resetInteractiveState();
          }, { passive: true });
        }

        // Mobile / touch tap, press, and horizontal swipe response with multi-touch ID tracking
        var touchStartX = 0;
        var touchStartY = 0;
        var activeTouchId = null;

        inner.addEventListener('touchstart', function (e) {
          if (activeTouchId !== null) return;
          var t = e.changedTouches[0];
          if (!t) return;
          activeTouchId = t.identifier;
          touchStartX = t.clientX;
          touchStartY = t.clientY;
          var rect = inner.getBoundingClientRect();
          var nx = (t.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
          var ny = (t.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
          applyInteractiveState(nx * 0.65, ny * 0.65, 0.985, 5);
        }, { passive: true });

        inner.addEventListener('touchmove', function (e) {
          if (activeTouchId === null) return;
          var t = Array.from(e.touches).find(function (touch) { return touch.identifier === activeTouchId; });
          if (!t) return;
          var dx = t.clientX - touchStartX;
          var dy = t.clientY - touchStartY;
          if (Math.abs(dx) > Math.abs(dy) * 0.7) {
            var swipeX = Math.max(-0.5, Math.min(0.5, dx / 140));
            var swipeY = Math.max(-0.25, Math.min(0.25, dy / 220));
            queueInteractiveState(swipeX, swipeY, 1.015, 16);
          }
        }, { passive: true });

        var endTouch = function (e) {
          if (!Array.from(e.changedTouches).some(function (t) { return t.identifier === activeTouchId; })) return;
          var remaining = e.targetTouches[0];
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

      // ── Additional Upward-Scroll-Only Cinematic 3D Reveal (Principles only) ──
      // Operates on .principle-card-inner so the existing scrub assembly on
      // .principle-card and all interactive hover/touch handlers remain untouched.
      var principleInners = principleCards
        .map(function (c) { return c.querySelector('.principle-card-inner'); })
        .filter(Boolean);

      if (principleInners.length > 0) {
        var upRevealArmed = false;
        var upRevealRunning = false;
        var upRevealTl = null;

        var clearUpSheen = function (inners) {
          inners.forEach(function (el) {
            el.classList.remove('is-up-reveal');
          });
        };

        var triggerPrinciplesUpReveal = function () {
          if (upRevealRunning || !upRevealArmed) return;
          upRevealArmed = false;
          upRevealRunning = true;

          var isMobile = window.innerWidth <= 768;
          var startRotX = isMobile ? -14 : -22;
          var startY = isMobile ? 28 : 44;
          var startZ = isMobile ? -60 : -110;
          var startScale = isMobile ? 0.95 : 0.92;
          var targets = principleInners.filter(function (el) {
            return !el.classList.contains('is-interacting');
          });

          if (!targets.length) {
            upRevealRunning = false;
            return;
          }

          if (upRevealTl) upRevealTl.kill();
          clearUpSheen(targets);

          upRevealTl = gsap.timeline({
            onComplete: function () {
              gsap.set(targets, { clearProps: 'transform,opacity,boxShadow,transformPerspective' });
              clearUpSheen(targets);
              upRevealRunning = false;
            }
          });

          targets.forEach(function (el, idx) {
            var dirSign = (idx % 2 === 0) ? -1 : 1;
            var startRotY = isMobile ? dirSign * 7 : dirSign * 14;
            var startTime = idx * (isMobile ? 0.075 : 0.085);

            upRevealTl.fromTo(
              el,
              {
                transformPerspective: 1200,
                y: startY,
                z: startZ,
                rotationX: startRotX,
                rotationY: startRotY,
                scale: startScale,
                opacity: 0.28,
                boxShadow: '0 26px 54px rgba(17, 17, 17, 0.16)'
              },
              {
                y: 0,
                z: 0,
                rotationX: 0,
                rotationY: 0,
                scale: 1,
                opacity: 1,
                boxShadow: '0 0 0 rgba(17, 17, 17, 0)',
                duration: isMobile ? 0.72 : 0.88,
                ease: 'power3.out',
                overwrite: 'auto',
                onStart: function () {
                  // Restart the subtle CSS light sweep cleanly
                  void el.offsetWidth;
                  el.classList.add('is-up-reveal');
                }
              },
              startTime
            );
          });
        };

        ScrollTrigger.create({
          trigger: principlesSection,
          start: 'top 82%',
          end: 'bottom 20%',
          onEnter: function () {
            // Downward entry: explicitly do NOT trigger the upward reveal
            upRevealArmed = false;
          },
          onLeave: function () {
            // User scrolled past Principles going down -> arm for upward return
            upRevealArmed = true;
          },
          onEnterBack: function () {
            // Trigger ONLY when scrolling upward back into Principles
            triggerPrinciplesUpReveal();
          },
          onLeaveBack: function () {
            upRevealArmed = false;
            if (upRevealTl && upRevealRunning) {
              upRevealTl.progress(1);
            }
          }
        });
      }
    }

    // ── Tech Stack Organic Orbs: Reveal, Float (paused off-screen), and 3D Tilt Matrix ──
    var techSectionEl = document.getElementById('tech-stack');
    var techOrbs = document.querySelectorAll('.tech-glass-orb');
    if (techOrbs.length > 0) {
      var techMedia = gsap.matchMedia();
      var techVisible = false;
      var techOrbFloats = [];

      var syncTechFloats = function () {
        var allow = techVisible && getPerfSettings().allowIdleFloats && !document.hidden;
        techOrbFloats.forEach(function (tw) {
          if (allow) tw.play();
          else tw.pause();
        });
      };
      floatControllers.push({ sync: syncTechFloats });
      if (techSectionEl) {
        observeEl(techSectionEl, function (vis) {
          techVisible = vis;
          syncTechFloats();
        }, { rootMargin: '180px 0px' });
      }
      document.addEventListener('visibilitychange', syncTechFloats);

      techMedia.add('(min-width: 769px)', function () {
        techOrbFloats = [];

        var revealTween = gsap.from(techOrbs, {
          scale: 0,
          rotationZ: 'random(-30, 30)',
          duration: 1.5,
          stagger: 0.05,
          ease: 'elastic.out(1, 0.5)',
          scrollTrigger: {
            trigger: '.tech-organic-container',
            start: 'top 70%'
          }
        });

        var techSectionTl = gsap.timeline({
          scrollTrigger: {
            trigger: '.tech-section',
            start: 'top top',
            end: '+=2500',
            scrub: 1,
            pin: true,
            invalidateOnRefresh: true
          }
        });

        var cleanupHandlers = [];

        techOrbs.forEach(function (orb) {
          var speed = parseFloat(orb.getAttribute('data-speed')) || 1;
          var zStart = parseFloat(orb.getAttribute('data-z')) || 0;
          gsap.set(orb, { z: zStart });

          var floatAnim = prefersReducedMotion
            ? null
            : gsap.to(orb, {
                y: 'random(-20, 20)',
                x: 'random(-20, 20)',
                rotationY: 'random(-10, 10)',
                rotationX: 'random(-10, 10)',
                duration: 'random(3, 5)',
                repeat: -1,
                yoyo: true,
                ease: 'sine.inOut',
                paused: true
              });
          if (floatAnim) techOrbFloats.push(floatAnim);

          techSectionTl.to(orb, {
            z: zStart + 4000 * speed,
            opacity: 0,
            ease: 'power2.in',
            immediateRender: false
          }, 0);

          if (hasFinePointer) {
            var onMove = frameLatest(function (e) {
              if (floatAnim) floatAnim.pause();
              document.body.classList.add('cursor-hover');

              var rect = orb.getBoundingClientRect();
              var distX = e.clientX - rect.left - rect.width / 2;
              var distY = e.clientY - rect.top - rect.height / 2;
              var rotateX = (distY / Math.max(1, rect.height / 2)) * -25;
              var rotateY = (distX / Math.max(1, rect.width / 2)) * 25;

              gsap.to(orb, {
                x: distX * 0.3,
                y: distY * 0.3,
                rotateX: rotateX,
                rotateY: rotateY,
                duration: 0.6,
                ease: 'power3.out',
                overwrite: 'auto'
              });
            });

            var onLeave = function () {
              onMove.cancel();
              document.body.classList.remove('cursor-hover');
              gsap.to(orb, {
                x: 0,
                y: 0,
                rotateX: 0,
                rotateY: 0,
                duration: 1,
                ease: 'elastic.out(1, 0.3)',
                overwrite: 'auto',
                onComplete: function () {
                  if (floatAnim && techVisible && getPerfSettings().allowIdleFloats && !document.hidden) {
                    floatAnim.play();
                  }
                }
              });
            };

            orb.addEventListener('mousemove', onMove, { passive: true });
            orb.addEventListener('mouseleave', onLeave, { passive: true });
            cleanupHandlers.push(function () {
              onMove.cancel();
              orb.removeEventListener('mousemove', onMove);
              orb.removeEventListener('mouseleave', onLeave);
              if (floatAnim) floatAnim.kill();
            });
          } else if (floatAnim) {
            cleanupHandlers.push(function () { floatAnim.kill(); });
          }
        });

        syncTechFloats();

        return function () {
          revealTween.kill();
          techSectionTl.kill();
          cleanupHandlers.forEach(function (fn) { fn(); });
          techOrbFloats = [];
          gsap.set(techOrbs, { clearProps: 'transform,opacity' });
        };
      });

      techMedia.add('(max-width: 768px)', function () {
        gsap.set(techOrbs, { clearProps: 'transform,opacity' });
        var touchHandlers = [];
        techOrbs.forEach(function (orb) {
          var onStart = function () {
            gsap.to(orb, { scale: 0.94, duration: 0.14, ease: 'power2.out', overwrite: 'auto' });
          };
          var onEnd = function () {
            gsap.to(orb, { scale: 1, duration: 0.45, ease: 'elastic.out(1, 0.45)', overwrite: 'auto' });
          };
          orb.addEventListener('touchstart', onStart, { passive: true });
          orb.addEventListener('touchend', onEnd, { passive: true });
          orb.addEventListener('touchcancel', onEnd, { passive: true });
          touchHandlers.push(function () {
            orb.removeEventListener('touchstart', onStart);
            orb.removeEventListener('touchend', onEnd);
            orb.removeEventListener('touchcancel', onEnd);
          });
        });
        return function () { touchHandlers.forEach(function (fn) { fn(); }); };
      });
    }

    // ── Horizontal Scroll Logic for Selected Works ──
    var projectsWrapper = document.querySelector('.projects-pin-wrapper');
    var projectsTrack = document.querySelector('.project-list');

    if (projectsWrapper && projectsTrack) {
      var getScrollAmount = function () {
        var distance = Math.max(0, projectsTrack.scrollWidth - window.innerWidth + 100);
        return -distance;
      };

      var horizontalTween = gsap.to(projectsTrack, {
        x: getScrollAmount,
        ease: 'none'
      });

      ScrollTrigger.create({
        trigger: projectsWrapper,
        start: 'top top',
        end: function () { return '+=' + Math.max(0, projectsTrack.scrollWidth - window.innerWidth + 100); },
        pin: true,
        anticipatePin: 1,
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
          start: 'top 75%'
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

    // ── Freelance Experience Module Animations ──
    gsap.to('.freelance-entry-text', {
      opacity: 1,
      scale: 1.2,
      z: 100,
      ease: 'power2.out',
      scrollTrigger: {
        trigger: '.freelance-entry',
        start: 'top 80%',
        end: 'bottom 20%',
        scrub: 1
      }
    });

    document.querySelectorAll('.identity-line').forEach(function (line) {
      gsap.to(line, {
        opacity: 1,
        y: 0,
        ease: 'power2.out',
        scrollTrigger: {
          trigger: line,
          start: 'top 85%',
          end: 'top 50%',
          scrub: 1
        }
      });
    });

    // Capabilities Title Split & Reveal
    var capsTitle = document.getElementById('capabilities-title');
    if (capsTitle) {
      var text = capsTitle.textContent;
      capsTitle.innerHTML = text.split('').map(function (char) {
        return '<span class="char">' + (char === ' ' ? '&nbsp;' : char) + '</span>';
      }).join('');

      gsap.from('#capabilities-title .char', {
        y: 100,
        rotationX: -90,
        opacity: 0,
        stagger: 0.05,
        duration: 1,
        ease: 'back.out(1.5)',
        scrollTrigger: {
          trigger: '.capabilities-header',
          start: 'top 80%',
          toggleActions: 'play none none reverse'
        }
      });
    }

    // Capabilities Stacked Cards
    var stackCards = gsap.utils.toArray('.stack-card');
    if (stackCards.length > 0) {
      var stackMedia = gsap.matchMedia();

      stackMedia.add('(min-width: 769px) and (min-height: 681px)', function () {
        var useBlur = blurFactor > 0;
        var outBlur = useBlur ? 'blur(' + Math.round(8 * blurFactor) + 'px)' : 'none';
        var inBlur = useBlur ? 'blur(' + Math.round(6 * blurFactor) + 'px)' : 'none';

        gsap.set(stackCards, {
          y: 0,
          scale: function (i) { return 1 - i * 0.04; },
          zIndex: function (i) { return stackCards.length - i; },
          opacity: function (i) { return i === 0 ? 1 : 0; },
          filter: useBlur ? 'blur(0px)' : 'none',
          transformOrigin: 'top center'
        });

        var capabilitiesPinTl = gsap.timeline({
          scrollTrigger: {
            trigger: '#capabilities-pin',
            start: 'center center',
            end: function () { return '+=' + Math.max(window.innerHeight * 3.2, 2400); },
            pin: true,
            scrub: 1.2,
            anticipatePin: 1,
            invalidateOnRefresh: true
          }
        });

        stackCards.forEach(function (card, i) {
          var slotStart = i * 1.35;

          if (i !== stackCards.length - 1) {
            var exitProps = { scale: 0.88, y: -24, opacity: 0, ease: 'power1.inOut', duration: 1.1 };
            if (useBlur) exitProps.filter = outBlur;
            capabilitiesPinTl.to(card, exitProps, slotStart);
          }

          if (stackCards[i + 1]) {
            var fromProps = { y: 48, scale: 0.92, opacity: 0 };
            var toProps = { y: 0, scale: 1, opacity: 1, duration: 1.1, ease: 'power2.out' };
            if (useBlur) {
              fromProps.filter = inBlur;
              toProps.filter = 'blur(0px)';
            }
            capabilitiesPinTl.fromTo(stackCards[i + 1], fromProps, toProps, slotStart + 0.25);
          }
        });

        return function () {
          capabilitiesPinTl.kill();
          gsap.set(stackCards, { clearProps: 'transform,opacity,filter,zIndex' });
        };
      });

      stackMedia.add('(max-width: 768px), (max-height: 680px)', function () {
        gsap.set(stackCards, { clearProps: 'transform,opacity,filter,zIndex' });
      });

      stackCards.forEach(function (card) {
        var inner = card.querySelector('.card-inner');
        if (!inner) return;
        if (hasFinePointer) {
          inner.addEventListener('mouseenter', function () { document.body.classList.add('cursor-hover'); }, { passive: true });
          inner.addEventListener('mouseleave', function () { document.body.classList.remove('cursor-hover'); }, { passive: true });
        }
        inner.addEventListener('click', function () {
          if (!card.classList.contains('clicked')) {
            gsap.to(inner, { scale: 0.98, duration: 0.2, yoyo: true, repeat: 1 });
            card.classList.add('clicked');
          } else {
            card.classList.remove('clicked');
          }
        });
      });
    }

    // 5. Asymmetric Pinned Process Journey (cached step height avoids forced sync layout)
    var processSection = document.getElementById('process-pin');
    if (processSection) {
      var processSteps = document.querySelectorAll('.process-step');
      var numberTrack = document.querySelector('.anchor-number-track');
      var cachedStepHeight = 250;

      var updateCachedStepHeight = function () {
        cachedStepHeight = (numberTrack && numberTrack.children[0])
          ? numberTrack.children[0].offsetHeight
          : 250;
      };
      updateCachedStepHeight();
      window.addEventListener('resize', function () {
        updateCachedStepHeight();
      }, { passive: true });
      window.addEventListener('orientationchange', function () {
        setTimeout(updateCachedStepHeight, 260);
      }, { passive: true });

      if (processSteps.length > 0) {
        processSteps[0].classList.add('active');
      }

      var activeProcessIdx = 0;
      var activateStep = function (index) {
        if (index === activeProcessIdx && processSteps[index].classList.contains('active')) return;
        activeProcessIdx = index;
        for (var i = 0; i < processSteps.length; i++) {
          processSteps[i].classList.toggle('active', i === index);
        }
        gsap.to(numberTrack, {
          y: -(index * cachedStepHeight),
          duration: 0.5,
          ease: 'power3.out',
          overwrite: 'auto'
        });
      };

      processSteps.forEach(function (step, index) {
        ScrollTrigger.create({
          trigger: step,
          start: 'top 70%',
          end: 'bottom 40%',
          onEnter: function () { activateStep(index); },
          onEnterBack: function () { activateStep(index); }
        });
      });
    }

    // 7. Final Call-to-Action Heading
    gsap.fromTo('.insane-heading',
      blurFactor > 0 ? { scale: 0.82, opacity: 0, filter: 'blur(' + Math.round(10 * blurFactor) + 'px)' } : { scale: 0.88, opacity: 0 },
      Object.assign(
        { scale: 1, opacity: 1, ease: 'power3.out', scrollTrigger: { trigger: '.freelance-cta', start: 'top 80%', end: 'top 40%', scrub: 1 } },
        blurFactor > 0 ? { filter: 'blur(0px)' } : {}
      )
    );

    // Extra magnetic logic for the huge CTA button (frameLatest + quickTo + touch press)
    var bigCta = document.querySelector('.cta-big-btn');
    if (bigCta) {
      if (hasFinePointer) {
        var ctaX = gsap.quickTo(bigCta, 'x', { duration: 0.45, ease: 'power2.out' });
        var ctaY = gsap.quickTo(bigCta, 'y', { duration: 0.45, ease: 'power2.out' });
        var ctaRect = null;

        var moveCta = frameLatest(function (e) {
          var rect = ctaRect || bigCta.getBoundingClientRect();
          ctaX((e.clientX - rect.left - rect.width / 2) * 0.2);
          ctaY((e.clientY - rect.top - rect.height / 2) * 0.2);
          document.body.classList.add('cursor-hover');
        });

        bigCta.addEventListener('mouseenter', function () {
          ctaRect = bigCta.getBoundingClientRect();
          document.body.classList.add('cursor-hover');
        }, { passive: true });
        bigCta.addEventListener('mousemove', moveCta, { passive: true });
        bigCta.addEventListener('mouseleave', function () {
          moveCta.cancel();
          ctaRect = null;
          ctaX(0);
          ctaY(0);
          document.body.classList.remove('cursor-hover');
        }, { passive: true });
      }

      bigCta.addEventListener('touchstart', function () {
        gsap.to(bigCta, { scale: 0.96, duration: 0.14, ease: 'power2.out', overwrite: 'auto' });
      }, { passive: true });
      bigCta.addEventListener('touchend', function () {
        gsap.to(bigCta, { scale: 1, duration: 0.45, ease: 'elastic.out(1, 0.45)', overwrite: 'auto' });
      }, { passive: true });
      bigCta.addEventListener('touchcancel', function () {
        gsap.to(bigCta, { scale: 1, duration: 0.3, ease: 'power2.out', overwrite: 'auto' });
      }, { passive: true });
    }

    // Enhanced Journey (Experience) & Contact Form reveals
    var isCompactScreen = window.innerWidth <= 768;
    document.querySelectorAll('.timeline-item').forEach(function (item, idx) {
      var dot = item.querySelector('.timeline-dot');
      var content = item.querySelector('.timeline-content');
      var dir = idx % 2 === 0 ? -1 : 1;
      var slideDist = isCompactScreen ? 34 : 76;

      ScrollTrigger.create({
        trigger: item,
        start: 'top 85%',
        end: 'bottom 40%',
        onEnter: function () {
          if (dot) dot.classList.add('pulse');
          if (dot) gsap.to(dot, { scale: 1.15, duration: 0.45, ease: 'power2.out' });
        },
        onLeaveBack: function () {
          if (dot) dot.classList.remove('pulse');
          if (dot) gsap.to(dot, { scale: 1, duration: 0.35, ease: 'power2.out' });
        }
      });

      var fromObj = { x: slideDist * dir, opacity: 0 };
      var toObj = {
        x: 0,
        opacity: 1,
        duration: 0.85,
        ease: 'power3.out',
        scrollTrigger: {
          trigger: item,
          start: 'top 88%',
          toggleActions: 'play none none reverse'
        }
      };
      if (blurFactor > 0) {
        fromObj.filter = 'blur(' + Math.round(5 * blurFactor) + 'px)';
        toObj.filter = 'blur(0px)';
      }

      gsap.fromTo(content || item, fromObj, toObj);
    });

    var contactInputs = document.querySelectorAll('.glass-form .input-group');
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

      var submitBtn = document.querySelector('.btn-submit');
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

  // Copy Email Interaction (works with or without GSAP)
  var footerCopyEmail = document.getElementById('footer-copy-email');
  if (footerCopyEmail) {
    footerCopyEmail.addEventListener('click', function () {
      var href = footerCopyEmail.getAttribute('href') || '';
      var emailToCopy = href.replace(/^mailto:/i, '').split('?')[0].trim();
      if (!emailToCopy) return;

      var showCopiedFeedback = function () {
        var originalText = footerCopyEmail.getAttribute('data-tooltip') || 'Copy Email';
        footerCopyEmail.setAttribute('data-tooltip', 'Copied!');
        if (hasGSAP) {
          gsap.to(footerCopyEmail, {
            boxShadow: '0 0 30px rgba(255,0,85, 0.8)',
            borderColor: 'rgba(255,0,85, 1)',
            duration: 0.2,
            yoyo: true,
            repeat: 1
          });
        }
        setTimeout(function () {
          footerCopyEmail.setAttribute('data-tooltip', originalText);
        }, 2000);
      };

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(emailToCopy).then(showCopiedFeedback).catch(function () {});
      }
    });
  }

  // "Start a Project" CTA click handler (works even if GSAP fails)
  var bigCtaBtn = document.querySelector('.cta-big-btn');
  if (bigCtaBtn) {
    bigCtaBtn.addEventListener('click', function () {
      scrollToTarget('#contact');
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // LIVE TIME & DATE (minute-aligned timer — 60× fewer DOM mutations)
  // ══════════════════════════════════════════════════════════════════════════
  var timeEl = document.getElementById('live-time');
  var dateEl = document.getElementById('live-date');
  var clockTimer = null;
  var lastTimeStr = '';
  var lastDateStr = '';

  function updateTimeAndDate() {
    if (!timeEl || !dateEl) return;
    var now = new Date();

    var hours = now.getHours();
    var minutes = String(now.getMinutes()).padStart(2, '0');
    var ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12;
    var nextTimeStr = hours + ':' + minutes + ' ' + ampm;

    if (nextTimeStr !== lastTimeStr) {
      lastTimeStr = nextTimeStr;
      timeEl.textContent = nextTimeStr;
    }

    var nextDateStr = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    if (nextDateStr !== lastDateStr) {
      lastDateStr = nextDateStr;
      dateEl.textContent = nextDateStr;
    }

    clearTimeout(clockTimer);
    var msUntilNextMinute = (60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 50;
    clockTimer = setTimeout(updateTimeAndDate, Math.max(1000, msUntilNextMinute));
  }

  if (timeEl && dateEl) {
    updateTimeAndDate();
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) clearTimeout(clockTimer);
      else updateTimeAndDate();
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // INTERACTIVE "HELLO!" -> "HELLOOOOOOOO!" GREETING ANIMATION
  // ══════════════════════════════════════════════════════════════════════════
  (function initHelloGreeting() {
    var greeting = document.getElementById('hello-greeting');
    if (!greeting) return;

    var wave = greeting.querySelector('.hello-wave');
    var word = greeting.querySelector('.hello-word');
    var extraOs = greeting.querySelectorAll('.hello-extra-o');
    var bang = greeting.querySelector('.hello-bang');
    if (!extraOs.length || !hasGSAP) return;

    var sampleO = greeting.querySelector('.hello-o-core');
    var getSafeOWidth = function () {
      var natural = sampleO ? sampleO.getBoundingClientRect().width : 10;
      if (natural <= 0) natural = 10;
      // On narrow phones, cap expanded width so it never overlaps the top-right clock
      var topRight = document.querySelector('.top-right-info');
      if (topRight) {
        var gRect = greeting.getBoundingClientRect();
        var trRect = topRight.getBoundingClientRect();
        var available = trRect.left - gRect.right - 14;
        if (available > 0 && available < natural * extraOs.length) {
          return Math.max(0, available / extraOs.length);
        }
      }
      return natural;
    };

    var isExpanded = false;
    var tapResetTimer = null;

    var expandHello = function () {
      if (isExpanded) return;
      var targetW = getSafeOWidth();
      if (targetW < 2) return;
      isExpanded = true;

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

    var collapseHello = function () {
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
      greeting.addEventListener('pointerenter', function (e) {
        if (e.pointerType === 'mouse' || e.pointerType === 'pen') expandHello();
      }, { passive: true });
      greeting.addEventListener('pointerleave', function (e) {
        if (e.pointerType === 'mouse' || e.pointerType === 'pen') collapseHello();
      }, { passive: true });
    }

    // Hybrid mouse / touch / keyboard activation (detail === 0 for keyboard/screen reader)
    var lastActivationPointer = '';
    greeting.addEventListener('pointerdown', function (e) {
      lastActivationPointer = e.pointerType;
    }, { passive: true });
    greeting.addEventListener('click', function (e) {
      var mouseHoverClick = e.detail !== 0 && hasFinePointer &&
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
    document.querySelectorAll('.hero-social-link').forEach(function (link) {
      if (hasFinePointer) {
        link.addEventListener('mouseenter', function () {
          gsap.to(link, { scale: 1.18, duration: 0.28, ease: 'back.out(2)', overwrite: 'auto' });
        }, { passive: true });
        link.addEventListener('mouseleave', function () {
          gsap.to(link, { scale: 1, duration: 0.35, ease: 'elastic.out(1, 0.5)', overwrite: 'auto' });
        }, { passive: true });
      }
      link.addEventListener('touchstart', function () {
        gsap.to(link, { scale: 1.14, duration: 0.16, ease: 'power2.out', overwrite: 'auto' });
      }, { passive: true });
      link.addEventListener('touchend', function () {
        gsap.to(link, { scale: 1, duration: 0.3, ease: 'elastic.out(1, 0.5)', overwrite: 'auto' });
      }, { passive: true });
    });
  })();

  // ══════════════════════════════════════════════════════════════════════════
  // INTERACTIVE LETTER-BY-LETTER HERO NAME ANIMATION
  // ══════════════════════════════════════════════════════════════════════════
  (function initInteractiveHeroName() {
    var heroSection = document.getElementById('hero');
    var heroTitle = document.querySelector('.hero-title');
    var firstEl = document.getElementById('title-first');
    var surnameEl = document.getElementById('title-last');
    if (!heroTitle || (!firstEl && !surnameEl)) return;

    var letterColors = [
      '#0071e3', '#5e5ce6', '#ff3b30', '#00a896', '#ff9500',
      '#af52de', '#0a84ff', '#e83e8c', '#20c997',
      '#6610f2', '#fd7e14', '#17a2b8', '#e63946', '#4361ee',
      '#2ec4b6', '#ff595e'
    ];
    var baseColor = '#111111';
    var letters = [];

    var splitGraphemes = function (text, lang) {
      if (typeof Intl !== 'undefined' && Intl.Segmenter) {
        try {
          var seg = new Intl.Segmenter(lang || 'en', { granularity: 'grapheme' });
          return Array.from(seg.segment(text), function (s) { return s.segment; });
        } catch (_) {}
      }
      // Group combining marks, joiners and Devanagari conjuncts without Segmenter.
      var clusters = [];
      var joinNext = false;
      var cps = Array.from(text);
      for (var i = 0; i < cps.length; i++) {
        var cp = cps[i];
        var mark = /[\u0300-\u036f\u0900-\u0903\u093a-\u094f\u0951-\u0957\u0962-\u0963\ufe00-\ufe0f]/.test(cp);
        if (clusters.length && (mark || joinNext || cp === '\u200d' || cp === '\u200c')) {
          clusters[clusters.length - 1] += cp;
        } else {
          clusters.push(cp);
        }
        joinNext = cp === '\u094d' || cp === '\u200d';
      }
      return clusters;
    };

    var buildLineSpans = function (line, text, lang, startIdx) {
      var frag = document.createDocumentFragment();
      var created = [];
      splitGraphemes(text, lang).forEach(function (ch, i) {
        var idx = startIdx + i;
        var span = document.createElement('span');
        span.className = 'hero-letter';
        span.setAttribute('aria-hidden', 'true');
        span.dataset.letterIndex = String(idx);
        span.dataset.accent = letterColors[idx % letterColors.length];
        span.textContent = ch;
        span.addEventListener('pointerenter', function (e) {
          if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
            applyLetterWave(idx);
          }
        }, { passive: true });
        frag.appendChild(span);
        created.push(span);
      });
      line.textContent = '';
      line.appendChild(frag);
      return created;
    };

    var firstLetters = [];
    if (firstEl) {
      firstLetters = buildLineSpans(firstEl, firstEl.textContent.trim(), 'en', 0);
      var speakerBtn = document.getElementById('sound-toggle');
      var lastFirstLetter = firstLetters[firstLetters.length - 1];
      if (speakerBtn && lastFirstLetter) {
        // Hide just the decorative glyph, never the interactive speaker child.
        var anchorWrap = document.createElement('span');
        anchorWrap.className = 'hero-letter-anchor';
        lastFirstLetter.parentNode.insertBefore(anchorWrap, lastFirstLetter);
        anchorWrap.appendChild(lastFirstLetter);
        anchorWrap.appendChild(speakerBtn);
      }
    }

    var surnameLetters = [];
    if (surnameEl) {
      surnameEl.dataset.lang = 'en';
      surnameLetters = buildLineSpans(surnameEl, surnameEl.textContent.trim(), 'en', firstLetters.length);
    }
    letters = firstLetters.concat(surnameLetters);
    if (!letters.length) return;

    var activeIndex = -1;

    function applyLetterWave(targetIndex) {
      if (targetIndex === activeIndex) return;
      activeIndex = targetIndex;

      letters.forEach(function (letter, idx) {
        var dist = Math.abs(idx - targetIndex);
        var accent = letter.dataset.accent;
        var color = baseColor;
        var y = 0;
        var scale = 1;
        var duration = 0.45;
        var ease = 'power2.out';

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
        } else if (dist === 2) {
          y = prefersReducedMotion ? 0 : -1.5;
          scale = prefersReducedMotion ? 1 : 1.006;
          duration = 0.38;
        }

        if (hasGSAP) {
          gsap.to(letter, { color: color, y: y, scale: scale, duration: duration, ease: ease, overwrite: 'auto' });
        } else {
          letter.style.color = color;
          letter.style.transform = 'translateY(' + y + 'px) scale(' + scale + ')';
        }
      });
    }

    function resetAllLetters() {
      if (activeIndex === -1) return;
      activeIndex = -1;

      letters.forEach(function (letter) {
        if (hasGSAP) {
          gsap.to(letter, { color: baseColor, y: 0, scale: 1, duration: 0.5, ease: 'power3.out', overwrite: 'auto' });
        } else {
          letter.style.color = baseColor;
          letter.style.transform = '';
        }
      });
    }

    function getLetterIndexAtPoint(clientX, clientY) {
      var hit = document.elementFromPoint(clientX, clientY);
      var el = hit && !hit.closest('button') ? hit.closest('.hero-letter') : null;
      if (el) {
        return parseInt(el.dataset.letterIndex, 10);
      }
      return -1;
    }

    // Multilingual surname switcher: pauses cleanly when #hero is off-screen or tab hidden
    if (surnameEl && hasGSAP && !prefersReducedMotion) {
      var surnameSequence = [
        { text: 'Mahobia', lang: 'en' },
        { text: 'महोबिया', lang: 'hi' },
        { text: '마호비아', lang: 'ko' },
        { text: 'マホビア', lang: 'ja' }
      ];
      var seqIndex = 0;
      var isSwitching = false;
      var heroInView = true;
      var pendingCall = null;

      var scheduleNext = function () {
        if (pendingCall) pendingCall.kill();
        pendingCall = gsap.delayedCall(1.8, cycleSurname);
      };

      var cycleSurname = function () {
        if (document.hidden || !heroInView || isSwitching) {
          scheduleNext();
          return;
        }
        isSwitching = true;

        var nextIndex = (seqIndex + 1) % surnameSequence.length;
        var nextItem = surnameSequence[nextIndex];
        var bf = getPerfSettings().blurScale;
        var outVars = {
          opacity: 0,
          duration: 0.72,
          ease: 'sine.inOut',
          overwrite: 'auto',
          onComplete: function () {
            seqIndex = nextIndex;
            activeIndex = -1;
            surnameEl.dataset.lang = nextItem.lang;
            surnameEl.setAttribute('lang', nextItem.lang);
            surnameLetters = buildLineSpans(surnameEl, nextItem.text, nextItem.lang, firstLetters.length);
            letters = firstLetters.concat(surnameLetters);

            var fromVars = { opacity: 0 };
            var toVars = {
              opacity: 1,
              duration: 0.72,
              ease: 'sine.inOut',
              onComplete: function () {
                isSwitching = false;
                scheduleNext();
              }
            };
            if (bf > 0) {
              fromVars.filter = 'blur(' + Math.round(6 * bf) + 'px)';
              toVars.filter = 'blur(0px)';
            } else {
              fromVars.y = 6;
              toVars.y = 0;
            }
            gsap.fromTo(surnameLetters, fromVars, toVars);
          }
        };
        if (bf > 0) outVars.filter = 'blur(' + Math.round(6 * bf) + 'px)';
        else outVars.y = -6;

        gsap.to(surnameLetters, outVars);
      };

      if (heroSection) {
        observeEl(heroSection, function (vis) { heroInView = vis; }, { rootMargin: '80px 0px' });
      }
      scheduleNext();
    }

    var heroMove = frameLatest(function (e) {
      if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
        var idx = getLetterIndexAtPoint(e.clientX, e.clientY);
        if (idx >= 0) applyLetterWave(idx);
      }
    });

    heroTitle.addEventListener('pointermove', heroMove, { passive: true });
    heroTitle.addEventListener('pointerleave', function () {
      heroMove.cancel();
      resetAllLetters();
    }, { passive: true });

    // Touch support: drag or tap across letters with frameLatest & multi-touch guard
    heroTitle.addEventListener('touchstart', function (e) {
      var touch = e.touches[0];
      if (!touch) return;
      var idx = getLetterIndexAtPoint(touch.clientX, touch.clientY);
      if (idx >= 0) applyLetterWave(idx);
    }, { passive: true });

    var heroTouchMove = frameLatest(function (e) {
      var touch = e.touches[0];
      if (!touch) return;
      var idx = getLetterIndexAtPoint(touch.clientX, touch.clientY);
      if (idx >= 0) applyLetterWave(idx);
      else resetAllLetters();
    });
    heroTitle.addEventListener('touchmove', heroTouchMove, { passive: true });

    heroTitle.addEventListener('touchend', function (e) {
      if (e.targetTouches.length) return;
      heroTouchMove.cancel();
      setTimeout(resetAllLetters, 260);
    }, { passive: true });

    heroTitle.addEventListener('touchcancel', function () {
      heroTouchMove.cancel();
      resetAllLetters();
    }, { passive: true });
  })();

  // ══════════════════════════════════════════════════════════════════════════
  // NAME PRONUNCIATION (WEB SPEECH SYNTHESIS API)
  // ══════════════════════════════════════════════════════════════════════════
  var soundToggle = document.getElementById('sound-toggle');
  if (soundToggle) {
    var synth = ('speechSynthesis' in window) ? window.speechSynthesis : null;
    var isSpeaking = false;
    var safetyTimer = null;
    var cachedVoices = [];

    var setSpeakingUI = function (speaking) {
      isSpeaking = speaking;
      soundToggle.classList.toggle('playing', speaking);
      soundToggle.setAttribute('aria-pressed', String(speaking));
      soundToggle.setAttribute(
        'aria-label',
        speaking ? 'Pronouncing Priyanshu Mahobia' : 'Pronounce Priyanshu Mahobia'
      );
    };

    var stopSpeakingReset = function () {
      clearTimeout(safetyTimer);
      safetyTimer = null;
      setSpeakingUI(false);
    };

    var loadVoices = function () {
      if (!synth) return [];
      cachedVoices = synth.getVoices() || [];
      return cachedVoices;
    };

    var pickPreferredVoice = function () {
      var voices = cachedVoices.length ? cachedVoices : loadVoices();
      if (!voices.length) return null;

      var indianEnglish = voices.filter(function (v) {
        return /^en[-_]in$/i.test(v.lang) ||
          /\b(india|indian|neerja|prabhat|rishi|veena|ravi|heera)\b/i.test(v.name);
      });
      if (indianEnglish.length) {
        var naturalIn = indianEnglish.find(function (v) {
          return /natural|neural|google|microsoft|rishi|veena|neerja/i.test(v.name);
        });
        return naturalIn || indianEnglish[0];
      }

      var anyEnglish = voices.find(function (v) { return /^en([-_]|$)/i.test(v.lang); });
      return anyEnglish || voices[0];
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

      soundToggle.addEventListener('click', function () {
        if (isSpeaking || synth.speaking || synth.pending) return;

        var utterance = new SpeechSynthesisUtterance('Priyanshu Mahobia');
        utterance.lang = 'en-IN';
        utterance.rate = 0.92;
        utterance.pitch = 1.0;
        utterance.volume = 1.0;

        var preferredVoice = pickPreferredVoice();
        if (preferredVoice) {
          try { utterance.voice = preferredVoice; } catch (_) {}
          if (preferredVoice.lang) utterance.lang = preferredVoice.lang;
        }

        utterance.onstart = function () { setSpeakingUI(true); };
        utterance.onend = stopSpeakingReset;
        utterance.onerror = function (err) {
          console.warn('Speech synthesis error:', err);
          stopSpeakingReset();
        };

        setSpeakingUI(true);
        safetyTimer = setTimeout(function () {
          try { synth.cancel(); } catch (_) {}
          stopSpeakingReset();
        }, 6000);

        try {
          synth.speak(utterance);
        } catch (err) {
          console.warn('Speech synthesis failed to start:', err);
          stopSpeakingReset();
        }
      });

      window.addEventListener('pagehide', function () {
        try { synth.cancel(); } catch (_) {}
        stopSpeakingReset();
      });
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // CLOSING TWO-ROW SEAMLESS REVERSING MARQUEE
  // Keeps continuous marquee phase while skipping style writes when off-screen
  // ══════════════════════════════════════════════════════════════════════════
  (function initClosingMarquee() {
    var marqueeSection = document.querySelector('.closing-marquee');
    var row1 = document.getElementById('marquee-row-1');
    var row2 = document.getElementById('marquee-row-2');
    if (!marqueeSection || !row1 || !row2 || !hasGSAP || prefersReducedMotion) return;

    var wrapHalf = gsap.utils.wrap(-50, 0);
    var baseSpeed = 1.76;
    var state = { velocity: 1 };
    var pos1 = 0;
    var pos2 = -50;
    var targetDir = 1;
    var reverseCall = null;
    var marqueeVisible = false;

    var setRow1 = gsap.quickSetter(row1, 'xPercent');
    var setRow2 = gsap.quickSetter(row2, 'xPercent');
    setRow1(pos1);
    setRow2(pos2);

    observeEl(marqueeSection, function (vis) {
      marqueeVisible = vis;
      if (marqueeVisible) {
        setRow1(pos1);
        setRow2(pos2);
      }
    }, { rootMargin: '200px 0px' });

    var scheduleReverse = function () {
      if (reverseCall) reverseCall.kill();
      reverseCall = gsap.delayedCall(10.0, function () {
        targetDir *= -1;
        gsap.to(state, {
          velocity: targetDir,
          duration: 1.4,
          ease: 'sine.inOut',
          onComplete: scheduleReverse
        });
      });
    };

    gsap.ticker.add(function (_, deltaTime) {
      if (document.hidden) return;
      var dt = Math.min(deltaTime / 1000, 0.05);
      var step = baseSpeed * state.velocity * dt;
      pos1 = wrapHalf(pos1 - step);
      pos2 = wrapHalf(pos2 + step);

      if (marqueeVisible) {
        setRow1(pos1);
        setRow2(pos2);
      }
    });

    scheduleReverse();
  })();
})();
