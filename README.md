# Priyanshu Mahobia — 3D Interactive Developer Portfolio

A light-themed, motion-rich developer portfolio built with vanilla **HTML5**, **CSS3**, and **JavaScript**, enhanced with **GSAP + ScrollTrigger**, **Lenis** smooth scrolling, **Three.js** WebGL visuals, and an **EmailJS**-powered contact form.

> **Live Demo:** Not configured yet. Deploy the static files to Vercel, Netlify, or GitHub Pages to publish a live URL (see [Deployment](#deployment)).

---

## Features

- **Interactive Hero Experience**
  - Letter-by-letter hover and touch wave animation across `Priyanshu Mahobia` with harmonized accent colors.
  - Built-in name pronunciation button powered by the browser **Web Speech Synthesis API** (prioritizes natural `en-IN` voices with graceful fallbacks).
  - Rotating circular SVG text badge, faded `PM` monogram background, live local clock & date, and floating bottom pill navigation.
- **3D WebGL Visuals**
  - Persistent wireframe liquid-wave terrain background reacting to vertical scroll (`webgl.js`).
  - Interactive fractal-noise GLSL shader backdrop behind the Tech Stack section responding to pointer movement (`tech-webgl.js`).
- **The Arsenal (Tech Stack)**
  - 13 floating glassmorphic technology orbs (`HTML5`, `JavaScript`, `React`, `Tailwind CSS`, `Node.js`, `Express.js`, `PHP`, `MySQL`, `MongoDB`, `Git`, `GitHub`, `Figma`, `GSAP`) with desktop 3D tilt and a pinned Z-axis fly-through animation.
- **Selected Works**
  - GSAP ScrollTrigger-pinned horizontal scrolling showcase for project cards (`E-Commerce Platform`, `Creative Agency`, `WebGL Data Viz`).
- **Freelance Universe**
  - Entry gate, scroll-scrubbed identity reveal, 4 pinned stacked capability cards (`Web Development`, `UI/UX Design`, `Full Stack Apps`, `Interactive Experiences`), and an asymmetric sticky-anchor process timeline (`01 Discovery` → `04 Delivery`).
- **Experience Journey**
  - Vertical timeline with pulsing dot indicators and alternating directional scroll reveals.
- **Contact Form & Footer**
  - Glassmorphic contact form integrated with **EmailJS** (client-side validation, loading state, duplicate-submission protection, toast feedback, admin notification, and visitor auto-reply).
  - Footer with click-to-copy email action and social links.
- **Accessibility & Performance**
  - Respects `prefers-reduced-motion` across CSS animations, Lenis, hero letter interactions, and WebGL loops.
  - Pauses off-screen shader rendering via `IntersectionObserver` and pauses animation loops when the tab is hidden (`visibilitychange`).
  - Disables the custom cursor on touch/coarse-pointer devices and switches pinned desktop sections to natural scrolling layouts on mobile viewports.

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Core** | HTML5, CSS3, Vanilla JavaScript (ES6+) |
| **Animation & Scroll** | [GSAP](https://greensock.com/gsap/) `3.12.5`, ScrollTrigger `3.12.5`, [Lenis](https://github.com/darkroomengineering/lenis) `1.0.45` |
| **3D / WebGL** | [Three.js](https://threejs.org/) `r134` (wireframe plane + custom GLSL `ShaderMaterial`) |
| **Email Service** | [EmailJS](https://www.emailjs.com/) (`emailjs-com@3`) |
| **Browser APIs** | Web Speech Synthesis API, Clipboard API, IntersectionObserver |
| **Typography** | Google Fonts (`Inter`, `Outfit`, `Space Grotesk`) |

*All third-party libraries are loaded via CDN in `index.html`; no build step or package manager is required.*

---

## Core Integrations

### GSAP & ScrollTrigger (`main.js`)
- Registers `ScrollTrigger` and drives Lenis through a single unified `gsap.ticker` loop (`lagSmoothing(0)`).
- Powers hero scroll split animations, about text reveals, pinned Tech Stack Z-axis fly-through, horizontal scrolling in Selected Works, stacked capability card transitions, process step activation, timeline reveals, and contact form entrance animations.
- Uses `gsap.matchMedia()` so desktop-pinned sequences cleanly revert on smaller viewports and short screens.

### Lenis (`main.js`)
- Provides smooth vertical scrolling synchronized with `ScrollTrigger.update`.
- Powers smooth anchor navigation (`#about`, `#projects`, `#contact`) and the **Start a Project** CTA button.
- Automatically skipped when `prefers-reduced-motion: reduce` is enabled or if the CDN fails to load, falling back to native scrolling.

### Three.js (`webgl.js` & `tech-webgl.js`)
- **`webgl.js`**: Renders a fixed-position wireframe `PlaneGeometry` with sinusoidal vertex displacement reacting to scroll position.
- **`tech-webgl.js`**: Renders a full-bleed orthographic custom GLSL fragment shader with animated organic noise and subtle pointer distortion. Automatically pauses when scrolled out of view.

### EmailJS (`index.html`)
- Loads `emailjs-com@3` from jsDelivr and initializes it inside an inline IIFE at the bottom of `index.html`.
- Validates `name`, `email` (format check), and `message` (rejects whitespace-only input).
- Protects against duplicate submissions (`isSubmitting` flag + disabled submit button with `aria-busy`).
- Sends the **admin notification** first, then sends the **visitor auto-reply**, preventing duplicate admin emails if the auto-reply fails.
- Displays accessible toast notifications (`role="status"` / `role="alert"`).

To use your own EmailJS account, update these four variables in `index.html`:

```js
var EMAILJS_PUBLIC_KEY = "YOUR_PUBLIC_KEY";
var EMAILJS_SERVICE_ID = "YOUR_SERVICE_ID";
var EMAILJS_ADMIN_TEMPLATE_ID = "YOUR_ADMIN_TEMPLATE_ID";
var EMAILJS_AUTOREPLY_TEMPLATE_ID = "YOUR_AUTOREPLY_TEMPLATE_ID";
```

---

## Project Structure

```text
3D-Portfolio/
├── index.html       # Page markup, CDN scripts, inline SVG favicon, and EmailJS integration
├── style.css        # Light-theme variables, layout, animations, and responsive breakpoints
├── main.js          # Lenis, GSAP/ScrollTrigger, cursor, magnetic UI, hero letters, and speech synthesis
├── webgl.js         # Fixed Three.js wireframe liquid-wave background scene
├── tech-webgl.js    # Custom GLSL shader background for the Tech Stack section
└── README.md        # Project documentation
```

---

## Installation & Local Setup

No `npm install` or build process is required.

1. **Clone the repository**
   ```bash
   git clone https://github.com/Priyanshu-codex/3D-Portfolio.git
   cd 3D-Portfolio
   ```

2. **Serve the folder locally** (recommended so Web Speech, Clipboard, and CDN scripts behave consistently):

   - **Using VS Code:** Install the *Live Server* extension, right-click `index.html`, and choose **Open with Live Server**.
   - **Using Python:**
     ```bash
     python -m http.server 5500
     ```
   - **Using Node.js (`npx`):**
     ```bash
     npx serve .
     ```

3. **Open in your browser**
   Visit the local address printed by your server (for example `http://localhost:5500` or `http://localhost:3000`).

---

## Deployment

Because this is a pure static site (`index.html`, CSS, and JS), you can deploy it directly with no build command:

- **GitHub Pages**
  1. Push the repository to GitHub.
  2. Go to **Settings → Pages**.
  3. Under **Build and deployment**, select **Deploy from a branch**, choose `main` and `/ (root)`, then click **Save**.
- **Vercel**
  1. Import `Priyanshu-codex/3D-Portfolio` in the Vercel dashboard.
  2. Set **Framework Preset** to `Other` and leave the build command and output directory empty (root).
  3. Click **Deploy**.
- **Netlify**
  1. Connect the repository (or drag and drop the project folder into Netlify Drop).
  2. Leave the build command blank and set the publish directory to `.`.

> **Note:** After deploying to a custom domain, make sure your EmailJS dashboard allows requests from your production domain (if domain restrictions are enabled).

---

## Author

**Priyanshu Mahobia**

- **GitHub:** [@Priyanshu-codex](https://github.com/priyanshu-codex)
- **LinkedIn:** [Priyanshu Mahobia](https://www.linkedin.com/in/priyanshu-mahobia-b71b85309/)
- **Twitter / X:** [@PriyanshuM30952](https://x.com/PriyanshuM30952)
- **Email:** [priyanshumahobia22@gmail.com](mailto:priyanshumahobia22@gmail.com)
