import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Modal } from 'antd';
import { CornerDownLeft, Keyboard, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, type User } from '../../api';
import { ShortcutGuide } from './ShortcutGuide';
import { opensShortcutGuide } from './shortcuts';
import { searchNavigation, navigationFor } from './catalog';

export type CommandMenuHandle = { showGuide(opener: HTMLElement | null): void };
type Panel = 'search' | 'guide' | null;
export const CommandMenu = forwardRef<CommandMenuHandle, { onSelect?: () => void; guest?: boolean }>(
  function CommandMenu({ onSelect, guest = false }, ref) {
    const [panel, setPanel] = useState<Panel>(null);
    const open = panel === 'search';
    const [query, setQuery] = useState('');
    const [index, setIndex] = useState(0);
    const activePanel = useRef<Panel>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const opener = useRef<HTMLElement | null>(null);
    const input = useRef<HTMLInputElement>(null);
    const options = useRef<HTMLDivElement>(null);
    const listId = useId();
    // Opening from a long-lived tab must also respect revoked permissions and
    // switches changed by an administrator since the last page load.
    const access = useQuery({
      queryKey: ['auth'],
      queryFn: () => api<{ user: User }>('/auth/me'),
      enabled: open,
      staleTime: 0,
      retry: false,
    });
    const authorized = open && access.fetchStatus === 'idle' && access.isSuccess;
    const matches =
      authorized && access.data?.user
        ? searchNavigation(navigationFor(access.data.user, 'commands'), query)
        : [];
    const terms = query.normalize('NFKC').toLowerCase().trim().split(/\s+/);
    const guideMatch =
      authorized &&
      query.trim() !== '' &&
      terms.every((term) => '查看快捷键指南 帮助 键盘 keyboard shortcuts help ?'.includes(term));
    const count = matches.length + Number(guideMatch);
    const selected = count ? Math.min(index, count - 1) : -1;
    const show = useCallback((next: Exclude<Panel, null>, from?: HTMLElement | null) => {
      if (!activePanel.current) {
        const active = document.activeElement;
        opener.current =
          from ?? (active instanceof HTMLElement && active !== document.body ? active : trigger.current);
      }
      activePanel.current = next;
      setQuery('');
      setIndex(0);
      setPanel(next);
    }, []);
    useImperativeHandle(ref, () => ({ showGuide: (from) => show('guide', from) }), [show]);
    function close() {
      activePanel.current = null;
      setPanel(null);
    }
    function guideFromCommands() {
      onSelect?.();
      show('guide');
    }

    useEffect(() => {
      const shortcut = (event: KeyboardEvent) => {
        if (event.isComposing || event.keyCode === 229) return;
        if (event.key === 'Escape' && activePanel.current) {
          // Focus may still be on the opener while the dialog is entering.
          event.preventDefault();
          event.stopPropagation();
          close();
          return;
        }
        if (
          !guest &&
          (event.metaKey || event.ctrlKey) &&
          !event.altKey &&
          !event.shiftKey &&
          (event.key.toLowerCase() === 'k' ||
            (event.code === 'KeyK' && (event.key === 'Unidentified' || event.key === '\u000b')))
        ) {
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) show('search');
          return;
        }
        if (!activePanel.current && opensShortcutGuide(event, event.composedPath() as Element[])) {
          event.preventDefault();
          event.stopPropagation();
          show('guide');
        }
      };
      window.addEventListener('keydown', shortcut, true);
      return () => window.removeEventListener('keydown', shortcut, true);
    }, [show, guest]);
    useLayoutEffect(() => {
      if (open)
        options.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    }, [open, selected, query]);
    useLayoutEffect(() => {
      if (panel || !opener.current) return;
      (opener.current.isConnected ? opener.current : trigger.current)?.focus({ preventScroll: true });
      opener.current = null;
    }, [panel]);
    return (
      <>
        {!guest && (
          <button
            ref={trigger}
            className="command-trigger"
            type="button"
            aria-label="快捷搜索"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-keyshortcuts="Meta+K Control+K"
            onClick={() => show('search')}
          >
            <Search size={16} aria-hidden="true" />
            <span>快捷搜索</span>
            <kbd>{/Mac|iPhone|iPad|iPod/i.test(navigator.platform) ? '⌘K' : 'Ctrl+K'}</kbd>
          </button>
        )}
        {panel === 'guide' && <ShortcutGuide onClose={close} />}
        {open && (
          <Modal
            title="快捷搜索"
            open
            footer={null}
            width={520}
            className="shell-command-modal"
            focusTriggerAfterClose={false}
            onCancel={close}
            afterOpenChange={(visible) => {
              if (visible && activePanel.current === 'search') input.current?.focus({ preventScroll: true });
            }}
          >
            <div className="command-input">
              <Search size={18} aria-hidden="true" />
              <input
                ref={input}
                role="combobox"
                aria-label="搜索页面"
                aria-expanded={open}
                aria-controls={listId}
                aria-autocomplete="list"
                autoComplete="off"
                aria-activedescendant={selected >= 0 ? listId + '-' + selected : undefined}
                placeholder="输入页面名称、关键词或路径"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229 || !count) return;
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    setIndex((selected + (e.key === 'ArrowDown' ? 1 : -1) + count) % count);
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    options.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.click();
                  }
                }}
              />
            </div>
            <div ref={options} role="listbox" id={listId} aria-label="可访问页面" className="command-options">
              {matches.map((item, i) => (
                <Link
                  key={item.path}
                  to={item.path}
                  role="option"
                  tabIndex={-1}
                  id={listId + '-' + i}
                  aria-selected={selected === i}
                  aria-label={item.title}
                  onClick={() => {
                    close();
                    onSelect?.();
                  }}
                >
                  <item.icon size={17} aria-hidden="true" />
                  <span>{item.title}</span>
                  <small>{item.path}</small>
                  {i === selected && <CornerDownLeft size={14} aria-hidden="true" />}
                </Link>
              ))}
              {guideMatch && (
                <button
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-label="查看快捷键指南"
                  id={listId + '-' + matches.length}
                  aria-selected={selected === matches.length}
                  onClick={guideFromCommands}
                >
                  <Keyboard size={17} aria-hidden="true" />
                  <span>查看快捷键指南</span>
                  <small>?</small>
                </button>
              )}
            </div>
            {count === 0 && (
              <p role="status" className="command-empty">
                {authorized
                  ? '没有找到匹配的页面'
                  : access.isError
                    ? '无法读取当前权限，请重新打开搜索'
                    : '正在读取可访问的页面…'}
              </p>
            )}
            <div className="command-keys">
              <span>↑ ↓ 选择</span>
              <span>Enter 打开</span>
              <span>Esc 关闭</span>
              {!guideMatch && (
                <button
                  type="button"
                  className="command-guide-trigger"
                  onClick={guideFromCommands}
                  aria-label="查看快捷键指南"
                >
                  <Keyboard size={14} aria-hidden="true" />
                  快捷键指南
                </button>
              )}
            </div>
          </Modal>
        )}
      </>
    );
  },
);
