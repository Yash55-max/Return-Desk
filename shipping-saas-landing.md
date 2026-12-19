# Reproduce: "Shipping SaaS Web Layout" (order-tracking landing page)

Reference: https://shipping-sass-web-layout.webflow.io/
Original is a Webflow template with the tags: *animation, interaction, tab animation, scroll-into-view animation.*

> **Build target:** a pixel-close, animated, responsive landing page in **Next.js (App Router) + TypeScript + Tailwind CSS + Framer Motion**.
> **Time estimate:** 2-3 hours for a first complete version.
>
> **Important notes**
> - I could read the page's structure and copy, but not its exact colours, fonts or spacing. Section 3 gives sensible placeholder tokens. Open the live site in DevTools and eyedrop the real values into `tailwind.config.ts`.
> - The original images, logos and brand ("Halal Lab") belong to their owners, and the page says so itself. Use your own brand name and your own or free illustrations (undraw.co, Storyset, Lucide icons, simple SVGs). Do not hot-link the Webflow CDN assets.

---

## 1. Page overview (top to bottom)

| # | Section | What it contains | Key interaction |
|---|---|---|---|
| 1 | **Navbar** | Logo, dropdown menus, Login, Start Free Trial | Dropdown hover/click; mobile hamburger menu |
| 2 | **Hero** | Big headline, subtext, 2 buttons, 3 floating illustrations | Letter-by-letter headline reveal on load |
| 3 | **Logo strip** | Brand logos (6 unique, e.g. Amazon-style) | Infinite horizontal marquee |
| 4 | **Features with tabs** | "Your data-driven tracking experience" + 4 tabs | Tab switching with animated panel/graphic swap |
| 5 | **Carriers** | "We have partnered with 946 carriers" + logo cluster | Scroll-into-view reveal |
| 6 | **Analytics** | "A solution that you can measure" + chart graphic | Scroll-into-view reveal, chart draw-in |
| 7 | **Two feature rows** | "Where is my order?" and "Self-service return center" | Alternating layout, scroll reveal |
| 8 | **Support** | "You're in good hands" with 24/7 help blocks | Scroll reveal |
| 9 | **Final CTA** | "Boost customer retention..." + 2 buttons | Scroll reveal |
| 10 | **Footer** | 6 link columns, contact, copyright | None |

