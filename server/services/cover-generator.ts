import sharp from 'sharp';

interface CoverTheme {
  id: string;
  stops: [number, string][];
  accent: string;
  grain: number;
  pattern?: 'lines' | 'dots' | 'circles' | 'none';
  borderAlpha: number;
}

const THEMES: CoverTheme[] = [
  {
    id: 'midnight', stops: [[0, '#1e3a5f'], [0.5, '#162d4a'], [1, '#0a1628']],
    accent: 'rgba(180, 200, 240, 0.5)', grain: 0.03, pattern: 'lines', borderAlpha: 0.15,
  },
  {
    id: 'ember', stops: [[0, '#3d1c00'], [0.4, '#2a1200'], [1, '#0d0800']],
    accent: 'rgba(255, 170, 60, 0.5)', grain: 0.04, pattern: 'dots', borderAlpha: 0.12,
  },
  {
    id: 'forest', stops: [[0, '#0d3320'], [0.5, '#0a2818'], [1, '#051a0f']],
    accent: 'rgba(120, 200, 160, 0.45)', grain: 0.03, pattern: 'lines', borderAlpha: 0.12,
  },
  {
    id: 'wine', stops: [[0, '#3a1025'], [0.5, '#2a0a1a'], [1, '#150510']],
    accent: 'rgba(220, 120, 170, 0.4)', grain: 0.04, pattern: 'circles', borderAlpha: 0.12,
  },
  {
    id: 'slate', stops: [[0, '#3a4550'], [0.5, '#2c3540'], [1, '#1a222c']],
    accent: 'rgba(200, 210, 220, 0.4)', grain: 0.05, pattern: 'lines', borderAlpha: 0.1,
  },
  {
    id: 'dusk', stops: [[0, '#2d1b4e'], [0.4, '#1f1340'], [1, '#0e0a20']],
    accent: 'rgba(190, 160, 255, 0.45)', grain: 0.03, pattern: 'dots', borderAlpha: 0.12,
  },
  {
    id: 'ocean', stops: [[0, '#0a3040'], [0.5, '#082838'], [1, '#041820']],
    accent: 'rgba(100, 200, 220, 0.45)', grain: 0.03, pattern: 'circles', borderAlpha: 0.12,
  },
  {
    id: 'charcoal', stops: [[0, '#3a3a3a'], [0.5, '#282828'], [1, '#141414']],
    accent: 'rgba(220, 220, 220, 0.35)', grain: 0.06, pattern: 'none', borderAlpha: 0.1,
  },
  {
    id: 'autumn', stops: [[0, '#4a2800'], [0.4, '#3a1e00'], [1, '#1a0e00']],
    accent: 'rgba(255, 200, 80, 0.45)', grain: 0.04, pattern: 'circles', borderAlpha: 0.12,
  },
  {
    id: 'jade', stops: [[0, '#0a3a3a'], [0.5, '#083030'], [1, '#041c1c']],
    accent: 'rgba(100, 230, 200, 0.45)', grain: 0.03, pattern: 'dots', borderAlpha: 0.12,
  },
];

const W = 600;
const H = 800;

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function randomTheme(): CoverTheme {
  return THEMES[Math.floor(Math.random() * THEMES.length)];
}

function wrapTitle(text: string, fontSize: number, maxLineWidth: number): string[] {
  const charWidth = fontSize;
  const charsPerLine = Math.floor(maxLineWidth / charWidth);
  if (charsPerLine <= 0) return [text];
  const lines: string[] = [];
  for (let i = 0; i < text.length; i += charsPerLine) {
    lines.push(text.slice(i, i + charsPerLine));
  }
  return lines;
}

function buildPatternSvg(theme: CoverTheme): string {
  const accentFaint = theme.accent.replace(/[\d.]+\)$/, '0.06)');
  const accentDots = theme.accent.replace(/[\d.]+\)$/, '0.08)');
  const accentCircles = theme.accent.replace(/[\d.]+\)$/, '0.04)');

  if (theme.pattern === 'lines') {
    let lines = '';
    for (let y = 0; y < H; y += 40) {
      lines += `<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="${accentFaint}" stroke-width="0.5"/>`;
    }
    return lines;
  }
  if (theme.pattern === 'dots') {
    let dots = '';
    for (let x = 20; x < W; x += 30) {
      for (let y = 20; y < H; y += 30) {
        dots += `<circle cx="${x}" cy="${y}" r="1" fill="${accentDots}"/>`;
      }
    }
    return dots;
  }
  if (theme.pattern === 'circles') {
    let circles = '';
    for (let r = 100; r < 600; r += 80) {
      circles += `<circle cx="${W / 2}" cy="${H / 2}" r="${r}" fill="none" stroke="${accentCircles}" stroke-width="0.5"/>`;
    }
    return circles;
  }
  return '';
}

