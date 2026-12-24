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

  const { title, author, style, prompt: customPrompt } = req.body as {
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
  if (customPrompt && typeof customPrompt !== 'string') {
    res.status(400).json({ error: 'prompt 必须为字符串' });
    return;
  }

  const prompt = customPrompt?.trim() || buildPrompt(title, author || '佚名', style);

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
  const styleHint = style ? `\n用户风格偏好：${sanitizeInput(style)}` : '';
  return `你是一位专业书籍封面设计师。请为以下书籍设计一张封面：

书名：《${safeTitle}》
作者：${safeAuthor}${styleHint}

【排版规范——严格遵守】
1. 整体布局：竖版构图，画面铺满整个区域，不留白边。采用三段式纵向结构：
   - 上区（约25%）：书名区域，书名文字大号加粗，居中排列，字间距略宽，庄重醒目
   - 中区（约50%）：主视觉插图区域，根据书名意境绘制一幅主题插画，风格统一
   - 下区（约15%）：作者名区域，字号明显小于书名，居中排列，与书名形成清晰层级
   - 书名与作者名之间用一条细横线或留白分隔
2. 字体风格：书名使用粗体衬线字体（类似思源宋体/Noto Serif），笔画厚重有力；作者名使用无衬线字体（类似思源黑体/Noto Sans），简洁克制
3. 色彩体系：整体色调由1个主色+1个辅助色构成，背景使用纯色或极浅渐变（不超过2色），插图色彩与背景同色系但有明度对比，书名文字与背景形成强对比（深底白字或浅底深字），全书封面颜色不超过3种
4. 装饰元素：封面四周可有一圈极细的装饰线框，书名上方或下方可有一条短装饰线，整体装饰极简，不超过2处

【风格参考】
体系化丛书封面设计——版面结构严谨、字体层级分明、色彩克制统一、插画主题明确。每张封面看起来属于同一套丛书，具有强烈的系列感和辨识度，不同书目之间通过统一的版式框架和色彩规范形成视觉整体。

【品质要求】
纯平面封面设计，不要展示书本实物或样机效果，高质量印刷品质，画面精美有艺术感。`;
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
        '低分辨率，低画质，模糊，变形，扭曲，文字错误，文字模糊，构图混乱，过度饱和，蜡像感，书本实物，立体书，样机，mockup，白边，留白，花哨边框，过多颜色，渐变彩虹色，涂鸦风格，手写字体，杂乱排版，文字堆叠，无衬线标题字，装饰过多',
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
