import JSZip from 'jszip';
import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';

export interface ParsedChapter {
  id: string;
  title: string;
  content: string;
}

export interface ParsedEpubMeta {
  title: string;
  author: string;
  publisher: string;
  description: string;
  language: string;
  isbn: string;
  coverPath: string | null;
  chapters: ParsedChapter[];
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n)))
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTextFromHtml(html: string): string {
  // Convert <p> and <br> to newlines, strip other tags
  const text = html
    .replace(/<head[\s\S]*?<\/head>/gi, '')
    .replace(/<title[\s\S]*?<\/title>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n')
    .replace(/<\/div>\s*<div[^>]*>/gi, '\n')
    .replace(/<\/h[1-6]>/gi, '\n')
    .replace(/<h[1-6][^>]*>/gi, '\n')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n)))
    .replace(/[ \t]+/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text;
}

function extractTag(xml: string, tag: string): string {
  const match = xml.match(new RegExp(`<[^>]*${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return match ? stripHtml(match[1]) : '';
}

interface TocEntry {
  title: string;
  fullPath: string;
  anchor: string | null;
}

function resolveZipPath(baseDir: string, href: string): string {
  return path.posix.normalize(path.posix.join(baseDir, href));
}

// Read the navigation document (EPUB2 NCX or EPUB3 nav) into flat TOC entries.
// Each navPoint/<a> pairs a label with a content src, so nesting flattens naturally.
async function loadTocEntries(
  zip: JSZip,
  opfContent: string,
  opfDir: string,
  manifestMap: Map<string, string>,
  navHref: string | null,
): Promise<TocEntry[]> {
  let tocHref: string | null = null;
  const spineAttrs = opfContent.match(/<spine\b([^>]*)>/i)?.[1] ?? '';
  const tocId = spineAttrs.match(/\btoc\s*=\s*"([^"]+)"/)?.[1];
  if (tocId) tocHref = manifestMap.get(tocId) ?? null;
  if (!tocHref) tocHref = navHref;
  if (!tocHref) return [];

  const tocPath = resolveZipPath(opfDir, tocHref);
  const tocContent = await zip.file(tocPath)?.async('string');
  if (!tocContent) return [];
  const tocDir = path.posix.dirname(tocPath);

  const raw: { title: string; src: string }[] = [];
  if (/<navMap/i.test(tocContent)) {
    const re = /<navLabel[^>]*>\s*<text[^>]*>([\s\S]*?)<\/text>\s*<\/navLabel>\s*<content\s+([^>]*?)\/?>/gi;
    let m;
    while ((m = re.exec(tocContent)) !== null) {
      const src = m[2].match(/\bsrc\s*=\s*"([^"]+)"/)?.[1];
      if (src) raw.push({ title: stripHtml(m[1]), src });
    }
  } else {
    const navBlock =
      tocContent.match(/<nav\b[^>]*epub:type="toc"[^>]*>([\s\S]*?)<\/nav>/i)?.[1] ??
      tocContent.match(/<nav\b[^>]*>([\s\S]*?)<\/nav>/i)?.[1];
    if (navBlock) {
      const re = /<a\s+([^>]*)>([\s\S]*?)<\/a>/gi;
      let m;
      while ((m = re.exec(navBlock)) !== null) {
        const href = m[1].match(/\bhref\s*=\s*"([^"]+)"/)?.[1];
        if (href) raw.push({ title: stripHtml(m[2]), src: href });
      }
    }
  }

  const entries: TocEntry[] = [];
  for (const { title, src } of raw) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(src);
    } catch {
      decoded = src;
    }
    const hashIdx = decoded.indexOf('#');
    const filePart = hashIdx >= 0 ? decoded.slice(0, hashIdx) : decoded;
    const anchor = hashIdx >= 0 && hashIdx < decoded.length - 1 ? decoded.slice(hashIdx + 1) : null;
    if (!filePart) continue;
    entries.push({ title: title.trim(), fullPath: resolveZipPath(tocDir, filePart), anchor });
  }
  return entries;
}

function findAnchorPos(xhtml: string, anchor: string): number {
  const escaped = anchor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = xhtml.match(new RegExp(`\\b(?:id|name)\\s*=\\s*"${escaped}"`));
  if (!m || m.index === undefined) return -1;
  return xhtml.lastIndexOf('<', m.index);
}

interface SplitPart {
  title: string;
  content: string;
  anchor: string | null;
}

// Split one spine file at TOC anchor positions. Returns null when no anchor
// matches, so the caller falls back to whole-file extraction.
function splitByTocAnchors(xhtml: string, entries: TocEntry[]): SplitPart[] | null {
  const located = entries
    .map((entry) => ({ entry, pos: entry.anchor ? findAnchorPos(xhtml, entry.anchor) : 0 }))
    .filter((x) => x.pos >= 0)
    .sort((a, b) => a.pos - b.pos);
  if (located.length === 0) return null;

  const parts: SplitPart[] = [];

  const firstPos = located[0].pos;
  if (firstPos > 0) {
    const prefix = xhtml.slice(0, firstPos);
    // An in-book TOC page links to the anchors themselves; real front matter does not
    const isTocPage = located.some(({ entry }) => entry.anchor && prefix.includes(`#${entry.anchor}"`));
    if (!isTocPage) {
      const content = extractTextFromHtml(prefix);
      if (content.trim()) parts.push({ title: '', content, anchor: null });
    }
  }

  for (let i = 0; i < located.length; i++) {
    const { entry, pos } = located[i];
    const end = i + 1 < located.length ? located[i + 1].pos : xhtml.length;
    const content = extractTextFromHtml(xhtml.slice(pos, end));
    if (!content.trim()) continue;
    parts.push({ title: entry.title, content, anchor: entry.anchor });
  }

  return parts.length > 0 ? parts : null;
}

export async function parseEpub(filePath: string, format: string, originalName?: string): Promise<ParsedEpubMeta> {
  if (format === 'txt') {
    return parseTxt(filePath, originalName);
  }

  const data = fs.readFileSync(filePath);
  const zip = await JSZip.loadAsync(data);

  // Read container.xml to find content.opf
  const containerXml = await zip.file('META-INF/container.xml')?.async('string');
  if (!containerXml) throw new Error('Invalid EPUB: missing container.xml');

  const opfMatch = containerXml.match(/full-path="([^"]+\.opf)"/);
  if (!opfMatch) throw new Error('Invalid EPUB: missing content.opf');

  const opfPath = opfMatch[1];
  const opfDir = path.dirname(opfPath);
  const opfContent = await zip.file(opfPath)?.async('string');
  if (!opfContent) throw new Error('Invalid EPUB: cannot read content.opf');

  // Extract metadata
  const meta: ParsedEpubMeta = {
    title: extractTag(opfContent, 'dc:title'),
    author: extractTag(opfContent, 'dc:creator'),
    publisher: extractTag(opfContent, 'dc:publisher'),
    description: extractTag(opfContent, 'dc:description'),
    language: extractTag(opfContent, 'dc:language') || 'zh-CN',
    isbn: extractTag(opfContent, 'dc:identifier'),
    coverPath: null,
    chapters: [],
  };

  // Build manifest map — attribute order varies between EPUB producers
  const manifestMap = new Map<string, string>();
  let coverHref: string | null = null;
  let navHref: string | null = null;
  const itemRegex = /<item\s+([^>]*?)\/?>/g;
  let itemMatch;
  while ((itemMatch = itemRegex.exec(opfContent)) !== null) {
    const attrs = itemMatch[1];
    const id = attrs.match(/\bid="([^"]+)"/)?.[1];
    const href = attrs.match(/\bhref="([^"]+)"/)?.[1];
    if (!id || !href) continue;
    manifestMap.set(id, href);
    if (/\bproperties="[^"]*cover-image[^"]*"/.test(attrs)) coverHref = href;
    if (/\bproperties="[^"]*\bnav\b[^"]*"/.test(attrs)) navHref = href;
  }

  // EPUB 2 cover: <meta name="cover" content="<manifest id>"/>
  if (!coverHref) {
    const coverMeta = opfContent.match(/<meta[^>]*name="cover"[^>]*content="([^"]+)"/);
    if (coverMeta) {
      const ref = coverMeta[1];
      coverHref = manifestMap.get(ref) ?? (ref.includes('.') ? ref : null);
    }
  }

  if (coverHref) {
    const coverFullPath = opfDir ? `${opfDir}/${coverHref}` : coverHref;
    const coverFile = zip.file(coverFullPath);
    if (coverFile) {
      const coverDir = path.resolve(process.cwd(), 'uploads/covers');
      fs.mkdirSync(coverDir, { recursive: true });
      const coverFileName = `${uuidv4()}.jpg`;
      const coverData = await coverFile.async('nodebuffer');
      fs.writeFileSync(path.join(coverDir, coverFileName), coverData);
      meta.coverPath = path.join(coverDir, coverFileName);
    }
  }

  // Parse spine order (skip non-linear items like cover)
  const spineItems: string[] = [];
  const spineRegex = /<itemref\s+([^>]+)>/g;
  let spineMatch;
  while ((spineMatch = spineRegex.exec(opfContent)) !== null) {
    const attrs = spineMatch[1];
    // Skip items with linear="no" (e.g., cover pages)
    if (attrs.includes('linear="no"')) continue;
    const idrefMatch = attrs.match(/idref="([^"]+)"/);
    if (idrefMatch) spineItems.push(idrefMatch[1]);
  }

  // Load TOC entries and group them by spine file
  const tocEntries = await loadTocEntries(zip, opfContent, opfDir, manifestMap, navHref);
  const entriesByFile = new Map<string, TocEntry[]>();
  for (const entry of tocEntries) {
    const list = entriesByFile.get(entry.fullPath) ?? [];
    list.push(entry);
    entriesByFile.set(entry.fullPath, list);
  }

  // Extract chapters in spine order
  for (const idref of spineItems) {
    const href = manifestMap.get(idref);
    if (!href) continue;

    const fullPath = opfDir ? `${opfDir}/${href}` : href;
    const file = zip.file(fullPath);
    if (!file) continue;

    const xhtml = await file.async('string');

    // A spine file may hold many chapters; split it at the TOC anchor positions
    const fileEntries = entriesByFile.get(fullPath);
    if (fileEntries && fileEntries.length > 0) {
      const parts = splitByTocAnchors(xhtml, fileEntries);
      if (parts) {
        for (const part of parts) {
          let title = part.title;
          if (!title) title = (part.content.split('\n').find((line) => line.trim()) ?? '').trim().slice(0, 50);
          if (!title) title = path.basename(href, path.extname(href));
          meta.chapters.push({
            id: part.anchor ? `${idref}#${part.anchor}` : idref,
            title,
            content: part.content,
          });
        }
        continue;
      }
    }

    const content = extractTextFromHtml(xhtml);
    if (!content.trim()) continue;

    // Try <h1>-<h6>, then <title>, then first non-empty content line
    const titleMatch = xhtml.match(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i);
    const headTitleMatch = xhtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    let title = titleMatch ? stripHtml(titleMatch[1]) : '';
    if (!title && headTitleMatch) title = stripHtml(headTitleMatch[1]);
    if (!title) title = (content.split('\n').find((line) => line.trim()) ?? '').trim().slice(0, 50);
    if (!title) title = path.basename(href, path.extname(href));

    meta.chapters.push({
      id: idref,
      title,
      content,
    });
  }

  return meta;
}

async function parseTxt(filePath: string, originalName?: string): Promise<ParsedEpubMeta> {
  const buffer = fs.readFileSync(filePath);

  let text: string;
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    text = decoder.decode(buffer);
  } catch {
    try {
      const gbkDecoder = new TextDecoder('gbk');
      text = gbkDecoder.decode(buffer);
    } catch {
      text = buffer.toString('utf-8');
    }
  }

  // Clean text
  text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  // Use original filename or fall back to stored filename
  const baseName = originalName || path.basename(filePath, path.extname(filePath));

  return {
    title: baseName,
    author: '佚名',
    publisher: '',
    description: '',
    language: 'zh-CN',
    isbn: '',
    coverPath: null,
    chapters: [{
      id: 'chapter-1',
      title: baseName,
      content: text.trim(),
    }],
  };
}
