import fs from 'node:fs';
import {
  getPublicSettings,
  getPage,
  getServicePages,
  getBlockGroup,
  getFaqs,
  getOpenings,
  getOpening,
} from './content.js';
import { bootstrapPayload } from './bootstrap.js';
import { getBlogPage, getBlogPost } from '../routes/blog.js';
import { livePosts } from '../content/blog.js';

const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

const STATIC_PAGES = {
  '/services': {
    title: 'Our Services | The Nine Energy',
    description:
      'Electricity, data, airtime, TV, education, insurance, cooking gas and fuel delivery in one app.',
  },
  '/faqs': {
    title: 'FAQs | The Nine Energy',
    description:
      'Answers to common questions about wallets, payments, tokens, deliveries and security.',
  },
  '/developers': {
    title: 'Reseller API | The Nine Energy',
    description:
      'Sell airtime, data, electricity and TV from your own website or app with the Nine Energy reseller API.',
  },
  '/careers': {
    title: 'Careers | The Nine Energy',
    description:
      'Join The Nine Energy and help millions of Nigerians pay for power, data and fuel with ease. See our open roles.',
  },
  '/blog': {
    title: 'Blog | The Nine Energy',
    description:
      'News, tips and updates from The Nine Energy: saving on electricity, data and airtime, new features and offers.',
  },
  '/reviews': {
    title: 'Customer reviews | The Nine Energy',
    description:
      'What customers say about paying for electricity, data, airtime and TV with The Nine Energy.',
  },
  '/contact': {
    title: 'Contact Us | The Nine Energy',
    description:
      'Talk to The Nine Energy support team by chat, phone, email or WhatsApp. We are here 24/7.',
  },
};

const CMS_ROUTES = {
  '/about': 'about',
  '/terms': 'terms',
  '/privacy': 'privacy',
  '/refund-policy': 'refund-policy',
  '/delete-account': 'delete-account',
  '/gold-stars-terms': 'gold-stars-terms',
};

/** JSON safe to embed inside a <script type="application/json"> data block. */
export function safeJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Data the SPA needs for its first render of a public route, embedded in the HTML so the page
 * paints without waiting for API round trips. Keys match the client's TanStack Query keys.
 */
export async function initialDataFor(db, path) {
  if (/^\/(app|admin|dev|vendor)(\/|$)/.test(path)) return null;
  const data = {
    bootstrap: bootstrapPayload(await getPublicSettings(db)),
    'blocks:landing': await getBlockGroup(db, 'landing'),
    'blocks:footer': await getBlockGroup(db, 'footer'),
    'service-pages': await getServicePages(db),
  };
  const cms = CMS_ROUTES[path];
  if (cms) {
    const page = await getPage(db, cms);
    if (page) data[`page:${cms}`] = page;
  }
  if (path === '/faqs') data.faqs = await getFaqs(db);
  if (path === '/careers') data.careers = { items: await getOpenings(db) };
  if (path === '/blog') data['blog:1:all'] = await getBlogPage(db, { page: 1 });
  const post = /^\/blog\/([a-z0-9-]{1,120})$/.exec(path);
  if (post) {
    const found = await getBlogPost(db, post[1]);
    if (found) data[`blog-post:${post[1]}`] = found;
  }
  const job = /^\/careers\/([a-z0-9-]{1,120})$/.exec(path);
  if (job) {
    const opening = await getOpening(db, job[1]);
    if (opening) data[`career:${job[1]}`] = opening;
  }
  return data;
}

/** Absolute public base URL (no trailing slash). */
export function baseUrl(appUrl) {
  return String(appUrl || '').replace(/\/+$/, '');
}

/** Resolve SEO meta for a client route from settings + CMS. */
export async function resolveMeta(db, pathname) {
  const settings = await getPublicSettings(db);
  const seo = settings['site.seo'] || {};
  const meta = {
    title: seo.title || 'The Nine Energy',
    description: seo.description || '',
    image: seo.ogImage || '/brand/icon-512.png',
    robots: 'index,follow',
  };
  const path = pathname.replace(/\/+$/, '') || '/';

  if (path === '/') {
    // Preload the active hero image (largest contentful paint on the landing page).
    const hero = (await getBlockGroup(db, 'landing')).hero;
    const img = hero?.images?.[hero?.style === 'B' ? 'B' : 'A'];
    if (img?.src) meta.preloadImage = img.src;
  }

  if (
    path.startsWith('/app') ||
    path.startsWith('/admin') ||
    path.startsWith('/dev') ||
    path.startsWith('/vendor')
  ) {
    meta.robots = 'noindex,nofollow';
    meta.title = 'The Nine Energy';
  } else if (STATIC_PAGES[path]) {
    Object.assign(meta, STATIC_PAGES[path]);
  } else if (CMS_ROUTES[path]) {
    const page = await getPage(db, CMS_ROUTES[path]);
    if (page) {
      meta.title = page.seoTitle || `${page.title} | The Nine Energy`;
      meta.description = page.seoDescription || meta.description;
      if (page.ogImage) meta.image = page.ogImage;
    }
  } else if (path.startsWith('/careers/')) {
    const slug = path.slice('/careers/'.length);
    const opening = /^[a-z0-9-]{1,120}$/.test(slug) ? await getOpening(db, slug) : null;
    if (opening) {
      meta.title = `${opening.title} | Careers | The Nine Energy`;
      meta.description = opening.summary;
    }
  } else if (path.startsWith('/blog/')) {
    const post = await getBlogPost(db, path.slice('/blog/'.length));
    if (post) {
      meta.title = `${post.title} | The Nine Energy blog`;
      meta.description = post.excerpt;
      if (post.cover) meta.image = post.cover.fallback;
      meta.type = 'article';
    }
  } else if (path.startsWith('/services/')) {
    const slug = path.slice('/services/'.length);
    const svc = (await getServicePages(db)).find((s) => s.slug === slug);
    if (svc) {
      meta.title = `${svc.title} | The Nine Energy`;
      meta.description = svc.summary;
    }
  }
  return { ...meta, path, initialData: await initialDataFor(db, path) };
}

