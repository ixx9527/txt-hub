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
  const itemRegex = /<item\s+([^>]*?)\/?>/g;
  let itemMatch;
  while ((itemMatch = itemRegex.exec(opfContent)) !== null) {
    const attrs = itemMatch[1];
    const id = attrs.match(/\bid="([^"]+)"/)?.[1];
    const href = attrs.match(/\bhref="([^"]+)"/)?.[1];
    if (!id || !href) continue;
    manifestMap.set(id, href);
    if (/\bproperties="[^"]*cover-image[^"]*"/.test(attrs)) coverHref = href;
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

  // Extract chapters in spine order
  for (const idref of spineItems) {
    const href = manifestMap.get(idref);
    if (!href) continue;

    const fullPath = opfDir ? `${opfDir}/${href}` : href;
    const file = zip.file(fullPath);
    if (!file) continue;

    const xhtml = await file.async('string');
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