function buildCoverSvg(title: string, author: string, theme: CoverTheme): string {
  const gradId = 'grad';
  const gradientStops = theme.stops
    .map(([offset, color]) => `<stop offset="${offset * 100}%" stop-color="${color}"/>`)
    .join('');

  const titleFontSize = title.length <= 6 ? 56 : title.length <= 12 ? 44 : 36;
  const maxLineWidth = W - 120;
  const titleLines = wrapTitle(title, titleFontSize, maxLineWidth);
  const lineHeight = titleFontSize * 1.5;
  const totalTitleHeight = titleLines.length * lineHeight;
  const titleStartY = H * 0.38 - totalTitleHeight / 2 + titleFontSize * 0.35;

  const titleTextElements = titleLines
    .map((line, i) => {
      const y = titleStartY + i * lineHeight;
      return `<text x="${W / 2}" y="${y}" text-anchor="middle" fill="#ffffff"
        font-family="Noto Serif SC, Source Han Serif CN, SimSun, serif"
        font-size="${titleFontSize}" font-weight="bold">${escapeXml(line)}</text>`;
    })
    .join('');

  const dividerY = titleStartY + totalTitleHeight + 30;
  const authorY = dividerY + 50;

  const patternSvg = buildPatternSvg(theme);

  return `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="${gradId}" x1="0" y1="0" x2="0.3" y2="1">
        ${gradientStops}
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#${gradId})"/>
    ${patternSvg}
    <rect x="30" y="30" width="${W - 60}" height="${H - 60}" fill="none"
      stroke="rgba(255,255,255,${theme.borderAlpha})" stroke-width="1"/>
    <rect x="40" y="40" width="${W - 80}" height="${H - 80}" fill="none"
      stroke="rgba(255,255,255,${theme.borderAlpha})" stroke-width="1"/>
    ${titleTextElements}
    <line x1="${W / 2 - 60}" y1="${dividerY}" x2="${W / 2 + 60}" y2="${dividerY}"
      stroke="${theme.accent}" stroke-width="1"/>
    <text x="${W / 2}" y="${authorY}" text-anchor="middle" fill="rgba(255,255,255,0.75)"
      font-family="Noto Sans SC, Microsoft YaHei, sans-serif" font-size="24">${escapeXml(author)}</text>
  </svg>`;
}

export async function generateThemedCover(
  title: string,
  author: string,
  themeId?: string,
): Promise<Buffer> {
  const theme = themeId
    ? THEMES.find((t) => t.id === themeId) ?? randomTheme()
    : randomTheme();

  const svg = buildCoverSvg(title, author, theme);
  return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
}

export async function generateAICover(
  title: string,
  author: string,
  style?: string,
): Promise<Buffer> {
  const AI_SERVICE_TOKEN = process.env.AI_SERVICE_TOKEN;
  const AI_SERVICE_URL = process.env.AI_SERVICE_URL;
  if (!AI_SERVICE_TOKEN || !AI_SERVICE_URL) {
    throw new Error('AI 服务未配置');
  }

  const safeTitle = title.replace(/[{}<>\\]/g, '').trim();
  const safeAuthor = author.replace(/[{}<>\\]/g, '').trim();
  const styleHint = style ? style.replace(/[{}<>\\]/g, '').trim() : '';
  const prompt = `设计一张书籍封面，竖版构图，画面铺满不留白边。

重要：这是一张纯平面封面设计图，不是书本实物照片。画面中不能出现任何书本立体效果、书脊、书页、阴影投射、桌面、背景环境。整个图片就是一张平面封面，四边到边，没有任何留白。

【主视觉插画——画面核心】
画面中央占据约一半面积的是主视觉插画，主题是：以"${safeTitle}"为核心意象，${styleHint ? `风格为${styleHint}，` : ''}绘制一幅具有象征意义的主题插画。插画应体现书名的核心意境，构图饱满，细节精致，风格统一。

【文字排版】
- 书名"${safeTitle}"：位于封面上部约1/4区域，大号粗体衬线字体（类似思源宋体），居中排列，字间距略宽，庄重醒目，与背景形成强对比（深底白字或浅底深字）
- 作者名"${safeAuthor}"：位于封面下部约1/5区域，小号无衬线字体（类似思源黑体），居中排列，字号明显小于书名
- 书名与作者名之间用一条细横线分隔

【色彩与装饰】
- 整体色调由1个主色+1个辅助色构成，背景使用纯色或极浅渐变，全书封面颜色不超过3种
- 插画色彩与背景同色系但有明度对比
- 装饰极简：封面四周可有极细线框，书名上下可有短装饰线，总共不超过2处

【整体要求】
体系化丛书封面风格——版面结构严谨、字体层级分明、色彩克制统一。画面中央的插画是视觉焦点，文字排版围绕插画形成上下框架，整体具有强烈的系列感和辨识度。高质量印刷品质。`;

  const body = {
    model: 'qwen-image-2.0-pro',
    input: {
      messages: [{ role: 'user', content: [{ text: prompt }] }],
    },
    parameters: {
      size: '768*1024',
      n: 1,
      prompt_extend: true,
      watermark: false,
      negative_prompt: '低分辨率，低画质，模糊，变形，扭曲，文字错误，文字模糊，构图混乱，过度饱和，蜡像感，书本实物，立体书，样机，mockup，3D渲染，书脊，书页，书本阴影，桌面，背景环境，白边，留白，画框，花哨边框，过多颜色，渐变彩虹色，涂鸦风格，手写字体，杂乱排版，文字堆叠，无衬线标题字，装饰过多',
    },
  };

  const resp = await fetch(AI_SERVICE_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${AI_SERVICE_TOKEN}`,
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const text = await resp.text();
    console.error('DashScope error:', resp.status, text);
    throw new Error(`AI 服务返回错误 (${resp.status})`);
  }

  const data = (await resp.json()) as {
    output?: { choices?: Array<{ message?: { content?: Array<{ image?: string }> } }> };
  };
  const imageUrl = data.output?.choices?.[0]?.message?.content?.[0]?.image;
  if (!imageUrl) {
    throw new Error('AI 未返回图片');
  }

  const imgResp = await fetch(imageUrl);
  if (!imgResp.ok) throw new Error('图片下载失败');
  const imgBuffer = Buffer.from(await imgResp.arrayBuffer());

  return sharp(imgBuffer).resize(600, 800, { fit: 'cover' }).jpeg({ quality: 90 }).toBuffer();
}

export { THEMES };
