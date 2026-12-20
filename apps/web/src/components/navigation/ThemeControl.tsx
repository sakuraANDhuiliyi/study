import { Dropdown } from 'antd';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { useAppearance, type ThemePreference } from '../../appearance';

const choices = {
  light: { label: '浅色', icon: Sun },
  dark: { label: '深色', icon: Moon },
  system: { label: '跟随系统', icon: Monitor },
} as const;

export function useThemeMenu() {
  const { preference, resolved } = useAppearance();
  const title = choices[preference].label + (preference === 'system' ? `（${choices[resolved].label}）` : '');
  return {
    title,
    Icon: choices[preference].icon,
    items: (Object.keys(choices) as ThemePreference[]).map((mode) => {
      const { label, icon: Icon } = choices[mode];
      return {
        key: 'theme-' + mode,
        icon: <Icon size={16} aria-hidden="true" />,
        role: 'menuitemradio',
        'aria-checked': preference === mode,
        label: (
          <span className="appearance-choice">
            {label}
            {preference === mode && <Check size={15} aria-hidden="true" />}
          </span>
        ),
        onClick: () => window.zhixueTheme.setPreference(mode),
      };
    }),
  };
}

export function ThemeControl() {
  const { title, Icon, items } = useThemeMenu();
  const [open, setOpen] = useState(false);
  return (
    <Dropdown menu={{ items }} trigger={['click']} open={open} onOpenChange={setOpen} placement="bottomRight">
      <button
        type="button"
        className="command-trigger appearance-trigger"
        title={`切换主题，当前${title}`}
        aria-label={`切换主题，当前${title}`}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Icon size={17} aria-hidden="true" />
        <span>主题</span>
      </button>
    </Dropdown>
  );
}
