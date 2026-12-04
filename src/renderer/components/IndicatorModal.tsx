import React, { useMemo, useState } from 'react';
import {
  Code2,
  Plus,
  Search,
  Star,
  User,
  X,
} from 'lucide-react';
import { BUILTIN_INDICATORS } from '../engine/builtins.js';
import {
  FUNDAMENTAL_CATEGORY_LABELS,
  FUNDAMENTAL_INDICATORS,
  type FundamentalCategory,
} from '../engine/fundamentalIndicators.js';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../store/useAppStore.js';
import { useBackdropDismiss } from '../utils/useDismiss.js';

type NavTab = 'favorites' | 'scripts' | 'technical' | 'fundamental';

const TechnicalNavIcon: React.FC = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 13l4.5-4.5 4 3.5L21 5.5" />
    <path d="M4 20v-3" />
    <path d="M8 20v-5" />
    <path d="M12 20v-4" />
    <path d="M16 20v-7" />
    <path d="M20 20v-6" />
  </svg>
);

const FundamentalNavIcon: React.FC = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="13" width="5" height="7" rx="0.8" />
    <rect x="9.5" y="9" width="5" height="11" rx="0.8" />
    <rect x="16" y="4" width="5" height="16" rx="0.8" />
  </svg>
);

const FUNDAMENTAL_CATEGORIES: Array<{ key: 'all' | FundamentalCategory; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'income', label: FUNDAMENTAL_CATEGORY_LABELS.income },
  { key: 'profitability', label: FUNDAMENTAL_CATEGORY_LABELS.profitability },
  { key: 'valuation', label: FUNDAMENTAL_CATEGORY_LABELS.valuation },
];

