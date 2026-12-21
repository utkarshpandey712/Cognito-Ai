import { useEffect } from 'react';
import { Menu } from 'lucide-react';
import { loadCatalog } from '../../hooks/useCatalog';
import { useApp } from '../../store/useApp';
import type { User } from '../../lib/types';

export function TopBar({ user: _user, onLogout: _onLogout }: { user: User; onLogout: () => void }) {
  const { setSidebar } = useApp();
  useEffect(() => { void loadCatalog(); }, []);

  return (
    <header className="relative z-20 flex h-14 items-center justify-between border-b border-line bg-base/60 px-3 backdrop-blur">
      <div className="flex items-center gap-1">
        <button
          className="btn-icon lg:hidden"
          aria-label="Open sidebar"
          onClick={() => setSidebar(true)}
        >
          <Menu size={18} />
        </button>
      </div>
    </header>
  );
}