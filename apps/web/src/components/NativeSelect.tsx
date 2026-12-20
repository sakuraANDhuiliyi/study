import type { ComponentPropsWithoutRef } from 'react';
import { ChevronDown } from 'lucide-react';
import './native-select.css';

export function NativeSelect(props: ComponentPropsWithoutRef<'select'>) {
  return (
    <span className="native-select">
      <select {...props} />
      <span aria-hidden="true" className="native-select-indicator">
        <ChevronDown size={14} focusable="false" />
      </span>
    </span>
  );
}
