import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../../hooks/use-auth';

export function LoginForm() {
  const [login, setLogin] = useState('');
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
      await auth.login(login, password);
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[80vh] flex items-center justify-center">
      <form onSubmit={handleSubmit} className="max-w-sm w-full mx-auto space-y-4 bg-surface border border-border rounded-xl p-8">
        <h2 className="text-xl font-bold text-center text-primary">登录</h2>
        {error && <div className="bg-danger/10 border border-danger/20 text-danger text-sm p-3 rounded">{error}</div>}
        <input
          type="text"
          placeholder="用户名或邮箱"
          value={login}
          onChange={(e) => setLogin(e.target.value)}
          className="w-full bg-raised border border-border rounded px-3 py-2 text-sm text-primary focus:outline-none focus:border-accent transition-colors"
          required
        />
        <input
          type="password"
          placeholder="密码"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full bg-raised border border-border rounded px-3 py-2 text-sm text-primary focus:outline-none focus:border-accent transition-colors"
          required
        />
        <button
          type="submit"
          disabled={loading}
          className="w-full btn-primary py-2.5"
        >
          {loading ? '登录中...' : '登录'}
        </button>
        <p className="text-center text-sm text-secondary">
          没有账号？<Link to="/register" className="text-accent hover:text-accent-hover transition-colors">注册</Link>
        </p>
      </form>
    </div>
  );
}
