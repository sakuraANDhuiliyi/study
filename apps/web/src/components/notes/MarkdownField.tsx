import { useLayoutEffect, useRef, type ComponentRef } from 'react';
import { Button, Input, Segmented } from 'antd';
import { Bold, Code2, Heading2, List } from 'lucide-react';
import { NoteMarkdown } from './Markdown';
import { formatSelection, type NoteFormat } from './format-selection';

export type EditorMode = '编辑' | '预览' | '分栏';
const formats = [
  { type: 'heading', label: '插入标题', icon: Heading2 },
  { type: 'bold', label: '加粗', icon: Bold },
  { type: 'code', label: '插入代码块', icon: Code2 },
  { type: 'list', label: '插入列表', icon: List },
] as const;

export function MarkdownField({
  id,
  value = '',
  onChange,
  disabled,
  mode,
  wide,
  onModeChange,
  ...aria
}: {
  id?: string;
  value?: string;
  onChange?: (value: string) => void;
  disabled?: boolean;
  mode: EditorMode;
  wide: boolean;
  onModeChange: (mode: EditorMode) => void;
}) {
  const ref = useRef<ComponentRef<typeof Input.TextArea>>(null);
  const pendingSelection = useRef<ReturnType<typeof formatSelection>>();
  const effective = mode === '分栏' && !wide ? '编辑' : mode;
  useLayoutEffect(() => {
    const selection = pendingSelection.current;
    pendingSelection.current = undefined;
    const editor = ref.current?.resizableTextArea?.textArea;
    if (editor && selection?.text === value) {
      editor.focus({ preventScroll: true });
      editor.setSelectionRange(selection.start, selection.end);
    }
  }, [value]);
  function insert(type: NoteFormat) {
    const editor = ref.current?.resizableTextArea?.textArea;
    if (!editor) return;
    const selection = formatSelection(value, editor.selectionStart, editor.selectionEnd, type);
    if (selection.text.length > 10000) return;
    pendingSelection.current = selection;
    onChange?.(selection.text);
  }
  return (
    <div className="note-format-field">
      <div className="note-format-controls">
        <Segmented
          aria-label="笔记编辑视图"
          options={wide ? ['编辑', '预览', '分栏'] : ['编辑', '预览']}
          value={effective}
          onChange={(v) => onModeChange(v as EditorMode)}
        />
        {effective !== '预览' && (
          <div className="note-format-tools" role="group" aria-label="Markdown 格式">
            {formats.map(({ type, label, icon: Icon }) => (
              <Button
                key={type}
                type="text"
                size="small"
                htmlType="button"
                title={label}
                aria-label={label}
                disabled={disabled}
                icon={<Icon size={16} />}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => insert(type)}
              />
            ))}
          </div>
        )}
      </div>
      <div className={effective === '分栏' ? 'note-format-panes note-format-split' : 'note-format-panes'}>
        {effective !== '预览' && (
          <Input.TextArea
            ref={ref}
            id={id}
            {...aria}
            value={value}
            onChange={(event) => onChange?.(event.target.value)}
            disabled={disabled}
            placeholder="记录学习要点、思考或疑问"
            maxLength={10000}
            showCount
            autoSize={{ minRows: 6, maxRows: 12 }}
          />
        )}
        {effective !== '编辑' && (
          <div className="note-format-preview">
            {value.trim() ? (
              <NoteMarkdown body={value} />
            ) : (
              <span className="note-format-empty">输入正文后即可预览排版。</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
