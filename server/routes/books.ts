import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getDb } from '../db.js';
import { authMiddleware } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';
import { parseEpub } from '../services/epub-parser.js';
import { epubToTxt } from '../services/txt-converter.js';
import { convertTxtToEpub } from '../services/txt-to-epub.js';
import { detectChapterLevel } from '../db.js';

function computeFileHash(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath, { highWaterMark: 64 * 1024 });
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(`sha256:${hash.digest('hex')}`));
    stream.on('error', reject);
  });
}

const router = Router();

router.post('/upload', authMiddleware, upload.single('file'), async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: '请选择文件' });
      return;
    }

    const rawName = Buffer.from(req.file.originalname, 'latin1').toString('utf-8');
    const ext = path.extname(rawName).toLowerCase();
    const format = ext === '.txt' ? 'txt' : 'epub';
    const originalName = path.basename(rawName, ext);

    const meta = await parseEpub(req.file.path, format, originalName);
    const contentHash = await computeFileHash(req.file.path);

    const db = getDb();

    const info = db.prepare(
      `INSERT INTO books (title, author, publisher, description, language, isbn, cover_path, file_path, file_format, file_size, upload_user_id, content_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      meta.title || originalName,
      meta.author || '佚名',
      meta.publisher || null,
      meta.description || null,
      meta.language || 'zh-CN',
      meta.isbn || null,
      meta.coverPath || null,
      req.file.path,
      format,
      req.file.size,
      req.user!.userId,
      contentHash,
    );

    const bookId = info.lastInsertRowid as number;

    if (meta.chapters && meta.chapters.length > 0) {
      const insertChapter = db.prepare(
        `INSERT INTO chapters (book_id, chapter_id, title, content, sort_order, level) VALUES (?, ?, ?, ?, ?, ?)`,
      );
      for (let i = 0; i < meta.chapters.length; i++) {
        const ch = meta.chapters[i];
        const level = detectChapterLevel(ch.title);
        insertChapter.run(bookId, ch.id, ch.title, ch.content, i, level);
      }
    }

    res.status(201).json({ id: bookId, title: meta.title, format });
  } catch (err) {
    console.error('Upload error:', err);
    res.status(500).json({ error: '上传失败' });
  }
});

router.get('/', authMiddleware, (req: Request, res: Response) => {
  try {
    const db = getDb();
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit as string) || 20));
    const offset = (page - 1) * limit;
    const sort = (req.query.sort as string) || 'created_at';
    const category = req.query.category as string;
    const tag = req.query.tag as string;
    const search = req.query.q as string;

    let where = 'books.upload_user_id = ?';
    const params: (string | number)[] = [req.user!.userId];

    if (search) {
      where += ` AND (books.title LIKE ? OR books.author LIKE ?)`;
      params.push(`%${search}%`, `%${search}%`);
    }
    if (category) {
      where += ` AND books.id IN (SELECT book_id FROM book_categories WHERE category_id = ?)`;
      params.push(parseInt(category));
    }
    if (tag) {
      where += ` AND books.id IN (SELECT book_id FROM book_tags WHERE tag_id = ?)`;
      params.push(parseInt(tag));
    }

    const orderCol = ['created_at', 'title', 'author'].includes(sort) ? sort : 'created_at';
    const orderDir = req.query.order === 'asc' ? 'ASC' : 'DESC';

    const countRow = db.prepare(
      `SELECT COUNT(*) as total FROM books WHERE ${where}`,
    ).get(...params) as { total: number };
    const total = countRow.total;

    const rows = db.prepare(
      `SELECT books.id, books.title, books.author, books.description, books.cover_path,
              books.file_format, books.file_size, books.language, books.created_at,
              GROUP_CONCAT(DISTINCT categories.name) as categories,
              GROUP_CONCAT(DISTINCT tags.name) as tags,
              ub.status as read_status, ub.progress as read_progress, ub.last_read_at
       FROM books
       LEFT JOIN book_categories ON books.id = book_categories.book_id
       LEFT JOIN categories ON book_categories.category_id = categories.id
       LEFT JOIN book_tags ON books.id = book_tags.book_id
       LEFT JOIN tags ON book_tags.tag_id = tags.id
       LEFT JOIN user_books ub ON ub.book_id = books.id AND ub.user_id = ?
       WHERE ${where}
       GROUP BY books.id
       ORDER BY books.${orderCol} ${orderDir}
       LIMIT ? OFFSET ?`,
    ).all(...params, req.user!.userId, limit, offset) as any[];

    const books = rows.map((row) => ({
      id: row.id,
      title: row.title,
      author: row.author,
      description: row.description,
      has_cover: !!row.cover_path,
      file_format: row.file_format,
      file_size: row.file_size,
      language: row.language,
      created_at: row.created_at,
      categories: row.categories ? (row.categories as string).split(',') : [],
      tags: row.tags ? (row.tags as string).split(',') : [],
      read_status: row.read_status || null,
      read_progress: row.read_progress || 0,
      last_read_at: row.last_read_at || null,
    }));

    res.json({ books, total, page, limit });
  } catch (err) {
    console.error('List books error:', err);
    res.status(500).json({ error: '获取书籍列表失败' });
  }
});

router.get('/search', authMiddleware, (req: Request, res: Response) => {
  try {
    const q = req.query.q as string;
    if (!q || q.length < 1) {
      res.json({ results: [] });
      return;
    }

    const db = getDb();
    const pattern = `%${q}%`;
    const rows = db.prepare(
      `SELECT book_id, chapter_id, title,
              SUBSTR(content, MAX(1, INSTR(LOWER(content), LOWER(?)) - 40), 120) as snippet
       FROM chapters
       WHERE book_id IN (SELECT id FROM books WHERE upload_user_id = ?)
         AND (title LIKE ? OR content LIKE ?)
       LIMIT 50`,
    ).all(q, req.user!.userId, pattern, pattern) as any[];

    const results = rows.map((row) => ({
      book_id: row.book_id,
      chapter_id: row.chapter_id,
      chapter_title: row.title,
      snippet: row.snippet,
    }));

    res.json({ results });
  } catch (err) {
    console.error('Search error:', err);
    res.status(500).json({ error: '搜索失败' });
  }
});

router.get('/by-hash/:sha256', authMiddleware, (req: Request, res: Response) => {
  try {
    const db = getDb();
    const sha256 = req.params.sha256;
    const userId = req.user!.userId;

    const row = db.prepare(
      `SELECT id, title, author, file_format, file_size, content_hash, created_at
       FROM books WHERE content_hash = ? AND upload_user_id = ?`,
    ).get(sha256, userId) as any;

    if (!row) {
      res.status(404).json({ error: '未找到匹配书籍' });
      return;
    }

    res.json({
      id: row.id,
      title: row.title,
      author: row.author,
      file_format: row.file_format,
      file_size: row.file_size,
      content_hash: row.content_hash,
      created_at: row.created_at,
    });
  } catch (err) {
    console.error('Lookup by hash error:', err);
    res.status(500).json({ error: '查找失败' });
  }
});

router.get('/:id', authMiddleware, (req: Request, res: Response) => {
  try {
    const db = getDb();
    const id = parseInt(req.params.id);

    const isAdmin = req.user!.role === 'admin';
    const book = db.prepare(
      `SELECT id, title, author, publisher, description, language, isbn, cover_path,
              file_path, file_format, file_size, upload_user_id, created_at, updated_at
       FROM books WHERE id = ?${isAdmin ? '' : ' AND upload_user_id = ?'}`,
    ).get(...(isAdmin ? [id] : [id, req.user!.userId])) as any;

    if (!book) {
      res.status(404).json({ error: '书籍不存在' });
      return;
    }

    const ownerId = book.upload_user_id as number;

    const categories = db.prepare(
      `SELECT c.id, c.name FROM categories c
       JOIN book_categories bc ON bc.category_id = c.id WHERE bc.book_id = ?`,
    ).all(id) as any[];

    const tags = db.prepare(
      `SELECT t.id, t.name FROM tags t
       JOIN book_tags bt ON bt.tag_id = t.id WHERE bt.book_id = ?`,
    ).all(id) as any[];

    const chapters = db.prepare(
      `SELECT chapter_id, title, sort_order, level FROM chapters WHERE book_id = ? AND chapter_id != 'cover' ORDER BY sort_order`,
    ).all(id) as any[];

    let last_chapter_id: string | null = null;
    if (req.user) {
      const ubRow = db.prepare(
        `SELECT last_chapter_id FROM user_books WHERE user_id = ? AND book_id = ?`,
      ).get(req.user.userId, id) as any;
      last_chapter_id = ubRow?.last_chapter_id ?? null;
    }

    res.json({
      id: book.id,
      title: book.title,
      author: book.author,
      publisher: book.publisher,
      description: book.description,
      language: book.language,
      isbn: book.isbn,
      file_format: book.file_format,
      file_size: book.file_size,
      created_at: book.created_at,
      updated_at: book.updated_at,
      can_edit: req.user!.userId === ownerId || isAdmin,
      categories,
      tags,
      chapters,
      last_chapter_id,
    });
  } catch (err) {
    console.error('Get book error:', err);
    res.status(500).json({ error: '获取书籍详情失败' });
  }
});

router.put('/:id', authMiddleware, async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const id = parseInt(req.params.id);
    const { title, author, publisher, description, language, isbn } = req.body as Record<string, string>;

    const book = db.prepare(`SELECT upload_user_id FROM books WHERE id = ?`).get(id) as any;
    if (!book) {
      res.status(404).json({ error: '书籍不存在' });
      return;
    }

    if (req.user!.userId !== book.upload_user_id && req.user!.role !== 'admin') {
      res.status(403).json({ error: '无权修改' });
      return;
    }

    db.prepare(
      `UPDATE books SET title = COALESCE(?, title), author = COALESCE(?, author),
       publisher = COALESCE(?, publisher), description = COALESCE(?, description),
       language = COALESCE(?, language), isbn = COALESCE(?, isbn),
       updated_at = datetime('now') WHERE id = ?`,
    ).run(title, author, publisher, description, language, isbn, id);

    res.json({ success: true });
  } catch (err) {
    console.error('Update book error:', err);
    res.status(500).json({ error: '更新失败' });
  }
});

router.put('/:id/cover', authMiddleware, async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const id = parseInt(req.params.id);
    const { image } = req.body as { image?: string };

    if (!image || typeof image !== 'string') {
      res.status(400).json({ error: '缺少封面图片数据' });
      return;
    }

    const book = db.prepare(`SELECT upload_user_id, cover_path FROM books WHERE id = ?`).get(id) as any;
    if (!book) {
      res.status(404).json({ error: '书籍不存在' });
      return;
    }

    if (req.user!.userId !== book.upload_user_id && req.user!.role !== 'admin') {
      res.status(403).json({ error: '无权修改' });
      return;
    }

    const coverDir = path.resolve(process.cwd(), 'uploads/covers');
    fs.mkdirSync(coverDir, { recursive: true });

    const coverFileName = `${crypto.randomUUID()}.jpg`;
    const coverPath = path.join(coverDir, coverFileName);
    const buffer = Buffer.from(image, 'base64');
    fs.writeFileSync(coverPath, buffer);

    db.prepare(`UPDATE books SET cover_path = ?, updated_at = datetime('now') WHERE id = ?`).run(coverPath, id);

    if (book.cover_path && fs.existsSync(book.cover_path)) fs.unlinkSync(book.cover_path);

    res.json({ success: true });
  } catch (err) {
    console.error('Update cover error:', err);
    res.status(500).json({ error: '更新封面失败' });
  }
});

router.delete('/:id', authMiddleware, (req: Request, res: Response) => {
  try {
    const db = getDb();
    const id = parseInt(req.params.id);

    const book = db.prepare(`SELECT upload_user_id, file_path, cover_path FROM books WHERE id = ?`).get(id) as any;
    if (!book) {
      res.status(404).json({ error: '书籍不存在' });
      return;
    }

    if (req.user!.userId !== book.upload_user_id && req.user!.role !== 'admin') {
      res.status(403).json({ error: '无权删除' });
      return;
    }

    db.prepare(`DELETE FROM books WHERE id = ?`).run(id);

    if (book.file_path && fs.existsSync(book.file_path)) fs.unlinkSync(book.file_path);
    if (book.cover_path && fs.existsSync(book.cover_path)) fs.unlinkSync(book.cover_path);

    res.json({ success: true });
  } catch (err) {
    console.error('Delete book error:', err);
    res.status(500).json({ error: '删除失败' });
  }
});

router.get('/:id/download', authMiddleware, async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const id = parseInt(req.params.id);
    const format = (req.query.format as string) || 'epub';

    const book = db.prepare(
      `SELECT title, file_path, file_format FROM books WHERE id = ? AND upload_user_id = ?`,
    ).get(id, req.user!.userId) as any;

    if (!book) {
      res.status(404).json({ error: '书籍不存在' });
      return;
    }

    const { title, file_path: filePath, file_format: fileFormat } = book;

    if (format === fileFormat) {
      const safeName = title.replace(/[^\w\u4e00-\u9fff]/g, '_');
      res.download(filePath, `${safeName}.${fileFormat}`);
    } else if (format === 'txt' && fileFormat === 'epub') {
      const txt = epubToTxt(id);
      const safeName = title.replace(/[^\w\u4e00-\u9fff]/g, '_');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(safeName)}.txt"`);
      res.send(txt);
    } else if (format === 'epub' && fileFormat === 'txt') {
      const result = await convertTxtToEpub(filePath, title);
      const safeName = title.replace(/[^\w\u4e00-\u9fff]/g, '_');
      res.setHeader('Content-Type', 'application/epub+zip');
      res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(safeName)}.epub"`);
      res.send(Buffer.from(result.epubBuffer));
    } else {
      res.status(400).json({ error: '不支持的转换格式' });
    }
  } catch (err) {
    console.error('Download error:', err);
    res.status(500).json({ error: '下载失败' });
  }
});

