import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { getDb } from '../db.js';
import { signToken, authMiddleware } from '../middleware/auth.js';

const router = Router();

router.post('/register', async (req: Request, res: Response) => {
  try {
    const { username, email, password } = req.body as {
      username?: string;
      email?: string;
      password?: string;
    };

    if (!username || !email || !password) {
      res.status(400).json({ error: '用户名、邮箱和密码不能为空' });
      return;
    }
    if (username.length < 2 || username.length > 30) {
      res.status(400).json({ error: '用户名长度 2-30 个字符' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: '密码长度 6-128 个字符' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: '邮箱格式不正确' });
      return;
    }

    const db = getDb();

    const existing = db.prepare(
      `SELECT id FROM users WHERE username = ? OR email = ?`,
    ).all(username, email);
    if (existing.length > 0) {
      res.status(409).json({ error: '用户名或邮箱已被注册' });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const info = db.prepare(
      `INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)`,
    ).run(username, email, passwordHash);

    const user = db.prepare(`SELECT id, role FROM users WHERE id = ?`).get(info.lastInsertRowid) as any;
    if (!user) {
      res.status(500).json({ error: '注册失败' });
      return;
    }

    const token = signToken({
      userId: user.id as number,
      username,
      role: user.role as string,
    });

    res.status(201).json({
      token,
      user: { id: user.id, username, email, role: user.role },
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: '服务器错误' });
  }
});

router.post('/login', async (req: Request, res: Response) => {
  try {
    const { login, password } = req.body as { login?: string; password?: string };

    if (!login || !password) {
      res.status(400).json({ error: '请输入用户名/邮箱和密码' });
      return;
    }

    const db = getDb();
    const user = db.prepare(
      `SELECT id, username, email, password_hash, role FROM users WHERE username = ? OR email = ?`,
    ).get(login, login) as any;

    if (!user) {
      res.status(401).json({ error: '用户名或密码错误' });
      return;
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      res.status(401).json({ error: '用户名或密码错误' });
      return;
    }

    const token = signToken({
      userId: user.id as number,
      username: user.username as string,
      role: user.role as string,
    });

    res.json({
      token,
      user: { id: user.id, username: user.username, email: user.email, role: user.role },
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: '服务器错误' });
  }
});

router.get('/me', authMiddleware, async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const user = db.prepare(
      `SELECT id, username, email, role, created_at FROM users WHERE id = ?`,
    ).get(req.user!.userId) as any;

    if (!user) {
      res.status(404).json({ error: '用户不存在' });
      return;
    }

    res.json({ id: user.id, username: user.username, email: user.email, role: user.role, created_at: user.created_at });
  } catch (err) {
    console.error('Me error:', err);
    res.status(500).json({ error: '服务器错误' });
  }
});

export default router;
