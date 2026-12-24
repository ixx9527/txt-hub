import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../../hooks/use-auth';

export function RegisterForm() {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const auth = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await auth.register(username, email, password);
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : '注册失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[80vh] flex items-center justify-center">
      <form onSubmit={handleSubmit} className="max-w-sm w-full mx-auto space-y-4 bg-surface border border-border rounded-xl p-8">
        <h2 className="text-xl font-bold text-center text-primary">注册</h2>
        {error && <div className="bg-danger/10 border border-danger/20 text-danger text-sm p-3 rounded">{error}</div>}
        <input
          type="text"
          placeholder="用户名 (2-30 字符)"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          className="w-full bg-raised border border-border rounded px-3 py-2 text-sm text-primary focus:outline-none focus:border-accent transition-colors"
          required
          minLength={2}
          maxLength={30}
        />
        <input
          type="email"
          placeholder="邮箱"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full bg-raised border border-border rounded px-3 py-2 text-sm text-primary focus:outline-none focus:border-accent transition-colors"
          required
        />
        <input
          type="password"
          placeholder="密码 (至少 6 字符)"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full bg-raised border border-border rounded px-3 py-2 text-sm text-primary focus:outline-none focus:border-accent transition-colors"
          required
          minLength={6}
        />
        <button
          type="submit"
          disabled={loading}
          className="w-full btn-primary py-2.5"
        >
          {loading ? '注册中...' : '注册'}
        </button>
        <p className="text-center text-sm text-secondary">
          已有账号？<Link to="/login" className="text-accent hover:text-accent-hover transition-colors">登录</Link>
        </p>
      </form>
    </div>
  );
}
