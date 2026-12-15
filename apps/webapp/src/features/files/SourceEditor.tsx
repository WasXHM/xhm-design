import { useEffect, useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import { Check, FloppyDisk, WarningCircle } from '@phosphor-icons/react';

function languageForPath(path: string) {
  if (path.endsWith('.css')) return 'css';
  if (path.endsWith('.js')) return 'javascript';
  if (path.endsWith('.json')) return 'json';
  return 'html';
}

export function SourceEditor({
  path,
  initialValue,
  isSaving,
  saveError,
  onSave,
  onDirtyChange,
  readOnly = false,
}: {
  path: string;
  initialValue: string;
  isSaving: boolean;
  saveError?: Error | null;
  onSave: (content: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
  readOnly?: boolean;
}) {
  const [value, setValue] = useState(initialValue);
  const [dirty, setDirty] = useState(false);
  const valueRef = useRef(initialValue);
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  const mount: OnMount = (editor, monaco) => {
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      if (!readOnlyRef.current && valueRef.current !== initialValue) onSave(valueRef.current);
    });
  };

  function change(nextValue: string | undefined) {
    const next = nextValue ?? '';
    valueRef.current = next;
    setValue(next);
    setDirty(next !== initialValue);
  }

  function save() {
    onSave(value);
  }

  const theme = 'vs-light';

  return (
    <div className="grid h-full min-h-0 grid-rows-[36px_minmax(0,1fr)] bg-[#1f201e]">
      <div className="flex items-center justify-between border-b border-white/8 px-3.5 text-xs text-[#bebdb8]">
        <span className="truncate font-mono">{path}</span>
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1.5 text-[11px]">
            {saveError ? <WarningCircle className="text-[#e19388]" size={14} /> : dirty ? <span className="size-1.5 rounded-[3px] bg-[#d08b4b]" /> : <Check className="text-[#79a28a]" size={14} />}
            {saveError ? saveError.message : isSaving ? '保存中' : dirty ? '未保存' : '已保存'}
          </span>
          <button
            className="flex items-center gap-1.5 rounded-[3px] border border-white/12 bg-white/7 px-2.5 py-1 text-[11px] text-white transition-colors hover:bg-white/12 active:scale-[0.98] disabled:opacity-40"
            disabled={!dirty || isSaving || readOnly}
            onClick={save}
            type="button"
          >
            <FloppyDisk size={13} /> 保存
          </button>
        </div>
      </div>
      <Editor
        language={languageForPath(path)}
        onChange={change}
        onMount={mount}
        options={{
          readOnly,
          minimap: { enabled: false },
          fontFamily: 'Monaco, Geist, "PingFang SC", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif',
          fontSize: 12,
          lineHeight: 21,
          padding: { top: 16 },
          scrollBeyondLastLine: false,
          smoothScrolling: true,
          wordWrap: 'on',
        }}
        theme={theme}
        value={value}
      />
    </div>
  );
}
