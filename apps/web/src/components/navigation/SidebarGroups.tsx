import { useLayoutEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import type { NavigationGroup } from './catalog';

function readCollapsed(key: string): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(stored) ? stored.filter((s): s is string => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

export function SidebarGroups({
  groups,
  activePath,
  pathname,
  storageKey,
  unread,
  onSelect,
}: {
  groups: NavigationGroup[];
  activePath?: string;
  pathname: string;
  storageKey: string;
  unread: number;
  onSelect: () => void;
}) {
  const [collapsed, setCollapsed] = useState(() => readCollapsed(storageKey));
  const currentGroup = groups.find((group) => group.items.some((item) => item.path === activePath))?.group;
  useLayoutEffect(() => {
    // Each new route, including browser Back/Forward, reveals the active group.
    setCollapsed((prev) =>
      currentGroup && prev.includes(currentGroup) ? prev.filter((name) => name !== currentGroup) : prev,
    );
  }, [pathname, currentGroup]);
  function toggle(name: string) {
    const updated = collapsed.includes(name) ? collapsed.filter((s) => s !== name) : [...collapsed, name];
    setCollapsed(updated);
    try {
      localStorage.setItem(storageKey, JSON.stringify(updated));
    } catch {
      /* Storage may be disabled. */
    }
  }
  return (
    <nav aria-label="主导航">
      {groups.map(({ group, items }, i) => {
        const expanded = !collapsed.includes(group);
        return (
          <div className="nav-group" key={group}>
            <button
              type="button"
              className="nav-group-name sidebar-group-toggle"
              aria-expanded={expanded}
              aria-controls={'sidebar-group-' + i}
              onClick={() => toggle(group)}
            >
              {group}
              <ChevronDown size={14} aria-hidden="true" />
            </button>
            <div id={'sidebar-group-' + i} hidden={!expanded}>
              {items.map((item) => (
                <NavLink
                  key={item.path}
                  to={item.path}
                  onClick={onSelect}
                  end={
                    item.path === '/' ||
                    (['/algorithms', '/programming'].includes(item.path) && activePath !== item.path)
                  }
                  className={'nav-item' + (activePath === item.path ? ' active' : '')}
                >
                  <item.icon size={18} aria-hidden="true" />
                  <span>{item.title}</span>
                  {item.path === '/notifications' && unread > 0 && (
                    <span className="nav-count">{unread}</span>
                  )}
                </NavLink>
              ))}
            </div>
          </div>
        );
      })}
    </nav>
  );
}
