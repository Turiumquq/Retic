import React, { useState } from 'react';
import {
  Activity,
  Code2,
  Eye,
  EyeOff,
  Layers,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { BUILTIN_INDICATORS } from '../engine/builtins.js';
import { isIndicatorVisibleOnTimeframe } from '../../shared/indicatorLayoutUtils.js';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../store/useAppStore.js';
import { useBackdropDismiss } from '../utils/useDismiss.js';

type NavTab = 'overlay' | 'sub' | 'custom' | 'active';

export const IndicatorModal: React.FC = () => {
  const backdropDismiss = useBackdropDismiss();
  const {
    indicatorModalOpen,
    setIndicatorModalOpen,
    slots,
    activeSlotId,
    scripts,
    addBuiltinIndicator,
    addCustomIndicator,
    removeIndicator,
    toggleIndicatorVisibility,
    setEditingIndicator,
    setActiveScriptId,
    setEditorOpen,
    createScript,
  } = useAppStore(
    useShallow((s) => ({
      indicatorModalOpen: s.indicatorModalOpen,
      setIndicatorModalOpen: s.setIndicatorModalOpen,
      slots: s.slots,
      activeSlotId: s.activeSlotId,
      scripts: s.scripts,
      addBuiltinIndicator: s.addBuiltinIndicator,
      addCustomIndicator: s.addCustomIndicator,
      removeIndicator: s.removeIndicator,
      toggleIndicatorVisibility: s.toggleIndicatorVisibility,
      setEditingIndicator: s.setEditingIndicator,
      setActiveScriptId: s.setActiveScriptId,
      setEditorOpen: s.setEditorOpen,
      createScript: s.createScript,
    })),
  );

  const [tab, setTab] = useState<NavTab>('overlay');
  const [search, setSearch] = useState('');

  if (!indicatorModalOpen) return null;

  const activeSlot = slots.find((s) => s.slotId === activeSlotId) ?? slots[0];
  const q = search.trim().toLowerCase();

  const overlayBuiltins = BUILTIN_INDICATORS.filter(
    (b) =>
      b.paneType === 'overlay' &&
      (!q ||
        b.name.toLowerCase().includes(q) ||
        b.title.toLowerCase().includes(q) ||
        b.description.toLowerCase().includes(q)),
  );
  const subBuiltins = BUILTIN_INDICATORS.filter(
    (b) =>
      b.paneType === 'sub' &&
      (!q ||
        b.name.toLowerCase().includes(q) ||
        b.title.toLowerCase().includes(q) ||
        b.description.toLowerCase().includes(q)),
  );
  const filteredScripts = scripts.filter(
    (s) => !q || s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q),
  );

  const navItems: Array<{ key: NavTab; label: string; count: number; icon: React.ReactNode }> = [
    {
      key: 'overlay',
      label: '主图叠加',
      count: overlayBuiltins.length,
      icon: <Layers size={14} />,
    },
    {
      key: 'sub',
      label: '副图指标',
      count: subBuiltins.length,
      icon: <Activity size={14} />,
    },
    {
      key: 'custom',
      label: '我的代码脚本',
      count: scripts.length,
      icon: <Code2 size={14} />,
    },
    {
      key: 'active',
      label: '已叠加指标',
      count: activeSlot.indicators.length,
      icon: <SlidersHorizontal size={14} />,
    },
  ];

  const renderBuiltinList = (items: typeof overlayBuiltins) => (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {items.map((b) => {
        return (
          <div
            key={b.name}
            className="flat-list-row"
            onClick={() => addBuiltinIndicator(activeSlot.slotId, b.name)}
            style={{ cursor: 'pointer' }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <strong style={{ fontSize: 'var(--ui-font-lg)' }}>{b.title}</strong>
              </div>
            </div>
            <span className="pill-btn icon-only" aria-label="叠加">
              <Plus size={14} />
            </span>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="modal-backdrop" {...backdropDismiss(() => setIndicatorModalOpen(false))}>
      <div
        className="modal-card"
        style={{ width: 740, maxWidth: '94vw', height: 540 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span>指标 — {activeSlot.instrument.name}</span>
          <button className="tb-btn" onClick={() => setIndicatorModalOpen(false)} aria-label="关闭">
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            padding: '10px 16px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <Search size={14} color="var(--text-muted)" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索指标"
            style={{
              flex: 1,
              border: 'none',
              background: 'transparent',
              boxShadow: 'none',
              fontSize: 'var(--ui-font-lg)',
            }}
          />
        </div>

        <div style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
          {/* Left Category Sidebar */}
          <div
            style={{
              width: 176,
              minWidth: 176,
              borderRight: '1px solid var(--border-subtle)',
              padding: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              background: 'var(--bg-surface-2)',
            }}
          >
            {navItems.map((n) => (
              <button
                key={n.key}
                onClick={() => setTab(n.key)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 10px',
                  borderRadius: 7,
                  fontSize: 'var(--ui-font-size)',
                  color: tab === n.key ? 'var(--accent-text)' : 'var(--text-secondary)',
                  background: tab === n.key ? 'var(--accent-soft)' : 'transparent',
                  fontWeight: tab === n.key ? 600 : 400,
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  {n.label}
                </span>
              </button>
            ))}
          </div>

          {/* Right Content List */}
          <div className="modal-body" style={{ padding: 14 }}>
            {tab === 'overlay' && renderBuiltinList(overlayBuiltins)}
            {tab === 'sub' && renderBuiltinList(subBuiltins)}

            {tab === 'custom' && (
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    paddingBottom: 8,
                    borderBottom: '1px solid var(--border-subtle)',
                  }}
                >
                  <span />
                  <button
                    className="tb-btn tb-btn-primary" aria-label="新建脚本"
                    onClick={() => {
                      createScript('overlay');
                      setIndicatorModalOpen(false);
                    }}
                  >
                    <Plus size={14} />
                  </button>
                </div>

                {filteredScripts.map((script) => {
                  return (
                    <div key={script.id} className="flat-list-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <strong style={{ fontSize: 'var(--ui-font-lg)' }}>{script.name}</strong>
                      </div>

                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          className="pill-btn icon-only"
                          onClick={() => {
                            setActiveScriptId(script.id);
                            setEditorOpen(true);
                            setIndicatorModalOpen(false);
                          }}
                          aria-label="编辑代码"
                          data-tip="编辑代码"
                        >
                          <Code2 size={14} />
                        </button>
                        <button
                          className="pill-btn icon-only"
                          onClick={() => addCustomIndicator(activeSlot.slotId, script.id)}
                          aria-label="叠加"
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {tab === 'active' && (
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {activeSlot.indicators.length === 0 ? (
                  <div style={{ padding: 36, textAlign: 'center', color: 'var(--text-muted)' }}>
                    未添加指标
                  </div>
                ) : (
                  activeSlot.indicators.map((ind) => {
                    const visibleInTf = isIndicatorVisibleOnTimeframe(
                      ind,
                      activeSlot.timeframe,
                    );
                    return (
                      <div key={ind.instanceId} className="flat-list-row">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <strong style={{ opacity: ind.visible && visibleInTf ? 1 : 0.45 }}>
                            {ind.title}
                          </strong>
                          <span className="mono" style={{ fontSize: 'var(--ui-font-xs)', color: 'var(--text-muted)' }}>
                            {Object.values(ind.params).join(', ')}
                          </span>
                          {!visibleInTf && (
                            <span style={{ fontSize: 'var(--ui-font-xs)', color: 'var(--text-muted)' }}>
                              当前周期隐藏
                            </span>
                          )}
                        </div>

                        <div style={{ display: 'flex', gap: 4 }}>
                          <button
                            className="tb-btn"
                            aria-label={ind.visible ? '隐藏' : '显示'}
                            onClick={() => toggleIndicatorVisibility(activeSlot.slotId, ind.instanceId)}
                          >
                            {ind.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                          </button>
                          <button
                            className="tb-btn"
                            aria-label="设置"
                            onClick={() =>
                              setEditingIndicator({
                                slotId: activeSlot.slotId,
                                instanceId: ind.instanceId,
                              })
                            }
                          >
                            <SlidersHorizontal size={14} />
                          </button>
                          {ind.kind === 'custom' && ind.scriptId && (
                            <button
                              className="tb-btn"
                              onClick={() => {
                                setActiveScriptId(ind.scriptId!);
                                setEditorOpen(true);
                                setIndicatorModalOpen(false);
                              }}
                              aria-label="编辑代码"
                              data-tip="编辑代码"
                            >
                              <Code2 size={14} />
                            </button>
                          )}
                          <button
                            className="tb-btn danger-hover"
                            aria-label="删除"
                            onClick={() => removeIndicator(activeSlot.slotId, ind.instanceId)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
