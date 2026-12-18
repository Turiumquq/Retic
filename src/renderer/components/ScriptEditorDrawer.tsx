import React, { useEffect, useMemo, useRef, useState } from 'react';
import CodeMirror, { defaultLightThemeOption } from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { oneDark } from '@codemirror/theme-one-dark';
import { EditorView } from '@codemirror/view';
import {
  Download,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { Candle, CustomScript } from '../../shared/types.js';
import {
  detectScriptLanguage,
  executeScript,
  extractPineMeta,
  probeScript,
} from '../engine/scriptEngine.js';
import { pineLanguage } from '../engine/pine/highlighter.js';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../store/useAppStore.js';
import { SelectBox } from './SelectBox.js';

const PANE_TYPE_OPTIONS = [
  { value: 'overlay' as const, label: '主图叠加' },
  { value: 'sub' as const, label: '独立副图' },
];

const neutralDarkOverride = EditorView.theme(
  {
    '&': {
      backgroundColor: '#141415',
      color: '#ececed',
    },
    '.cm-gutters': {
      backgroundColor: '#101011',
      color: '#68686d',
      borderRight: '1px solid rgba(255, 255, 255, 0.075)',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(255, 255, 255, 0.035)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'rgba(255, 255, 255, 0.055)',
      color: '#ececed',
    },
    '&.cm-focused .cm-cursor': {
      borderLeftColor: '#ececed',
    },
    '&.cm-focused .cm-selectionBackground, ::selection': {
      backgroundColor: 'rgba(255, 255, 255, 0.14)',
    },
  },
  { dark: true },
);

const neutralLightOverride = EditorView.theme(
  {
    '&': {
      backgroundColor: '#ffffff',
      color: '#141518',
    },
    '.cm-gutters': {
      backgroundColor: '#f7f8fa',
      color: '#909193',
      borderRight: '1px solid #e4e6eb',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(23, 24, 26, 0.035)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'rgba(23, 24, 26, 0.06)',
      color: '#141518',
    },
  },
  { dark: false },
);

const SAMPLE_CANDLES: Candle[] = Array.from({ length: 120 }, (_, i) => {
  const base = 100 + Math.sin(i / 8) * 10 + i * 0.15;
  return {
    timestamp: 1700000000000 + i * 86400000,
    open: base - 0.5,
    high: base + 1.8,
    low: base - 1.6,
    close: base + Math.cos(i / 5) * 1.1,
    volume: 10000 + i * 120,
  };
});

export const ScriptEditorDrawer: React.FC = () => {
  const {
    editorOpen,
    setEditorOpen,
    resolvedTheme,
    scripts,
    activeScriptId,
    setActiveScriptId,
    createScript,
    saveScript,
    deleteScript,
    importScripts,
    addCustomIndicator,
    activeSlotId,
  } = useAppStore(
    useShallow((s) => ({
      editorOpen: s.editorOpen,
      setEditorOpen: s.setEditorOpen,
      resolvedTheme: s.resolvedTheme,
      scripts: s.scripts,
      activeScriptId: s.activeScriptId,
      setActiveScriptId: s.setActiveScriptId,
      createScript: s.createScript,
      saveScript: s.saveScript,
      deleteScript: s.deleteScript,
      importScripts: s.importScripts,
      addCustomIndicator: s.addCustomIndicator,
      activeSlotId: s.activeSlotId,
    })),
  );

  const activeScript = scripts.find((s) => s.id === activeScriptId) ?? scripts[0];

  const [height, setHeight] = useState(310);
  const [draftName, setDraftName] = useState('');
  const [draftPaneType, setDraftPaneType] = useState<'overlay' | 'sub'>('overlay');
  const [draftCode, setDraftCode] = useState('');
  const [dirty, setDirty] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const draggingRef = useRef(false);

  useEffect(() => {
    if (!activeScript) return;
    setDraftName(activeScript.name);
    setDraftPaneType(activeScript.paneType);
    setDraftCode(activeScript.code);
    setDirty(false);
  }, [activeScript?.id]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!draggingRef.current) return;
      const next = Math.max(220, Math.min(580, window.innerHeight - e.clientY));
      setHeight(next);
    };
    const onUp = () => {
      draggingRef.current = false;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  const detectedLanguage = useMemo(
    () => detectScriptLanguage(draftCode),
    [draftCode],
  );

  const editorExtensions = useMemo(
    () => [detectedLanguage === 'pine' ? pineLanguage : javascript()],
    [detectedLanguage],
  );

  const compilePreview = useMemo(() => {
    if (detectedLanguage === 'pine') {
      return probeScript(draftCode, 'pine');
    }
    const res = executeScript(draftCode, SAMPLE_CANDLES);
    return res.ok
      ? { ok: true as const, language: 'js' as const, inputs: res.inputs }
      : { ok: false as const, language: 'js' as const, inputs: [], error: res.error, line: res.line };
  }, [draftCode, detectedLanguage]);

  if (!editorOpen) return null;

  const handleCodeChange = (val: string) => {
    setDraftCode(val);
    setDirty(true);
    if (detectScriptLanguage(val) === 'pine') {
      const meta = extractPineMeta(val);
      if (meta.title && (/^自定义指标\s*\d*$/.test(draftName.trim()) || !draftName.trim())) {
        setDraftName(meta.title);
      }
      if (typeof meta.overlay === 'boolean') {
        const nextPane = meta.overlay ? 'overlay' : 'sub';
        if (nextPane !== draftPaneType) {
          setDraftPaneType(nextPane);
        }
      }
    }
  };

  const handleSave = () => {
    if (!activeScript) return;
    const lang = detectScriptLanguage(draftCode);
    const pineMeta = lang === 'pine' ? extractPineMeta(draftCode) : null;
    const updated: CustomScript = {
      ...activeScript,
      name: draftName.trim() || pineMeta?.title || '未命名指标',
      paneType: draftPaneType,
      language: lang,
      code: draftCode,
      updatedAt: Date.now(),
    };
    saveScript(updated);
    setDirty(false);
    setStatusNote('已保存并实时刷新图表');
    setTimeout(() => setStatusNote(null), 2000);
  };

  const handleApplyToChart = () => {
    if (!activeScript) return;
    handleSave();
    addCustomIndicator(activeSlotId, activeScript.id);
  };

  const handleExport = async () => {
    const ok = await window.tradingAPI.exportScriptsJson(scripts);
    if (ok) {
      setStatusNote('已导出脚本备份 JSON');
      setTimeout(() => setStatusNote(null), 2000);
    }
  };

  const handleImport = async () => {
    try {
      const list = await window.tradingAPI.importScriptsJson();
      if (list && list.length > 0) {
        importScripts(list);
        setStatusNote(`已导入 ${list.length} 个脚本`);
        setTimeout(() => setStatusNote(null), 2000);
      }
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : '导入失败');
    }
  };

  return (
    <section
      className="editor-drawer"
      style={{ height }}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          handleSave();
        }
      }}
    >
      <div
        className="editor-resizer"
        onMouseDown={() => {
          draggingRef.current = true;
        }}
      />

      <div className="editor-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <strong style={{ fontSize: 'var(--ui-font-sm)', color: 'var(--text-secondary)' }}>脚本</strong>
          {activeScript && (
            <>
              <input
                value={draftName}
                onChange={(e) => {
                  setDraftName(e.target.value);
                  setDirty(true);
                }}
                style={{ width: 170, padding: '3px 8px', fontSize: 'var(--ui-font-sm)' }}
                placeholder="指标名称"
              />
              <SelectBox
                className="script-pane-select"
                options={PANE_TYPE_OPTIONS}
                value={draftPaneType}
                onChange={(v) => {
                  setDraftPaneType(v);
                  setDirty(true);
                }}
                ariaLabel="显示位置"
              />
            </>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            className="tb-btn tb-btn-primary"
            style={{ height: 26 }}
            onClick={handleSave}
            disabled={!activeScript}
          >
            <span>{dirty ? '保存并应用*' : '保存并应用'}</span>
          </button>

          <button
            className="pill-btn"
            style={{ height: 26 }}
            onClick={handleApplyToChart}
            disabled={!activeScript}
          >
            <span>叠加到图表</span>
          </button>

          <button
            className="tb-btn"
            style={{ height: 26 }}
            onClick={() => setEditorOpen(false)}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="editor-body">
        <div className="editor-script-list">
          <div
            style={{
              padding: '6px 8px',
              borderBottom: '1px solid var(--border-subtle)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 4,
            }}
          >
            <button
              className="tb-btn tb-btn-soft"
              style={{ height: 24, fontSize: 'var(--ui-font-xs)', flex: 1, justifyContent: 'center' }}
              onClick={() => createScript('overlay')}
              aria-label="新建脚本"
            >
              <Plus size={14} />
            </button>
            <button
              className="tb-btn"
              style={{ height: 24, padding: '0 6px' }}
              onClick={() => void handleImport()}
              data-tip="导入"
            >
              <Upload size={12} />
            </button>
            <button
              className="tb-btn"
              style={{ height: 24, padding: '0 6px' }}
              onClick={() => void handleExport()}
              data-tip="导出全部"
            >
              <Download size={12} />
            </button>
          </div>

          <div style={{ flex: 1, overflowY: 'auto' }}>
            {scripts.map((s) => {
              const selected = s.id === activeScript?.id;
              return (
                <div
                  key={s.id}
                  onClick={() => setActiveScriptId(s.id)}
                  style={{
                    padding: '7px 10px',
                    cursor: 'pointer',
                    background: selected ? 'var(--accent-soft)' : 'transparent',
                    borderBottom: '1px solid var(--border-row)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 4,
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        fontSize: 'var(--ui-font-sm)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        color: selected ? 'var(--accent-text)' : 'var(--text-primary)',
                        fontWeight: selected ? 600 : 400,
                      }}
                    >
                      {s.name}
                    </div>
                  </div>
                  {scripts.length > 1 && (
                    <button
                      className="ind-chip-action del"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteScript(s.id);
                      }}
                    >
                      <Trash2 size={11} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="editor-code-area">
          {activeScript ? (
            <CodeMirror
              value={draftCode}
              height="100%"
              theme={
                resolvedTheme === 'dark'
                  ? [oneDark, neutralDarkOverride]
                  : [defaultLightThemeOption, neutralLightOverride]
              }
              extensions={editorExtensions}
              onChange={handleCodeChange}
              style={{ height: '100%', fontSize: 'var(--ui-font-size)' }}
            />
          ) : (
            <div style={{ padding: 20, color: 'var(--text-muted)' }}>未选择脚本</div>
          )}
        </div>
      </div>

      <div className="editor-statusbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {compilePreview.ok ? (
            <span style={{ color: 'var(--success)' }}>
              {detectedLanguage === 'pine'
                ? `Pine v${compilePreview.pineVersion ?? 5} · 校验通过`
                : 'JS · 校验通过'}
            </span>
          ) : (
            <span style={{ color: 'var(--danger-text)' }}>
              {compilePreview.line ? `第 ${compilePreview.line} 行：` : ''}
              {compilePreview.error}
            </span>
          )}
        </div>
        <div style={{ color: 'var(--text-muted)' }}>
          {statusNote}
        </div>
      </div>
    </section>
  );
};
