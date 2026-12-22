#!/usr/bin/env node
/**
 * Load every sitemap URL from the local production build in Chromium at
 * phone and desktop widths, then fail on low-contrast text, blank-looking
 * boxes, broken images, and sideways overflow.
 *
 * Third-party requests are aborted so analytics, chat, and Cloudflare checks
 * cannot make the run flaky. Contrast is measured against screenshot pixels
 * of the real background, including gradients and photographs.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const SITEMAP = path.join(DIST, 'sitemap.xml');
const WIDTHS = [
  { width: 390, height: 844, name: '390px' },
  { width: 1280, height: 800, name: '1280px' }
];
const PORT = Number(process.env.VISUAL_CHECK_PORT || 4179);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const SCREENSHOT_DIR = process.env.VISUAL_CHECK_SCREENSHOTS || '';
const ONLY = process.env.VISUAL_CHECK_ONLY
  ? process.env.VISUAL_CHECK_ONLY.split(',').map(s => s.trim()).filter(Boolean)
  : null;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
};

function parseSitemap(xml) {
  return [...xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/g)].map(match => match[1].trim());
}

function localPath(url) {
  const parsed = new URL(url);
  return parsed.pathname || '/';
}

function pageLabel(url) {
  const pathname = localPath(url);
  return pathname === '/' ? '/' : pathname;
}

function startStaticServer() {
  const server = http.createServer((req, res) => {
    try {
      const requestUrl = new URL(req.url || '/', ORIGIN);
      let relative = decodeURIComponent(requestUrl.pathname);
      if (relative.endsWith('/')) relative += 'index.html';
      const filePath = path.normalize(path.join(DIST, relative));
      if (!filePath.startsWith(DIST)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      let resolved = filePath;
      if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
        resolved = path.join(resolved, 'index.html');
      }
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(resolved).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(resolved).pipe(res);
    } catch (error) {
      res.writeHead(500);
      res.end(String(error));
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

function waitForServer() {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      const req = http.get(ORIGIN + '/', res => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - started > 10000) reject(new Error('Local server did not start'));
        else setTimeout(tick, 50);
      });
    };
    tick();
  });
}

async function launchBrowser() {
  try {
    return await chromium.launch({ headless: true });
  } catch (error) {
    if (fs.existsSync('/usr/bin/google-chrome')) {
      return await chromium.launch({
        headless: true,
        executablePath: '/usr/bin/google-chrome'
      });
    }
    throw error;
  }
}

function cssPathHelper() {
  return `
    function visualCheckSelector(el) {
      if (!el || el.nodeType !== 1) return '';
      const parts = [];
      let node = el;
      while (node && node.nodeType === 1 && parts.length < 5) {
        let part = node.tagName.toLowerCase();
        if (node.id) {
          part += '#' + CSS.escape(node.id);
          parts.unshift(part);
          break;
        }
        const classes = [...node.classList].slice(0, 3);
        if (classes.length) part += '.' + classes.map(c => CSS.escape(c)).join('.');
        const parent = node.parentElement;
        if (parent) {
          const same = [...parent.children].filter(child => child.tagName === node.tagName);
          if (same.length > 1) part += ':nth-of-type(' + (same.indexOf(node) + 1) + ')';
        }
        parts.unshift(part);
        node = parent;
      }
      return parts.join(' > ');
    }
  `;
}

async function preparePage(page) {
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url.startsWith(ORIGIN) || url.startsWith('data:') || url.startsWith('blob:')) {
      return route.continue();
    }
    return route.abort();
  });
}

async function loadPage(page, url) {
  const target = ORIGIN + localPath(url);
  const response = await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 30000 });
  if (!response || !response.ok()) {
    throw new Error(`failed to load ${target} (${response ? response.status() : 'no response'})`);
  }
  await page.addStyleTag({ content: 'html { scroll-behavior: auto !important; }' });
  await page.waitForFunction(() => document.fonts ? document.fonts.status === 'loaded' : true, { timeout: 10000 }).catch(() => {});
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const viewport = page.viewportSize();
  for (let y = 0; y < height; y += Math.round(viewport.height * 0.8)) {
    await page.evaluate(scrollY => window.scrollTo(0, scrollY), y);
    await page.waitForFunction(expected => Math.abs(window.scrollY - expected) < 2, y, { timeout: 2000 }).catch(() => {});
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForFunction(() => window.scrollY < 2, { timeout: 2000 }).catch(() => {});
  await page.waitForFunction(() => [...document.images].every(img => img.complete), { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(80);
}

async function collectIssues(page) {
  return page.evaluate(async ({ selectorHelper }) => {
    eval(selectorHelper);

    const parseColor = value => {
      if (!value || value === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
      const m = value.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const parts = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
      return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
    };

    const luminance = ({ r, g, b }) => {
      const channel = v => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };

    const contrastRatio = (a, b) => {
      const L1 = luminance(a);
      const L2 = luminance(b);
      return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    };

    const blend = (fg, bg) => ({
      r: fg.r * fg.a + bg.r * (1 - fg.a),
      g: fg.g * fg.a + bg.g * (1 - fg.a),
      b: fg.b * fg.a + bg.b * (1 - fg.a),
      a: 1
    });

    const ancestorOpacity = el => {
      let opacity = 1;
      let node = el;
      while (node && node.nodeType === 1) {
        opacity *= Number.parseFloat(getComputedStyle(node).opacity);
        node = node.parentElement;
      }
      return opacity;
    };

    const isInvisible = el => {
      if (!el || el.nodeType !== 1) return true;
      if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(el.tagName)) return true;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return true;
      if (el.closest('[hidden], [aria-hidden="true"], .ahb-honeypot, .calc-sr-only, .skip-link')) return true;
      const closed = el.closest('details:not([open])');
      if (closed && !el.closest('summary')) return true;
      return false;
    };

    const isLargeText = style => {
      const size = Number.parseFloat(style.fontSize);
      const weight = Number.parseInt(style.fontWeight, 10) || 400;
      return size >= 24 || (size >= 18.66 && weight >= 700);
    };

    const textItems = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const text = node.textContent.replace(/\s+/g, ' ').trim();
      if (!text) continue;
      const el = node.parentElement;
      if (!el || isInvisible(el)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = [...range.getClientRects()].filter(rect => rect.width >= 2 && rect.height >= 2);
      if (!rects.length) continue;
      const style = getComputedStyle(el);
      const color = parseColor(style.color);
      if (!color) continue;
      const opacity = ancestorOpacity(el);
      if (opacity < 0.05) continue;
      const checkId = String(textItems.length);
      textItems.push({
        el,
        checkId,
        text: text.slice(0, 80),
        selector: visualCheckSelector(el),
        color: { ...color, a: color.a * opacity },
        large: isLargeText(style),
        rects: rects.map(rect => ({
          left: rect.left + window.scrollX,
          top: rect.top + window.scrollY,
          right: rect.right + window.scrollX,
          bottom: rect.bottom + window.scrollY,
          width: rect.width,
          height: rect.height
        }))
      });
    }

    const broken = [...document.images]
      .filter(img => {
        const style = getComputedStyle(img);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        if (img.closest('.ahb-honeypot')) return false;
        const src = img.currentSrc || img.getAttribute('src') || '';
        if (!src || src.startsWith('data:')) return false;
        return img.complete && img.naturalWidth === 0;
      })
      .map(img => ({
        selector: visualCheckSelector(img),
        src: img.getAttribute('src') || img.currentSrc
      }));

    const doc = document.documentElement;
    const overflowX = Math.max(doc.scrollWidth, document.body.scrollWidth) - doc.clientWidth;
    const overflowing = overflowX > 1
      ? [...document.querySelectorAll('body *')]
        .filter(el => {
          const style = getComputedStyle(el);
          if (style.position === 'fixed' || style.position === 'sticky') return false;
          if (el.closest('.skip-link, .ahb-honeypot')) return false;
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && (rect.right > window.innerWidth + 2 || rect.left < -2);
        })
        .slice(0, 6)
        .map(el => visualCheckSelector(el))
      : [];

    window.__ahbVisualText = textItems;
    return { textItems: textItems.map(({ el, ...rest }) => rest), broken, overflowX, overflowing };
  }, { selectorHelper: cssPathHelper() });
}

async function sampleBackgrounds(page, textItems) {
  await page.addStyleTag({
    content: `
      html.visual-check-hide-text, html.visual-check-hide-text * {
        color: transparent !important;
        -webkit-text-fill-color: transparent !important;
        text-shadow: none !important;
        caret-color: transparent !important;
      }
    `
  });
  await page.evaluate(() => document.documentElement.classList.add('visual-check-hide-text'));

  const viewport = page.viewportSize();
  const pageHeight = await page.evaluate(() => document.documentElement.scrollHeight);
  const samples = textItems.map(() => []);

  for (let y = 0; y < pageHeight; y += Math.round(viewport.height * 0.75)) {
    await page.evaluate(scrollY => window.scrollTo(0, scrollY), y);
    await page.waitForFunction(expected => Math.abs(window.scrollY - expected) < 2, y, { timeout: 2000 }).catch(() => {});
    const scrollY = await page.evaluate(() => window.scrollY);
    const png = await page.screenshot({ type: 'png', animations: 'disabled' });
    const dataUrl = 'data:image/png;base64,' + png.toString('base64');

    const slice = await page.evaluate(async ({ dataUrl, textItems, scrollY, viewport }) => {
      const image = new Image();
      image.src = dataUrl;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(image, 0, 0);
      const scaleX = image.width / viewport.width;
      const scaleY = image.height / viewport.height;

      const pixel = (x, y) => {
        const px = Math.min(image.width - 1, Math.max(0, Math.round(x * scaleX)));
        const py = Math.min(image.height - 1, Math.max(0, Math.round(y * scaleY)));
        const data = ctx.getImageData(px, py, 1, 1).data;
        return { r: data[0], g: data[1], b: data[2] };
      };

      const occluded = (x, y, el) => {
        const top = document.elementFromPoint(x, y);
        if (!top) return true;
        if (el.contains(top) || top.contains(el)) return false;
        return true;
      };

      return textItems.map((item, index) => {
        const stored = (window.__ahbVisualText || [])[item.checkId];
        const el = stored && stored.el;
        const points = [];
        for (const rect of item.rects) {
          const viewTop = rect.top - scrollY;
          const viewBottom = rect.bottom - scrollY;
          if (viewBottom < 2 || viewTop > viewport.height - 2) continue;
          const insetX = Math.min(3, rect.width / 4);
          const insetY = Math.min(2, rect.height / 4);
          const left = rect.left + insetX;
          const right = rect.right - insetX;
          const top = viewTop + insetY;
          const bottom = viewBottom - insetY;
          if (right - left < 1 || bottom - top < 1) continue;
          const stepsX = Math.max(2, Math.min(8, Math.round((right - left) / 8)));
          const stepsY = Math.max(1, Math.min(4, Math.round((bottom - top) / 6)));
          for (let iy = 0; iy <= stepsY; iy++) {
            for (let ix = 0; ix <= stepsX; ix++) {
              const x = left + ((right - left) * ix) / stepsX;
              const y = top + ((bottom - top) * iy) / stepsY;
              if (x < 1 || y < 1 || x > viewport.width - 2 || y > viewport.height - 2) continue;
              if (el && occluded(x, y, el)) continue;
              points.push(pixel(x, y));
            }
          }
        }
        return { index, points };
      });
    }, { dataUrl, textItems, scrollY, viewport });

    for (const entry of slice) samples[entry.index].push(...entry.points);
  }

  await page.evaluate(() => {
    document.documentElement.classList.remove('visual-check-hide-text');
    delete window.__ahbVisualText;
    window.scrollTo(0, 0);
  });

  return samples;
}

function analyzeContrast(textItems, samples) {
  const issues = [];
  const parse = color => color;

  const luminance = ({ r, g, b }) => {
    const channel = v => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };
  const contrastRatio = (a, b) => {
    const L1 = luminance(a);
    const L2 = luminance(b);
    return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
  };
  const blend = (fg, bg) => ({
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a)
  });

  textItems.forEach((item, index) => {
    const points = samples[index];
    if (!points.length) return;
    const required = item.large ? 3 : 4.5;
    let worst = Infinity;
    let worstBg = points[0];
    const ratios = [];
    for (const bg of points) {
      const fg = item.color.a < 1 ? blend(item.color, bg) : item.color;
      const ratio = contrastRatio(fg, bg);
      ratios.push(ratio);
      if (ratio < worst) {
        worst = ratio;
        worstBg = bg;
      }
    }
    ratios.sort((a, b) => a - b);
    // Use a low percentile so a single stray pixel does not fail a readable gradient,
    // while still catching text that is unreadable across the glyphs.
    const percentile = ratios[Math.min(ratios.length - 1, Math.floor(ratios.length * 0.15))];
    const blank = percentile < 1.5;
    if (percentile + 0.01 < required) {
      const bg = `rgb(${worstBg.r}, ${worstBg.g}, ${worstBg.b})`;
      const fg = `rgba(${Math.round(item.color.r)}, ${Math.round(item.color.g)}, ${Math.round(item.color.b)}, ${item.color.a.toFixed(2)})`;
      if (blank) {
        issues.push({
          kind: 'blank-box',
          message: `${item.selector} looks blank: text "${item.text}" is effectively invisible against its background (contrast ${percentile.toFixed(2)}, ${fg} on ${bg})`
        });
      } else {
        issues.push({
          kind: 'contrast',
          message: `${item.selector} has too little contrast: "${item.text}" is ${percentile.toFixed(2)} (needs ${required}, ${fg} on ${bg})`
        });
      }
    }
  });
  return issues;
}

async function maybeScreenshot(page, url, widthName, suffix) {
  if (!SCREENSHOT_DIR) return;
  const wanted = [
    '/sell-a-house-that-needs-repairs-nc/',
    '/blog/sell-house-with-code-violations-nc/'
  ];
  if (!wanted.includes(localPath(url))) return;
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const slug = localPath(url).replace(/^\//, '').replace(/\/$/, '').replace(/\//g, '_') || 'home';
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, `${suffix}-${slug}-${widthName}.png`),
    animations: 'disabled'
  });
}

async function checkPage(browser, url, viewport) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 1,
    isMobile: viewport.width < 800,
    hasTouch: viewport.width < 800
  });
  const page = await context.newPage();
  await preparePage(page);
  const issues = [];
  try {
    await loadPage(page, url);
    await maybeScreenshot(page, url, viewport.name, process.env.VISUAL_CHECK_SHOT_PREFIX || 'page');
    const collected = await collectIssues(page);
    for (const image of collected.broken) {
      issues.push({
        kind: 'broken-image',
        message: `${image.selector} is a broken image (${image.src})`
      });
    }
    if (collected.overflowX > 1) {
      const extras = collected.overflowing.length ? ` (${collected.overflowing.join(', ')})` : '';
      issues.push({
        kind: 'overflow',
        message: `page overflows sideways by ${Math.round(collected.overflowX)}px${extras}`
      });
    }
    const samples = await sampleBackgrounds(page, collected.textItems);
    issues.push(...analyzeContrast(collected.textItems, samples));
  } catch (error) {
    issues.push({ kind: 'load', message: error.message });
  } finally {
    await context.close();
  }
  return issues;
}

async function main() {
  if (!fs.existsSync(SITEMAP)) {
    console.error('dist/sitemap.xml is missing. Run `sh build.sh` first.');
    process.exit(1);
  }
  let urls = parseSitemap(fs.readFileSync(SITEMAP, 'utf8'));
  if (ONLY) {
    urls = urls.filter(url => ONLY.some(part => localPath(url).includes(part)));
  }
  if (!urls.length) {
    console.error('No sitemap URLs to check.');
    process.exit(1);
  }

  const server = await startStaticServer();
  await waitForServer();
  const browser = await launchBrowser();
  const failures = [];
  let checked = 0;

  try {
    for (const viewport of WIDTHS) {
      for (const url of urls) {
        const label = `${pageLabel(url)} @ ${viewport.name}`;
        process.stdout.write(`Checking ${label}...\n`);
        const issues = await checkPage(browser, url, viewport);
        checked += 1;
        if (issues.length) {
          failures.push({ label, issues });
          for (const issue of issues) console.error(`  FAIL ${label}: ${issue.message}`);
        }
      }
    }
  } finally {
    await browser.close();
    server.close();
  }

  if (failures.length) {
    console.error(`\nVisual check failed on ${failures.length} page/width combination(s) out of ${checked}.`);
    process.exit(1);
  }
  console.log(`\nVisual check passed for ${checked} page/width combination(s).`);
}

await main();
