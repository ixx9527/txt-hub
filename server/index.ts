import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import path from 'path';
import fs from 'fs';
import { getDb } from './db.js';
import authRoutes from './routes/auth.js';
import bookRoutes from './routes/books.js';
import shelfRoutes from './routes/shelf.js';
import categoryRoutes from './routes/categories.js';
import tagRoutes from './routes/tags.js';
import readerRoutes from './routes/reader.js';
import syncRoutes from './routes/sync.js';
import readingSessionRoutes from './routes/reading-sessions.js';
import settingsRoutes from './routes/settings.js';
import convertRoutes from './routes/convert.js';

const app = express();
const PORT = 3847;

const AI_SERVICE_TOKEN = process.env.AI_SERVICE_TOKEN;
const AI_SERVICE_URL = process.env.AI_SERVICE_URL;

// Ensure directories exist
fs.mkdirSync(path.resolve(process.cwd(), 'uploads'), { recursive: true });
fs.mkdirSync(path.resolve(process.cwd(), 'data'), { recursive: true });

// --- Middleware ---
app.set('trust proxy', 1);
app.use(cors({
  origin: process.env.CORS_ORIGIN || 'https://txthub.ixx9527.xin',
}));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

// Rate limiting for auth endpoints
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { error: '请求过于频繁，请稍后再试' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Rate limiting for AI endpoints
const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 3,
  message: { error: '请求过于频繁，请稍后再试' },
  standardHeaders: true,
  legacyHeaders: false,
});
const aiHourLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 15,
  message: { error: '小时请求次数已达上限，请稍后再试' },
  standardHeaders: true,
  legacyHeaders: false,
});

let activeRequests = 0;
const MAX_CONCURRENT = 3;

// --- API Routes ---
app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/books', bookRoutes);
app.use('/api/shelf', shelfRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/tags', tagRoutes);
app.use('/api/reader', readerRoutes);
app.use('/api/sync', syncRoutes);
app.use('/api/reading-sessions', readingSessionRoutes);
app.use('/api/user', settingsRoutes);
app.use('/api/convert', convertRoutes);

// AI cover generation (existing)
app.post('/api/generate-cover', aiLimiter, aiHourLimiter, async (req, res) => {
  if (!AI_SERVICE_TOKEN || !AI_SERVICE_URL) {
    res.status(503).json({ error: 'AI 服务未配置' });
    return;
  }
  if (activeRequests >= MAX_CONCURRENT) {
    res.status(429).json({ error: '服务器繁忙，请稍后再试' });
    return;
  }

  const { title, author, style, prompt: clientPrompt } = req.body as {
    title?: string; author?: string; style?: string; prompt?: string;
  };

  if (!title || typeof title !== 'string' || title.length > 100) {
    res.status(400).json({ error: '书名不能为空且不超过100字' });
    return;
  }
  if (author && typeof author === 'string' && author.length > 100) {
    res.status(400).json({ error: '作者名不超过100字' });
    return;
  }
  if (style && typeof style === 'string' && style.length > 500) {
    res.status(400).json({ error: '风格描述不超过500字' });
    return;
  }
  if (clientPrompt && typeof clientPrompt === 'string' && clientPrompt.length > 3000) {
    res.status(400).json({ error: '提示词不超过3000字' });
    return;
  }

  const prompt = clientPrompt || buildPrompt(title, author || '佚名', style);

  activeRequests++;
  try {
    const imageUrl = await callDashScope(prompt);
    const base64 = await downloadImage(imageUrl);
    res.json({ image: base64, mimeType: 'image/png', prompt });
  } catch (err) {
    console.error('Generate cover error:', err);
    const message = err instanceof Error ? err.message : '生成失败';
    res.status(500).json({ error: message });
  } finally {
    activeRequests--;
  }
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', active: activeRequests });
});

// --- Helpers ---
function sanitizeInput(s: string): string {
  return s.replace(/[{}<>\\]/g, '').trim();
}

function buildPrompt(title: string, author: string, style?: string): string {
  const safeTitle = sanitizeInput(title);
  const safeAuthor = sanitizeInput(author);
  const styleHint = style ? sanitizeInput(style) : '';
  return `设计一张书籍封面，竖版构图，画面铺满不留白边。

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
}

async function callDashScope(prompt: string): Promise<string> {
  const body = {
    model: 'qwen-image-2.0-pro',
    input: {
      messages: [
        {
          role: 'user',
          content: [{ text: prompt }],
        },
      ],
    },
    parameters: {
      size: '768*1024',
      n: 1,
      prompt_extend: true,
      watermark: false,
      negative_prompt:
        '低分辨率，低画质，模糊，变形，扭曲，文字错误，文字模糊，构图混乱，过度饱和，蜡像感，书本实物，立体书，样机，mockup，3D渲染，书脊，书页，书本阴影，桌面，背景环境，白边，留白，画框，花哨边框，过多颜色，渐变彩虹色，涂鸦风格，手写字体，杂乱排版，文字堆叠，无衬线标题字，装饰过多',
    },
  };

  const resp = await fetch(AI_SERVICE_URL!, {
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
  return imageUrl;
}

async function downloadImage(url: string): Promise<string> {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error('图片下载失败');
  const buffer = Buffer.from(await resp.arrayBuffer());
  return buffer.toString('base64');
}

// --- Start ---
async function start() {
  await getDb();
  console.log('Database initialized');
  app.listen(PORT, '127.0.0.1', () => {
    console.log(`TXT Hub API server running on http://127.0.0.1:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