Headings in the original are split into **single letters** (that's why the page text reads "A b e t t e r..."). This is the scroll-into-view animation: each letter fades/slides in with a stagger. A few headings contain a **highlighted/duplicated phrase** ("track order", "tracking experience", "with 946 carriers", "measure"). It's used for a rolling or two-tone text effect.

---

## 2. Setup

```bash
npx create-next-app@latest shipping-landing --ts --tailwind --app --eslint --no-src-dir --import-alias "@/*"
cd shipping-landing
npm i framer-motion lucide-react clsx
```

Folder structure:

```
app/
  layout.tsx            # fonts, metadata
  page.tsx              # composes all sections
  globals.css
components/
  Navbar.tsx
  Hero.tsx
  LogoMarquee.tsx
  FeatureTabs.tsx
  Carriers.tsx
  Analytics.tsx
  FeatureRows.tsx
  Support.tsx
  CTA.tsx
  Footer.tsx
  ui/
    SplitText.tsx       # letter-by-letter reveal (core animation)
    Reveal.tsx          # fade/slide-up on scroll
    Button.tsx
public/
  illustrations/        # your own SVGs
  logos/
lib/
  content.ts            # all copy in one place (section 5)
```

Metadata (`app/layout.tsx`): title `Shipping SaaS Web Layout`; description *"Order tracking, branded tracking pages, shipment notifications and analytics in one platform."* Add `viewport` width=device-width and Open Graph + Twitter `summary_large_image` tags like the original.

---

## 3. Design tokens (placeholders: replace with eyedropped values)

```ts
// tailwind.config.ts (extend)
colors: {
  brand:   { DEFAULT: "#4F46E5", dark: "#3730A3", light: "#EEF2FF" }, // primary accent
  ink:     { DEFAULT: "#0F172A", soft: "#475569" },                   // text
  surface: { DEFAULT: "#FFFFFF", alt: "#F8FAFC" },                    // backgrounds
  accent:  "#F59E0B",                                                 // highlight phrase
},
fontFamily: { sans: ["Inter", "system-ui", "sans-serif"] },           // swap for the site's font
borderRadius: { xl: "14px", "2xl": "20px", pill: "999px" },
```

- Container: `max-w-[1200px] mx-auto px-5 md:px-8`
- Section spacing: `py-20 md:py-28`
- Hero H1: `text-4xl md:text-6xl lg:text-7xl font-bold tracking-tight`
- Section H2: `text-3xl md:text-5xl font-bold`
- Buttons: pill-shaped; **primary** = filled brand colour, **secondary** = outlined/ghost.

---

## 4. Core animation components

### 4.1 `ui/SplitText.tsx`: letter-by-letter reveal on scroll

```tsx
"use client";
import { motion } from "framer-motion";

type Props = { text: string; className?: string; highlight?: string; delay?: number };

export default function SplitText({ text, className = "", highlight, delay = 0 }: Props) {
  // Split into words (keeps natural wrapping) then letters (for the stagger)
  const words = text.split(" ");
  let i = 0;
  return (
    <span className={className} aria-label={text}>
      {words.map((word, w) => {
        const isHL = highlight && highlight.split(" ").includes(word);
        return (
          <span key={w} className="inline-block whitespace-nowrap mr-[0.25em]" aria-hidden>
            {[...word].map((ch) => (
              <motion.span
                key={i}
                className={`inline-block ${isHL ? "text-brand" : ""}`}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.6 }}
                transition={{ duration: 0.45, ease: "easeOut", delay: delay + i++ * 0.025 }}
              >
                {ch}
              </motion.span>
            ))}
          </span>
        );
      })}
    </span>
  );
}
```

Usage: `<h1><SplitText text="A better and flexible way to track order" highlight="track order" /></h1>`
(Splitting into words first keeps lines wrapping correctly. Plain per-letter spans would break words across lines.)

### 4.2 `ui/Reveal.tsx`: generic scroll-into-view

```tsx
"use client";
import { motion } from "framer-motion";
export default function Reveal({ children, delay = 0, className = "" }:
  { children: React.ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div className={className}
      initial={{ opacity: 0, y: 32 }} whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.25 }}
      transition={{ duration: 0.6, ease: "easeOut", delay }}>
      {children}
    </motion.div>
  );
}
```

### 4.3 Logo marquee (CSS only)

```css
/* globals.css */
@keyframes marquee { from { transform: translateX(0) } to { transform: translateX(-50%) } }
.marquee-track { display: flex; width: max-content; gap: 4rem; animation: marquee 30s linear infinite; }
.marquee:hover .marquee-track { animation-play-state: paused; }
@media (prefers-reduced-motion: reduce) { .marquee-track { animation: none; } }
```

Render the logo list **twice** inside `.marquee-track` so the loop is seamless (the original duplicates its logo set the same way). Add a left/right fade mask: `mask-image: linear-gradient(90deg, transparent, #000 10%, #000 90%, transparent)`.

### 4.4 Tab animation (`FeatureTabs.tsx`)

```tsx
"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { tabs } from "@/lib/content";

export default function FeatureTabs() {
  const [active, setActive] = useState(0);
  return (
    <div className="grid lg:grid-cols-2 gap-10 items-center">
      <div className="space-y-3">
        {tabs.map((t, i) => (
          <button key={t.title} onClick={() => setActive(i)}
            className={`w-full text-left rounded-2xl p-5 border transition
              ${i === active ? "bg-brand-light border-brand" : "border-transparent hover:bg-surface-alt"}`}>
            <h3 className="font-semibold text-lg">{t.title}</h3>
            <AnimatePresence initial={false}>
              {i === active && (
                <motion.p initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }} className="text-ink-soft overflow-hidden mt-2">
                  {t.body}
                </motion.p>
              )}
            </AnimatePresence>
          </button>
        ))}
      </div>
      <div className="relative aspect-[4/3] rounded-2xl bg-surface-alt overflow-hidden">
        <AnimatePresence mode="wait">
          <motion.img key={active} src={tabs[active].image} alt={tabs[active].title}
            className="absolute inset-0 w-full h-full object-contain p-6"
            initial={{ opacity: 0, x: 40, scale: 0.97 }} animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -40 }} transition={{ duration: 0.35 }} />
        </AnimatePresence>
      </div>
    </div>
  );
}
```

Optional: auto-advance every 5 s with `setInterval`, pausing on hover.

---

## 5. Content deck (`lib/content.ts`)

Copy is taken from the reference page. Typos in the original ("Freatures", "Intergrations", "Start Free Trail", "We brings") are corrected here. Keep or revert them as you prefer.

```ts
export const nav = {
  menus: [
    { label: "Features",       items: ["Link 1", "Link 2", "Link 3"] },
    { label: "Resources",      items: ["Link 1", "Link 2", "Link 3"] },
    { label: "Developers Tool", items: ["Link 1", "Link 2", "Link 3"] },
  ],
  links: ["Carriers", "Pricing", "Integrations"],
  login: "Login",
  cta: "Start Free Trial",
};

export const hero = {
  title: "A better and flexible way to track order",
  highlight: "track order",
  sub: "We bring all the tools you need under one roof for order tracking",
  primary: "Get Started",
  secondary: "How it Works",
};

export const tabsHeading = { title: "Your data-driven tracking experience", highlight: "tracking experience" };
export const tabs = [
  { title: "Shipment visibility",      body: "Continue engaging customers through seamless post-purchase communications.", image: "/illustrations/visibility.svg" },
  { title: "Branded tracking page",    body: "Provide the best post-purchase experience to drive customer loyalty and additional sales.", image: "/illustrations/branded.svg" },
  { title: "Shipment notifications",   body: "Continue engaging customers through seamless post-purchase communications.", image: "/illustrations/notifications.svg" },
  { title: "Analytics",                body: "Get actionable insights into your post-purchase experience and shipping performance.", image: "/illustrations/analytics.svg" },
];

export const carriers = {
  title: "We have partnered with 946 carriers",
  highlight: "with 946 carriers",
  body: "Integration made easy. We support all the major carriers like UPS, USPS, FedEx, EMS, Aramex, and more to get you started immediately.",
  cta: "View All Supported Carriers",
};

export const analytics = {
  title: "A solution that you can measure",
  highlight: "measure",
  body: "We bring all the tools you need under one roof for order tracking",
  cta: "Explore Logistics Analytics",
};

export const rows = [
  { title: "Reduce the #1 customer service request! Where is my order?",
    body: "Effortless Omni-Channel package tracking and proactive updates! Increase Customer Satisfaction and Decrease Customer Service cost.",
    cta: "Explore Logistics Analytics", image: "/illustrations/where-is-my-order.svg" },
  { title: "Reduce friction with our effortless self-service return center",
    body: "Effortless Omni-Channel package tracking and proactive updates! Increase Customer Satisfaction and Decrease Customer Service cost.",
    cta: "Explore Order Tracking", image: "/illustrations/returns.svg" },
];

export const support = {
  title: "You're in good hands",
  sub: "We're happy when our customers are happy. We pride ourselves on going above and beyond.",
  blocks: [
    { title: "Get the help you've needed, 24/7",
      body: "We work around the clock to get your shipments to the right place at the right time. Our support center is second-to-none.",
      link: "See our support center." },
    { title: "Get the help you've needed, 24/7",
      body: "Our resource library has everything you've ever wanted to know about shipping.",
      link: "Explore resource hub" },
  ],
  cta: "Explore Logistics Analytics",
};

export const finalCta = {
  title: "Boost customer retention with a branded tracking experience",
  primary: "Get Started",
  secondary: "See All Plans",
};

export const footer = {
  Product:   ["Platform Demo", "Integrations", "Support", "API Docs"],
  Features:  ["All features", "Inventory control", "Barcoding", "Manufacturing", "Selling & invoicing",
              "Purchasing & receiving", "Reporting", "Integrations & API", "Mobile"],
  Resources: ["Blog", "In the Margin", "Podcast", "Help Center", "Contact Support", "Release Notes",
              "Status", "Case Studies", "CX Research"],
  Social:    ["Twitter", "LinkedIn", "Facebook", "Dribbble"],
  Company:   ["About us", "Partner program", "Refer us"],
  Contact:   ["(000) 000-0000", "hello@yourbrand.com"],   // use your own details
  legal:     ["Sitemap", "Privacy Policy"],
};
```

---

## 6. Section build notes

**Navbar**
- Sticky, transparent to white-with-shadow after 20 px scroll.
- Desktop: logo left; centre links = *Features ▾, Carriers, Pricing, Resources ▾, Integrations, Developers Tool ▾*; right = *Login* (text) + *Start Free Trial* (filled pill).
- Dropdowns open on hover/focus, each with 3 placeholder links; close on Esc/outside click.
- Mobile (<1024 px): hamburger toggles a full-width panel; *Login* and *Start Free Trial* are shown inside it (the original repeats them for mobile).

**Hero**
- Centered text. `SplitText` H1 (with "track order" highlighted), sub-paragraph, then two buttons (primary + secondary).
- Three illustration images positioned around/below the headline with a gentle float animation (`animate={{ y: [0, -10, 0] }}`, `repeat: Infinity`, `duration: 5`, staggered per image).
- Soft gradient or light-tinted background behind the hero.

**Logo marquee**
- Row of 6 greyscale logos (use your own placeholders or simple wordmarks), repeated for the loop. Colourise on hover.

**Feature tabs**
- Centered `SplitText` H2, then `FeatureTabs` (left list, right animated graphic). Stack vertically on mobile with the graphic first.

**Carriers**
- Two-column: left = cluster of carrier logo tiles (5 images in the original, arranged like a cloud; use a CSS grid with offsets and a slow float); right = H2, paragraph, text link with arrow.

**Analytics**
- Two-column (reverse of Carriers): text left, dashboard/chart graphic right. Animate chart bars or the line with `pathLength` (Framer Motion) on scroll.

**Feature rows**
- Row 1: image right, text left. Row 2: mirrored. Each has an H2 (letter reveal), body paragraph, and a link-style CTA.
- Images are product "mockup" screens: build simple SVG/HTML mock cards (a tracking timeline, a return form) instead of copying the originals.

**Support ("You're in good hands")**
- Centered heading and sub-copy, then two cards/blocks, each with a smaller letter-reveal H4, a paragraph, and an inline link.

**Final CTA**
- Full-width coloured band (brand colour), large white heading, two buttons (white filled + outlined).

**Footer**
- Dark or light background; top row = logo + 6 columns (Product, Features, Resources, Social, Company, Contact Us); bottom row = copyright, credit line, Sitemap / Privacy Policy. On mobile, collapse to 2 columns.

---

## 7. Responsiveness

| Breakpoint | Behaviour |
|---|---|
| ≥1024 px | Full layout as above, 2-column sections |
| 768-1023 px | Nav collapses to hamburger; 2-col sections stay where space allows |
| <768 px | All sections single column; hero H1 ~36 px; tabs stack; footer 2 columns; reduce letter-stagger delay (0.015 s) |

---

## 8. Accessibility and performance

- `SplitText` sets `aria-label` on the wrapper and `aria-hidden` on the letters so screen readers read the heading once.
- Respect `prefers-reduced-motion`: disable marquee, float and letter stagger (render text immediately).
- Dropdowns and tabs must be keyboard-operable (`aria-expanded`, `role="tablist"` / `role="tab"`, arrow-key navigation).
- Use `next/image` for illustrations, set explicit width/height, and lazy-load below-the-fold images.
- Target Lighthouse: Performance ≥ 90, Accessibility ≥ 95.

---

## 9. Build order (suggested)

1. Scaffold + tokens + `lib/content.ts`
2. `SplitText`, `Reveal`, `Button`
3. Navbar + Hero
4. Logo marquee
5. Feature tabs
6. Carriers + Analytics
7. Feature rows + Support + CTA
8. Footer
9. Responsive pass, reduced-motion, accessibility
10. Replace placeholder colours/fonts with the real ones, then polish animation timing

## 10. Definition of done

- [ ] All 10 sections present in the same order as the reference
- [ ] Headlines animate letter by letter when scrolled into view (once)
- [ ] Tabs switch with animated text expansion and graphic swap
- [ ] Logo marquee loops seamlessly and pauses on hover
- [ ] Navbar dropdowns and mobile menu work, keyboard included
- [ ] No horizontal scroll at 360 px width
- [ ] Reduced-motion users see a static, fully readable page
- [ ] Colours, fonts and spacing matched to the reference by eyedropper
- [ ] Deployed (Vercel) with a shareable URL