router.get('/:id/cover', (req: Request, res: Response) => {
  try {
    const db = getDb();
    const id = parseInt(req.params.id);
    const row = db.prepare(`SELECT cover_path FROM books WHERE id = ?`).get(id) as any;
    if (!row || !row.cover_path) {
      res.status(404).json({ error: '封面不存在' });
      return;
    }
    res.sendFile(row.cover_path);
  } catch {
    res.status(500).json({ error: '获取封面失败' });
  }
});

router.delete('/:id/cloud', authMiddleware, (req: Request, res: Response) => {
  try {
    const db = getDb();
    const id = parseInt(req.params.id);
    const userId = req.user!.userId;

    const book = db.prepare(
      `SELECT upload_user_id, file_path, cover_path FROM books WHERE id = ?`,
    ).get(id) as any;

    if (!book) {
      res.status(404).json({ error: '书籍不存在' });
      return;
    }

    if (userId !== book.upload_user_id && req.user!.role !== 'admin') {
      res.status(403).json({ error: '无权删除' });
      return;
    }

    db.prepare(
      `INSERT INTO deleted_books (user_id, book_id, delete_type) VALUES (?, ?, 'file')`,
    ).run(userId, id);

    db.prepare(`DELETE FROM books WHERE id = ?`).run(id);

    if (book.file_path && fs.existsSync(book.file_path)) fs.unlinkSync(book.file_path);
    if (book.cover_path && fs.existsSync(book.cover_path)) fs.unlinkSync(book.cover_path);

    res.json({ success: true });
  } catch (err) {
    console.error('Cloud delete error:', err);
    res.status(500).json({ error: '删除云端文件失败' });
  }
});

export default router;
