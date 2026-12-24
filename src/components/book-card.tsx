import { Link } from 'react-router-dom';
import { BookIcon } from './icons';

interface BookCardProps {
  id: number;
  title: string;
  author: string;
  has_cover?: boolean;
  description?: string | null;
  file_format: string;
  tags?: string[];
  read_status?: string | null;
  read_progress?: number;
}

const STATUS_LABELS: Record<string, string> = {
  want: '想读',
  reading: '在读',
  finished: '读过',
};

export function BookCard({ id, title, author, has_cover, description, file_format, tags, read_status, read_progress }: BookCardProps) {
  return (
    <Link
      to={`/book/${id}`}
      className="group bg-surface border border-border rounded-lg overflow-hidden card-hover"
    >
      <div className="aspect-[3/4] bg-raised relative overflow-hidden">
        {has_cover ? (
          <img
            src={`/api/books/${id}/cover`}
            alt={title}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-border-light">
            <BookIcon size={48} />
          </div>
        )}
        <span className="absolute top-2 right-2 bg-overlay/70 text-bg text-xs px-1.5 py-0.5 rounded backdrop-blur-sm">
          {file_format.toUpperCase()}
        </span>
        {read_status && read_status !== 'want' && (
          <span className={`absolute top-2 left-2 text-xs px-1.5 py-0.5 rounded backdrop-blur-sm ${
            read_status === 'reading' ? 'bg-emerald-600/80 text-bg' :
            read_status === 'finished' ? 'bg-accent/80 text-bg' :
            'bg-overlay/70 text-bg'
          }`}>
            {STATUS_LABELS[read_status] || read_status}
          </span>
        )}
      </div>
      <div className="p-3">
        <h3 className="font-medium text-sm text-primary truncate">{title}</h3>
        <p className="text-xs text-secondary mt-1">{author}</p>
        {read_progress != null && read_progress > 0 && (
          <div className="mt-2">
            <div className="w-full h-1 bg-border rounded-full overflow-hidden">
              <div className="h-full bg-accent rounded-full" style={{ width: `${Math.round(read_progress * 100)}%` }} />
            </div>
            <p className="text-xs text-secondary mt-0.5 text-right">{Math.round(read_progress * 100)}%</p>
          </div>
        )}
        {description && !read_progress && (
          <p className="text-xs text-secondary mt-1 line-clamp-2">{description}</p>
        )}
        {tags && tags.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-2">
            {tags.slice(0, 3).map((tag) => (
              <span key={tag} className="text-xs bg-raised text-secondary px-1.5 py-0.5 rounded">
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>
    </Link>
  );
}