/** Load index.html (re-read on change) and return a renderer that injects per-route meta. */
/** schema.org markup for the home page: who we are and where to search. Absolute URLs only. */
export function structuredData(base) {
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: 'The Nine Energy',
      url: `${base}/`,
      logo: `${base}/brand/icon-512.png`,
      slogan: 'Oil • Gas • Electricity',
      areaServed: { '@type': 'Country', name: 'Nigeria' },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'The Nine Energy',
      url: `${base}/`,
      inLanguage: 'en-NG',
    },
  ];
}

export function createHtmlRenderer(indexHtmlPath, { appUrl }) {
  const base = baseUrl(appUrl);
  let template = '';
  let mtime = 0;
  // Re-read when the build changes (asset hashes) without a restart.
  const load = () => {
    const m = fs.statSync(indexHtmlPath).mtimeMs;
    if (m !== mtime) {
      template = fs.readFileSync(indexHtmlPath, 'utf8');
      mtime = m;
    }
    return template;
  };

  /** `inject`: admin-added scripts for this page (Stage 9), placed in <head> and before </body>. */
  return function render(meta, inject = {}) {
    const template = load();
    const url = `${base}${meta.path === '/' ? '/' : meta.path}`;
    const image = /^https?:/.test(meta.image) ? meta.image : `${base}${meta.image}`;
    const head = [
      `<title>${esc(meta.title)}</title>`,
      `<meta name="description" content="${esc(meta.description)}" />`,
      `<meta name="robots" content="${esc(meta.robots)}" />`,
      `<link rel="canonical" href="${esc(url)}" />`,
      `<meta property="og:type" content="${meta.type || 'website'}" />`,
      `<meta property="og:site_name" content="The Nine Energy" />`,
      `<meta property="og:title" content="${esc(meta.title)}" />`,
      `<meta property="og:description" content="${esc(meta.description)}" />`,
      `<meta property="og:url" content="${esc(url)}" />`,
      `<meta property="og:image" content="${esc(image)}" />`,
      `<meta name="twitter:card" content="summary_large_image" />`,
      meta.preloadImage
        ? `<link rel="preload" as="image" href="${esc(meta.preloadImage)}" fetchpriority="high" />`
        : '',
      meta.path === '/'
        ? `<script type="application/ld+json">${safeJson(structuredData(base))}</script>`
        : '',
    ]
      .filter(Boolean)
      .join('\n    ');
    const data = meta.initialData
      ? `<script id="__NINE_DATA__" type="application/json">${safeJson(meta.initialData)}</script>`
      : '';
    let html = template
      .replace(/<!--seo:start-->[\s\S]*?<!--seo:end-->/, head)
      .replace('<!--data-->', data);
    // Functions as replacements, so `$` in pasted code is never read as a pattern.
    if (inject.head) html = html.replace('</head>', () => `${inject.head}\n  </head>`);
    if (inject.body) {
      const at = html.lastIndexOf('</body>');
      html = `${html.slice(0, at)}${inject.body}\n  ${html.slice(at)}`;
    }
    return html;
  };
}

/** sitemap.xml for public, indexable routes. */
export async function buildSitemap(db, appUrl) {
  const base = baseUrl(appUrl);
  const services = await getServicePages(db);
  const paths = [
    '/',
    '/services',
    ...services.map((s) => `/services/${s.slug}`),
    '/about',
    '/faqs',
    '/blog',
    ...(await livePosts(db).orderBy('published_at', 'desc').limit(5000).select('slug')).map(
      (p) => `/blog/${p.slug}`,
    ),
    '/careers',
    '/reviews',
    ...(await getOpenings(db)).map((o) => `/careers/${o.slug}`),
    '/contact',
    '/developers',
    '/terms',
    '/privacy',
    '/refund-policy',
    '/delete-account',
    '/gold-stars-terms',
  ];
  const urls = paths
    .map(
      (p) =>
        `  <url><loc>${esc(base + p)}</loc><changefreq>weekly</changefreq><priority>${p === '/' ? '1.0' : '0.7'}</priority></url>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export function buildRobots(appUrl) {
  const base = baseUrl(appUrl);
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /app',
    'Disallow: /admin',
    'Disallow: /api/',
    'Disallow: /dev',
    '',
    `Sitemap: ${base}/sitemap.xml`,
    '',
  ].join('\n');
}
