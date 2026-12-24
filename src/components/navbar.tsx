import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/use-auth';
import { LogoIcon } from './icons';

export function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [searchInput, setSearchInput] = useState('');

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchInput.trim()) {
      navigate(`/search?q=${encodeURIComponent(searchInput.trim())}`);
    }
  };

  return (
    <header className="bg-surface border-b border-border px-6 py-3 flex items-center justify-between gap-4">
      <div className="flex items-center gap-6">
        <Link to="/" className="flex items-center gap-2 text-lg font-bold text-primary hover:text-accent transition-colors shrink-0">
          <LogoIcon size={24} /> TXT Hub
        </Link>
        <nav className="hidden sm:flex items-center gap-4 text-sm">
          <Link to="/" className="text-secondary hover:text-accent transition-colors">书库</Link>
          {user && (
            <>
              <Link to="/txt-to-epub" className="text-secondary hover:text-accent transition-colors">制书</Link>
              <Link to="/upload" className="text-secondary hover:text-accent transition-colors">上传</Link>
            </>
          )}
        </nav>
      </div>

      <form onSubmit={handleSearch} className="flex-1 max-w-md hidden md:block">
        <div className="relative">
          <input
            type="text"
            placeholder="搜索书籍..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="w-full bg-raised border border-border rounded-lg px-3 py-1.5 pl-8 text-sm text-primary focus:outline-none focus:border-accent transition-colors"
          />
          <svg className="absolute left-2.5 top-2 w-3.5 h-3.5 text-secondary" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="8" />
            <path d="M21 21l-4.35-4.35" />
          </svg>
        </div>
      </form>

      <div className="flex items-center gap-4 text-sm shrink-0">
        {user ? (
          <>
            <span className="text-secondary hidden sm:inline">{user.username}</span>
            <button onClick={handleLogout} className="text-secondary hover:text-danger transition-colors">退出</button>
          </>
        ) : (
          <>
            <Link to="/login" className="text-secondary hover:text-accent transition-colors">登录</Link>
            <Link to="/register" className="bg-accent text-bg px-3 py-1 rounded hover:bg-accent-hover transition-colors font-medium">注册</Link>
          </>
        )}
      </div>
    </header>
  );
}