export const IndicatorModal: React.FC = () => {
  const backdropDismiss = useBackdropDismiss();
  const {
    indicatorModalOpen,
    setIndicatorModalOpen,
    slots,
    activeSlotId,
    scripts,
    favoriteIndicators,
    addBuiltinIndicator,
    addFundamentalIndicator,
    addCustomIndicator,
    toggleFavoriteIndicator,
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
      favoriteIndicators: s.settings.favoriteIndicators ?? [],
      addBuiltinIndicator: s.addBuiltinIndicator,
      addFundamentalIndicator: s.addFundamentalIndicator,
      addCustomIndicator: s.addCustomIndicator,
      toggleFavoriteIndicator: s.toggleFavoriteIndicator,
      setActiveScriptId: s.setActiveScriptId,
      setEditorOpen: s.setEditorOpen,
      createScript: s.createScript,
    })),
  );

  const [tab, setTab] = useState<NavTab>(() =>
    favoriteIndicators.length > 0 ? 'favorites' : 'technical',
  );
  const [search, setSearch] = useState('');
  const [fundCat, setFundCat] = useState<'all' | FundamentalCategory>('all');

  const activeSlot = slots.find((s) => s.slotId === activeSlotId) ?? slots[0];
  const favSet = useMemo(() => new Set(favoriteIndicators), [favoriteIndicators]);

  const activeCounts = useMemo(() => {
    const map = new Map<string, number>();
    if (!activeSlot) return map;
    for (const ind of activeSlot.indicators) {
      const key =
        ind.kind === 'custom' && ind.scriptId
          ? `custom:${ind.scriptId}`
          : `${ind.kind}:${ind.name}`;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [activeSlot]);

  if (!indicatorModalOpen || !activeSlot) return null;

  const q = search.trim().toLowerCase();
  const supportsFundamentals =
    activeSlot.instrument.market === 'CN_A' ||
    activeSlot.instrument.market === 'HK' ||
    activeSlot.instrument.market === 'US';

  const filteredTechnicals = BUILTIN_INDICATORS.filter(
    (b) =>
      !q ||
      b.name.toLowerCase().includes(q) ||
      b.title.toLowerCase().includes(q) ||
      b.description.toLowerCase().includes(q),
  );

  const filteredFundamentals = FUNDAMENTAL_INDICATORS.filter(
    (f) =>
      (fundCat === 'all' || f.category === fundCat) &&
      (!q ||
        f.name.toLowerCase().includes(q) ||
        f.title.toLowerCase().includes(q) ||
        f.shortTitle.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q)),
  );

  const filteredScripts = scripts.filter(
    (s) => !q || s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q),
  );

  type FavoriteRowItem = {
    favKey: string;
    title: string;
    tag: string;
    scriptId?: string;
    onAdd: () => void;
  };

  const favoriteRows: FavoriteRowItem[] = [];
  for (const key of favoriteIndicators) {
    if (key.startsWith('builtin:')) {
      const name = key.slice('builtin:'.length);
      const b = BUILTIN_INDICATORS.find((item) => item.name === name);
      if (!b) continue;
      if (
        q &&
        !b.name.toLowerCase().includes(q) &&
        !b.title.toLowerCase().includes(q) &&
        !b.description.toLowerCase().includes(q)
      ) {
        continue;
      }
      favoriteRows.push({
        favKey: key,
        title: b.title,
        tag: '技术指标',
        onAdd: () => addBuiltinIndicator(activeSlot.slotId, b.name),
      });
    } else if (key.startsWith('fundamental:')) {
      const name = key.slice('fundamental:'.length);
      const f = FUNDAMENTAL_INDICATORS.find((item) => item.name === name);
      if (!f) continue;
      if (
        q &&
        !f.name.toLowerCase().includes(q) &&
        !f.title.toLowerCase().includes(q) &&
        !f.shortTitle.toLowerCase().includes(q) &&
        !f.description.toLowerCase().includes(q)
      ) {
        continue;
      }
      favoriteRows.push({
        favKey: key,
        title: f.title,
        tag: '基本面',
        onAdd: () => addFundamentalIndicator(activeSlot.slotId, f.name),
      });
    } else if (key.startsWith('custom:')) {
      const scriptId = key.slice('custom:'.length);
      const sc = scripts.find((item) => item.id === scriptId);
      if (!sc) continue;
      if (q && !sc.name.toLowerCase().includes(q) && !sc.code.toLowerCase().includes(q)) {
        continue;
      }
      favoriteRows.push({
        favKey: key,
        title: sc.name,
        tag: '我的脚本',
        scriptId: sc.id,
        onAdd: () => addCustomIndicator(activeSlot.slotId, sc.id),
      });
    }
  }

  const navGroups: Array<{
    group: string;
    items: Array<{ key: NavTab; label: string; icon: React.ReactNode }>;
  }> = [
    {
      group: '个人',
      items: [
        { key: 'favorites', label: '收藏', icon: <Star size={16} strokeWidth={1.75} /> },
        { key: 'scripts', label: '我的脚本', icon: <User size={16} strokeWidth={1.75} /> },
      ],
    },
    {
      group: '内置',
      items: [
        { key: 'technical', label: '技术指标', icon: <TechnicalNavIcon /> },
        { key: 'fundamental', label: '基本面', icon: <FundamentalNavIcon /> },
      ],
    },
  ];

  const renderRow = (opts: {
    key: string;
    favKey: string;
    title: string;
    tag?: string;
    scriptId?: string;
    onAdd: () => void;
  }) => {
    const isFav = favSet.has(opts.favKey);
    const addedCount = activeCounts.get(opts.favKey) ?? 0;
    return (
      <div
        key={opts.key}
        className="ind-lib-row"
        onClick={opts.onAdd}
      >
        <div className="ind-lib-row-left">
          <button
            type="button"
            className={`ind-lib-star ${isFav ? 'is-fav' : ''}`}
            aria-label={isFav ? '取消收藏' : '加入收藏'}
            data-tip={isFav ? '取消收藏' : '加入收藏'}
            onClick={(e) => {
              e.stopPropagation();
              toggleFavoriteIndicator(opts.favKey);
            }}
          >
            <Star
              size={14}
              fill={isFav ? 'currentColor' : 'none'}
              strokeWidth={1.8}
            />
          </button>
          <span className="ind-lib-title">{opts.title}</span>
          {opts.tag && <span className="ind-lib-tag">{opts.tag}</span>}
          {addedCount > 0 && (
            <span className="ind-lib-added-badge">
              {addedCount > 1 ? `已加 ×${addedCount}` : '已加'}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          {opts.scriptId && (
            <button
              type="button"
              className="pill-btn icon-only"
              onClick={(e) => {
                e.stopPropagation();
                setActiveScriptId(opts.scriptId!);
                setEditorOpen(true);
                setIndicatorModalOpen(false);
              }}
              aria-label="编辑代码"
              data-tip="编辑代码"
            >
              <Code2 size={14} />
            </button>
          )}
          <span className="pill-btn icon-only" aria-label="叠加">
            <Plus size={14} />
          </span>
        </div>
      </div>
    );
  };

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
          {search && (
            <button
              type="button"
              className="wl-icon-btn"
              onClick={() => setSearch('')}
              aria-label="清空搜索"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
          {/* Left Grouped Sidebar */}
          <nav className="ind-lib-sidebar" aria-label="指标分类">
            {navGroups.map((grp) => (
              <React.Fragment key={grp.group}>
                <div className="ind-lib-group-title">{grp.group}</div>
                {grp.items.map((n) => (
                  <button
                    key={n.key}
                    type="button"
                    className={`ind-lib-nav-btn ${tab === n.key ? 'active' : ''}`}
                    onClick={() => setTab(n.key)}
                  >
                    <span className="ind-lib-nav-icon">{n.icon}</span>
                    <span>{n.label}</span>
                  </button>
                ))}
              </React.Fragment>
            ))}
          </nav>

          {/* Right Content List */}
          <div className="modal-body" style={{ padding: 12 }}>
            {tab === 'favorites' && (
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {favoriteRows.length === 0 ? (
                  <div className="ind-lib-empty">
                    {q ? '未找到匹配的收藏指标' : '暂无收藏指标，点击任意指标左侧星标即可加入收藏'}
                  </div>
                ) : (
                  favoriteRows.map((row) =>
                    renderRow({
                      key: row.favKey,
                      favKey: row.favKey,
                      title: row.title,
                      tag: row.tag,
                      scriptId: row.scriptId,
                      onAdd: row.onAdd,
                    }),
                  )
                )}
              </div>
            )}

            {tab === 'scripts' && (
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '0 4px 10px',
                    marginBottom: 4,
                    borderBottom: '1px solid var(--border-subtle)',
                  }}
                >
                  <span style={{ fontSize: 'var(--ui-font-xs)', color: 'var(--text-muted)' }}>
                    共 {scripts.length} 个脚本
                  </span>
                  <button
                    type="button"
                    className="tb-btn tb-btn-primary"
                    style={{ gap: 5, padding: '0 10px' }}
                    onClick={() => {
                      createScript('overlay');
                      setIndicatorModalOpen(false);
                    }}
                  >
                    <Plus size={13} />
                    <span>新建脚本</span>
                  </button>
                </div>

                {filteredScripts.length === 0 ? (
                  <div className="ind-lib-empty">
                    {q ? '未找到匹配的脚本' : '暂无自定义脚本'}
                  </div>
                ) : (
                  filteredScripts.map((script) =>
                    renderRow({
                      key: script.id,
                      favKey: `custom:${script.id}`,
                      title: script.name,
                      scriptId: script.id,
                      onAdd: () => addCustomIndicator(activeSlot.slotId, script.id),
                    }),
                  )
                )}
              </div>
            )}

            {tab === 'technical' && (
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {filteredTechnicals.length === 0 ? (
                  <div className="ind-lib-empty">未找到匹配的技术指标</div>
                ) : (
                  filteredTechnicals.map((b) =>
                    renderRow({
                      key: b.name,
                      favKey: `builtin:${b.name}`,
                      title: b.title,
                      onAdd: () => addBuiltinIndicator(activeSlot.slotId, b.name),
                    }),
                  )
                )}
              </div>
            )}

            {tab === 'fundamental' && (
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <div className="ind-lib-cat-bar">
                  {FUNDAMENTAL_CATEGORIES.map((c) => (
                    <button
                      key={c.key}
                      type="button"
                      className={`pill-btn ${fundCat === c.key ? 'active' : ''}`}
                      style={{ padding: '2px 10px', fontSize: 'var(--ui-font-xs)' }}
                      onClick={() => setFundCat(c.key)}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>

                {!supportsFundamentals && (
                  <div className="ind-lib-hint">
                    当前品种暂不支持基本面数据，添加后切换至 A股 / 港股 / 美股 即可自动绘制下方指标
                  </div>
                )}

                {filteredFundamentals.length === 0 ? (
                  <div className="ind-lib-empty">未找到匹配的基本面指标</div>
                ) : (
                  filteredFundamentals.map((f) =>
                    renderRow({
                      key: f.name,
                      favKey: `fundamental:${f.name}`,
                      title: f.title,
                      tag: f.defaultDisplayStyle === 'bar' ? '柱状副图' : '折线副图',
                      onAdd: () => addFundamentalIndicator(activeSlot.slotId, f.name),
                    }),
                  )
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
