const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SITE_URL = "https://kitelearn.in";
const CURRICULUM_FILE = path.join(ROOT, "data/curriculum.json");
const OUTPUT_FILE = path.join(ROOT, "sitemap.xml");

function slugify(value) {
  return value.toLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function xmlEscape(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

// Use the page file's modification date. Do not stamp every URL with the
// generation date, which would falsely imply that every page changed.
function fileLastModified(file) {
  return fs.statSync(file).mtime.toISOString().slice(0, 10);
}

const urls = [];
const seen = new Set();

function addPage(loc, file, priority) {
  if (seen.has(loc)) throw new Error(`Duplicate sitemap URL: ${loc}`);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    throw new Error(`Missing public page: ${file}`);
  }
  seen.add(loc);
  urls.push({ loc, lastmod: fileLastModified(file), priority });
}

function addDirectoryPages(directoryName, priority) {
  const directory = path.join(ROOT, directoryName);
  if (!fs.existsSync(directory) || !fs.statSync(directory).isDirectory()) {
    throw new Error(`Missing public directory: ${directory}`);
  }

  // Include the section landing page and every immediate child page.
  addPage(`${SITE_URL}/${directoryName}/`, path.join(directory, "index.html"), priority);
  const children = fs.readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort();

  for (const slug of children) {
    addPage(`${SITE_URL}/${directoryName}/${slug}/`,
      path.join(directory, slug, "index.html"), priority);
  }
}

const curriculum = JSON.parse(fs.readFileSync(CURRICULUM_FILE, "utf8"));
if (!Array.isArray(curriculum)) throw new Error("Expected data/curriculum.json to contain an array");

// Core public pages.
addPage(`${SITE_URL}/`, path.join(ROOT, "index.html"), "1.0");
addPage(`${SITE_URL}/learn/`, path.join(ROOT, "learn", "index.html"), "0.9");
addPage(`${SITE_URL}/calculators/`, path.join(ROOT, "calculators", "index.html"), "0.9");
addPage(`${SITE_URL}/about.html`, path.join(ROOT, "about.html"), "0.6");
addPage(`${SITE_URL}/privacy.html`, path.join(ROOT, "privacy.html"), "0.3");
addPage(`${SITE_URL}/terms.html`, path.join(ROOT, "terms.html"), "0.3");

// Lessons are derived from the curriculum, preserving the existing URL scheme.
for (const module of curriculum) {
  for (const lesson of module.lessons || []) {
    const slug = slugify(lesson.title);
    if (!slug) throw new Error(`Invalid lesson slug for: ${lesson.title}`);
    addPage(`${SITE_URL}/learn/${slug}/`,
      path.join(ROOT, "learn", slug, "index.html"), "0.8");
  }
}

// Calculator pages retain the existing explicit catalogue.
const calculatorSlugs = ["sip", "lumpsum", "cagr", "compound-interest", "xirr", "swp", "inflation", "fd", "rd", "ppf", "retirement", "emi", "brokerage", "stock-average", "dividend", "stock-returns", "risk-reward", "position-sizing"];
for (const slug of calculatorSlugs) {
  const pageSlug = `${slug}-calculator`;
  addPage(`${SITE_URL}/calculators/${pageSlug}/`,
    path.join(ROOT, "calculators", pageSlug, "index.html"), "0.8");
}

// Include the complete glossary and reference catalogues automatically.
addDirectoryPages("glossary", "0.7");
addDirectoryPages("references", "0.7");

const body = urls.map(item => `  <url>\n    <loc>${xmlEscape(item.loc)}</loc>\n    <lastmod>${item.lastmod}</lastmod>\n    <priority>${item.priority}</priority>\n  </url>`).join("\n");
const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
fs.writeFileSync(OUTPUT_FILE, xml, "utf8");
console.log(`Sitemap generated: ${urls.length} canonical URLs`);
console.log(OUTPUT_FILE);
