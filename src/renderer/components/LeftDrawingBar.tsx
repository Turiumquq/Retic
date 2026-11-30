import React, { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { getDrawingKey, useAppStore } from '../store/useAppStore.js';
import {
  AbcdPatternIcon,
  AnchoredVPIcon,
  AnchoredVwapIcon,
  AnnotationIcon,
  ArcShapeIcon,
  ArrowLineIcon,
  ArrowMarkDownIcon,
  ArrowMarkerIcon,
  ArrowMarkLeftIcon,
  ArrowMarkRightIcon,
  ArrowMarkUpIcon,
  BarsPatternIcon,
  BrushToolIcon,
  CalloutIcon,
  CircleShapeIcon,
  ClearDrawingsIcon,
  CrosshairToolIcon,
  CrossLineIcon,
  CurveShapeIcon,
  CyclicLinesIcon,
  CypherPatternIcon,
  DateRangeIcon,
  DisjointChannelIcon,
  DoubleCurveShapeIcon,
  EllipseShapeIcon,
  ElliottCorrectionIcon,
  ElliottDoubleComboIcon,
  ElliottImpulseIcon,
  ElliottTriangleIcon,
  ElliottTripleComboIcon,
  FibChannelIcon,
  FibCirclesIcon,
  FibExtensionIcon,
  FibonacciIcon,
  FibSpeedArcsIcon,
  FibSpeedFanIcon,
  FibSpiralIcon,
  FibTimeZoneIcon,
  FibTrendTimeIcon,
  FibWedgeIcon,
  FixedRangeVPIcon,
  FlagMarkIcon,
  FlatTopBottomIcon,
  FlyoutArrowIcon,
  ForecastIcon,
  GannBoxIcon,
  GannFanIcon,
  GannSquareFixedIcon,
  GannSquareIcon,
  GhostFeedIcon,
  HeadShouldersIcon,
  HighlighterIcon,
  HorizontalLineIcon,
  HorizontalRayIcon,
  InfoLineIcon,
  InsidePitchforkIcon,
  LockDrawingsIcon,
  LongPositionIcon,
  MagnetToolIcon,
  MeasureRulerIcon,
  ModifiedSchiffPitchforkIcon,
  NotePinIcon,
  ParallelChannelIcon,
  PathToolIcon,
  PitchfanIcon,
  PitchforkIcon,
  PolylineShapeIcon,
  PriceChannelIcon,
  PriceLabelIcon,
  PriceLineIcon,
  PriceRangeIcon,
  PriceTagIcon,
  ProjectionArcIcon,
  RayLineIcon,
  RectBoxIcon,
  RegressionTrendIcon,
  RotatedRectIcon,
  SchiffPitchforkIcon,
  ShortPositionIcon,
  SignpostIcon,
  SineLineIcon,
  StayDrawingIcon,
  StraightLineIcon,
  TextNoteIcon,
  ThreeDrivesIcon,
  TimeCyclesIcon,
  TrendAngleIcon,
  TrendSegmentIcon,
  TrianglePatternIcon,
  TriangleShapeIcon,
  VerticalLineIcon,
  VisibilityDrawingsIcon,
  XabcdPatternIcon,
} from './DrawingIcons.js';

interface ToolItem {
  name: string;
  label: string;
  shortcut?: string;
  renderIcon: (size?: number) => React.ReactNode;
}

interface ToolSection {
  title: string;
  items: ToolItem[];
}

type GroupKey =
  | 'lines'
  | 'fibGann'
  | 'patterns'
  | 'prediction'
  | 'shapes'
  | 'annotations';
type FlyoutKey = GroupKey | 'magnet';

interface ToolGroupDef {
  key: GroupKey;
  title: string;
  defaultTool: string;
  sections: ToolSection[];
}

const TOOL_GROUPS: ToolGroupDef[] = [
  {
    key: 'lines',
    title: '趋势线与通道',
    defaultTool: 'segment',
    sections: [
      {
        title: '趋势线',
        items: [
          {
            name: 'segment',
            label: '趋势线段',
            shortcut: 'Alt+T',
            renderIcon: (size = 24) => <TrendSegmentIcon size={size} />,
          },
          {
            name: 'rayLine',
            label: '射线',
            renderIcon: (size = 24) => <RayLineIcon size={size} />,
          },
          {
            name: 'infoLine',
            label: '信息线',
            renderIcon: (size = 24) => <InfoLineIcon size={size} />,
          },
          {
            name: 'straightLine',
            label: '延长线',
            renderIcon: (size = 24) => <StraightLineIcon size={size} />,
          },
          {
            name: 'trendAngle',
            label: '趋势角度',
            renderIcon: (size = 24) => <TrendAngleIcon size={size} />,
          },
          {
            name: 'horizontalStraightLine',
            label: '水平线',
            shortcut: 'Alt+H',
            renderIcon: (size = 24) => <HorizontalLineIcon size={size} />,
          },
          {
            name: 'horizontalRayLine',
            label: '水平射线',
            shortcut: 'Alt+J',
            renderIcon: (size = 24) => <HorizontalRayIcon size={size} />,
          },
          {
            name: 'priceLine',
            label: '价格线',
            renderIcon: (size = 24) => <PriceLineIcon size={size} />,
          },
          {
            name: 'verticalStraightLine',
            label: '垂直线',
            shortcut: 'Alt+V',
            renderIcon: (size = 24) => <VerticalLineIcon size={size} />,
          },
          {
            name: 'crossLine',
            label: '十字线',
            shortcut: 'Alt+C',
            renderIcon: (size = 24) => <CrossLineIcon size={size} />,
          },
        ],
      },
      {
        title: '通道',
        items: [
          {
            name: 'parallelStraightLine',
            label: '平行通道',
            renderIcon: (size = 24) => <ParallelChannelIcon size={size} />,
          },
          {
            name: 'priceChannelLine',
            label: '等距价格通道',
            renderIcon: (size = 24) => <PriceChannelIcon size={size} />,
          },
          {
            name: 'regressionTrend',
            label: '回归趋势',
            renderIcon: (size = 24) => <RegressionTrendIcon size={size} />,
          },
          {
            name: 'flatTopBottom',
            label: '平顶 / 平底通道',
            renderIcon: (size = 24) => <FlatTopBottomIcon size={size} />,
          },
          {
            name: 'disjointChannel',
            label: '不相交通道',
            renderIcon: (size = 24) => <DisjointChannelIcon size={size} />,
          },
        ],
      },
      {
        title: '干草叉',
        items: [
          {
            name: 'pitchfork',
            label: '干草叉',
            renderIcon: (size = 24) => <PitchforkIcon size={size} />,
          },
          {
            name: 'schiffPitchfork',
            label: '希夫干草叉',
            renderIcon: (size = 24) => <SchiffPitchforkIcon size={size} />,
          },
          {
            name: 'modifiedSchiffPitchfork',
            label: '调整希夫干草叉',
            renderIcon: (size = 24) => <ModifiedSchiffPitchforkIcon size={size} />,
          },
          {
            name: 'insidePitchfork',
            label: '内部分叉线',
            renderIcon: (size = 24) => <InsidePitchforkIcon size={size} />,
          },
        ],
      },
    ],
  },
  {
    key: 'fibGann',
    title: '斐波那契与江恩',
    defaultTool: 'fibonacciLine',
    sections: [
      {
        title: '斐波那契',
        items: [
          {
            name: 'fibonacciLine',
            label: '斐波那契回撤',
            shortcut: 'Alt+F',
            renderIcon: (size = 24) => <FibonacciIcon size={size} />,
          },
          {
            name: 'fibExtension',
            label: '斐波那契趋势扩展',
            renderIcon: (size = 24) => <FibExtensionIcon size={size} />,
          },
          {
            name: 'fibChannel',
            label: '斐波那契通道',
            renderIcon: (size = 24) => <FibChannelIcon size={size} />,
          },
          {
            name: 'fibTimeZone',
            label: '斐波那契时区',
            renderIcon: (size = 24) => <FibTimeZoneIcon size={size} />,
          },
          {
            name: 'fibSpeedFan',
            label: '斐波那契速度阻力扇',
            renderIcon: (size = 24) => <FibSpeedFanIcon size={size} />,
          },
          {
            name: 'fibTrendTime',
            label: '斐波那契趋势时间',
            renderIcon: (size = 24) => <FibTrendTimeIcon size={size} />,
          },
          {
            name: 'fibCircles',
            label: '斐波那契圈',
            renderIcon: (size = 24) => <FibCirclesIcon size={size} />,
          },
          {
            name: 'fibSpiral',
            label: '斐波那契螺旋',
            renderIcon: (size = 24) => <FibSpiralIcon size={size} />,
          },
          {
            name: 'fibSpeedArcs',
            label: '斐波那契速度阻力弧',
            renderIcon: (size = 24) => <FibSpeedArcsIcon size={size} />,
          },
          {
            name: 'fibWedge',
            label: '斐波那契楔形',
            renderIcon: (size = 24) => <FibWedgeIcon size={size} />,
          },
          {
            name: 'pitchfan',
            label: '倾斜扇形',
            renderIcon: (size = 24) => <PitchfanIcon size={size} />,
          },
        ],
      },
      {
        title: '江恩',
        items: [
          {
            name: 'gannBox',
            label: '江恩箱',
            renderIcon: (size = 24) => <GannBoxIcon size={size} />,
          },
          {
            name: 'gannSquareFixed',
            label: '固定江恩正方',
            renderIcon: (size = 24) => <GannSquareFixedIcon size={size} />,
          },
          {
            name: 'gannSquare',
            label: '江恩正方',
            renderIcon: (size = 24) => <GannSquareIcon size={size} />,
          },
          {
            name: 'gannFan',
            label: '江恩扇',
            renderIcon: (size = 24) => <GannFanIcon size={size} />,
          },
        ],
      },
    ],
  },
  {
    key: 'patterns',
    title: '形态与波浪',
    defaultTool: 'xabcdPattern',
    sections: [
      {
        title: '形态',
        items: [
          {
            name: 'xabcdPattern',
            label: 'XABCD 形态',
            renderIcon: (size = 24) => <XabcdPatternIcon size={size} />,
          },
          {
            name: 'cypherPattern',
            label: 'Cypher 赛福形态',
            renderIcon: (size = 24) => <CypherPatternIcon size={size} />,
          },
          {
            name: 'abcdPattern',
            label: 'ABCD 形态',
            renderIcon: (size = 24) => <AbcdPatternIcon size={size} />,
          },
          {
            name: 'trianglePattern',
            label: '三角形形态',
            renderIcon: (size = 24) => <TrianglePatternIcon size={size} />,
          },
          {
            name: 'threeDrivesPattern',
            label: '三驱动形态',
            renderIcon: (size = 24) => <ThreeDrivesIcon size={size} />,
          },
          {
            name: 'headShouldersPattern',
            label: '头肩形态',
            renderIcon: (size = 24) => <HeadShouldersIcon size={size} />,
          },
        ],
      },
      {
        title: '艾略特波浪',
        items: [
          {
            name: 'elliottImpulse',
            label: '驱动浪 (12345)',
            renderIcon: (size = 24) => <ElliottImpulseIcon size={size} />,
          },
          {
            name: 'elliottCorrection',
            label: '调整浪 (ABC)',
            renderIcon: (size = 24) => <ElliottCorrectionIcon size={size} />,
          },
          {
            name: 'elliottTriangle',
            label: '三角浪 (ABCDE)',
            renderIcon: (size = 24) => <ElliottTriangleIcon size={size} />,
          },
          {
            name: 'elliottDoubleCombo',
            label: '双重联合浪 (WXY)',
            renderIcon: (size = 24) => <ElliottDoubleComboIcon size={size} />,
          },
          {
            name: 'elliottTripleCombo',
            label: '三重联合浪 (WXYXZ)',
            renderIcon: (size = 24) => <ElliottTripleComboIcon size={size} />,
          },
        ],
      },
      {
        title: '周期',
        items: [
          {
            name: 'cyclicLines',
            label: '循环周期线',
            renderIcon: (size = 24) => <CyclicLinesIcon size={size} />,
          },
          {
            name: 'timeCycles',
            label: '时间周期弧',
            renderIcon: (size = 24) => <TimeCyclesIcon size={size} />,
          },
          {
            name: 'sineLine',
            label: '正弦波',
            renderIcon: (size = 24) => <SineLineIcon size={size} />,
          },
        ],
      },
    ],
  },
  {
    key: 'prediction',
    title: '预测与测量',
    defaultTool: 'longPosition',
    sections: [
      {
        title: '预测',
        items: [
          {
            name: 'longPosition',
            label: '多头仓位',
            renderIcon: (size = 24) => <LongPositionIcon size={size} />,
          },
          {
            name: 'shortPosition',
            label: '空头仓位',
            renderIcon: (size = 24) => <ShortPositionIcon size={size} />,
          },
          {
            name: 'forecast',
            label: '仓位预测',
            renderIcon: (size = 24) => <ForecastIcon size={size} />,
          },
          {
            name: 'barsPattern',
            label: 'K线形态',
            renderIcon: (size = 24) => <BarsPatternIcon size={size} />,
          },
          {
            name: 'ghostFeed',
            label: '模拟K线',
            renderIcon: (size = 24) => <GhostFeedIcon size={size} />,
          },
          {
            name: 'projectionArc',
            label: '扇形',
            renderIcon: (size = 24) => <ProjectionArcIcon size={size} />,
          },
        ],
      },
      {
        title: '基于成交量',
        items: [
          {
            name: 'anchoredVwap',
            label: '锚定 VWAP',
            renderIcon: (size = 24) => <AnchoredVwapIcon size={size} />,
          },
          {
            name: 'fixedRangeVolumeProfile',
            label: '固定范围成交量分布图',
            renderIcon: (size = 24) => <FixedRangeVPIcon size={size} />,
          },
          {
            name: 'anchoredVolumeProfile',
            label: '锚定成交量分布图',
            renderIcon: (size = 24) => <AnchoredVPIcon size={size} />,
          },
        ],
      },
      {
        title: '测量',
        items: [
          {
            name: 'priceRange',
            label: '价格范围',
            renderIcon: (size = 24) => <PriceRangeIcon size={size} />,
          },
          {
            name: 'dateRange',
            label: '日期范围',
            renderIcon: (size = 24) => <DateRangeIcon size={size} />,
          },
          {
            name: 'measureRange',
            label: '日期和价格范围',
            shortcut: 'Alt+M',
            renderIcon: (size = 24) => <MeasureRulerIcon size={size} />,
          },
        ],
      },
    ],
  },
  {
    key: 'shapes',
    title: '画笔与几何图形',
    defaultTool: 'rectBox',
    sections: [
      {
        title: '画笔',
        items: [
          {
            name: 'brush',
            label: '自由画笔',
            renderIcon: (size = 24) => <BrushToolIcon size={size} />,
          },
          {
            name: 'highlighter',
            label: '荧光笔',
            renderIcon: (size = 24) => <HighlighterIcon size={size} />,
          },
        ],
      },
      {
        title: '箭头',
        items: [
          {
            name: 'arrowLine',
            label: '箭头线',
            renderIcon: (size = 24) => <ArrowLineIcon size={size} />,
          },
          {
            name: 'arrowMarker',
            label: '箭头标记',
            renderIcon: (size = 24) => <ArrowMarkerIcon size={size} />,
          },
          {
            name: 'arrowMarkUp',
            label: '向上箭头',
            renderIcon: (size = 24) => <ArrowMarkUpIcon size={size} />,
          },
          {
            name: 'arrowMarkDown',
            label: '向下箭头',
            renderIcon: (size = 24) => <ArrowMarkDownIcon size={size} />,
          },
          {
            name: 'arrowMarkLeft',
            label: '向左箭头',
            renderIcon: (size = 24) => <ArrowMarkLeftIcon size={size} />,
          },
          {
            name: 'arrowMarkRight',
            label: '向右箭头',
            renderIcon: (size = 24) => <ArrowMarkRightIcon size={size} />,
          },
        ],
      },
      {
        title: '几何图形',
        items: [
          {
            name: 'rectBox',
            label: '矩形',
            shortcut: 'Alt+R',
            renderIcon: (size = 24) => <RectBoxIcon size={size} />,
          },
          {
            name: 'rotatedRect',
            label: '旋转矩形',
            renderIcon: (size = 24) => <RotatedRectIcon size={size} />,
          },
          {
            name: 'pathTool',
            label: '路径',
            renderIcon: (size = 24) => <PathToolIcon size={size} />,
          },
          {
            name: 'circleShape',
            label: '圆',
            renderIcon: (size = 24) => <CircleShapeIcon size={size} />,
          },
          {
            name: 'ellipseShape',
            label: '椭圆',
            renderIcon: (size = 24) => <EllipseShapeIcon size={size} />,
          },
          {
            name: 'polylineShape',
            label: '多边形',
            renderIcon: (size = 24) => <PolylineShapeIcon size={size} />,
          },
          {
            name: 'triangleShape',
            label: '三角形',
            renderIcon: (size = 24) => <TriangleShapeIcon size={size} />,
          },
          {
            name: 'arcShape',
            label: '弧形',
            renderIcon: (size = 24) => <ArcShapeIcon size={size} />,
          },
          {
            name: 'curveShape',
            label: '曲线',
            renderIcon: (size = 24) => <CurveShapeIcon size={size} />,
          },
          {
            name: 'doubleCurveShape',
            label: '双曲线',
            renderIcon: (size = 24) => <DoubleCurveShapeIcon size={size} />,
          },
        ],
      },
    ],
  },
  {
    key: 'annotations',
    title: '文字与标注',
    defaultTool: 'textNote',
    sections: [
      {
        title: '文字',
        items: [
          {
            name: 'textNote',
            label: '文字',
            renderIcon: (size = 24) => <TextNoteIcon size={size} />,
          },
          {
            name: 'simpleAnnotation',
            label: '文字气泡标注',
            renderIcon: (size = 24) => <AnnotationIcon size={size} />,
          },
          {
            name: 'notePin',
            label: '注释便签',
            renderIcon: (size = 24) => <NotePinIcon size={size} />,
          },
          {
            name: 'signpost',
            label: '指示牌',
            renderIcon: (size = 24) => <SignpostIcon size={size} />,
          },
          {
            name: 'callout',
            label: '对话框标注',
            renderIcon: (size = 24) => <CalloutIcon size={size} />,
          },
        ],
      },
      {
        title: '价签与标记',
        items: [
          {
            name: 'priceLabel',
            label: '价签',
            renderIcon: (size = 24) => <PriceLabelIcon size={size} />,
          },
          {
            name: 'simpleTag',
            label: '价格标签线',
            renderIcon: (size = 24) => <PriceTagIcon size={size} />,
          },
          {
            name: 'flagMark',
            label: '旗形标记',
            renderIcon: (size = 24) => <FlagMarkIcon size={size} />,
          },
        ],
      },
    ],
  },
];

const MEASURE_TOOL: ToolItem = {
  name: 'measureRange',
  label: '涨跌幅测距尺',
  shortcut: 'Alt+M',
  renderIcon: (size = 24) => <MeasureRulerIcon size={size} />,
};

const MAGNET_OPTIONS: Array<{
  mode: 'normal' | 'weak_magnet' | 'strong_magnet';
  label: string;
  strong?: boolean;
}> = [
  { mode: 'normal', label: '关闭吸附' },
  { mode: 'weak_magnet', label: '弱吸附' },
  { mode: 'strong_magnet', label: '强吸附', strong: true },
];

const GROUP_MAP: Record<GroupKey, ToolGroupDef> = {
  lines: TOOL_GROUPS[0],
  fibGann: TOOL_GROUPS[1],
  patterns: TOOL_GROUPS[2],
  prediction: TOOL_GROUPS[3],
  shapes: TOOL_GROUPS[4],
  annotations: TOOL_GROUPS[5],
};

function getGroupItems(group: ToolGroupDef): ToolItem[] {
  return group.sections.flatMap((s) => s.items);
}

function findGroupForTool(toolName: string): GroupKey | null {
  for (const g of TOOL_GROUPS) {
    if (getGroupItems(g).some((item) => item.name === toolName)) {
      return g.key;
    }
  }
  return null;
}

export const LeftDrawingBar: React.FC = () => {
  const {
    slots,
    activeSlotId,
    drawings,
    activeDrawingTool,
    magnetMode,
    stayInDrawingMode,
    drawingsLocked,
    drawingsVisible,
    setActiveDrawingTool,
    setMagnetMode,
    cycleMagnetMode,
    toggleStayInDrawingMode,
    toggleDrawingsLocked,
    toggleDrawingsVisible,
    dispatchDrawingCommand,
  } = useAppStore(
    useShallow((s) => ({
      slots: s.slots,
      activeSlotId: s.activeSlotId,
      drawings: s.drawings,
      activeDrawingTool: s.activeDrawingTool,
      magnetMode: s.magnetMode,
      stayInDrawingMode: s.stayInDrawingMode,
      drawingsLocked: s.drawingsLocked,
      drawingsVisible: s.drawingsVisible,
      setActiveDrawingTool: s.setActiveDrawingTool,
      setMagnetMode: s.setMagnetMode,
      cycleMagnetMode: s.cycleMagnetMode,
      toggleStayInDrawingMode: s.toggleStayInDrawingMode,
      toggleDrawingsLocked: s.toggleDrawingsLocked,
      toggleDrawingsVisible: s.toggleDrawingsVisible,
      dispatchDrawingCommand: s.dispatchDrawingCommand,
    })),
  );

  const railRef = useRef<HTMLElement | null>(null);
  const [openFlyout, setOpenFlyout] = useState<{
    key: FlyoutKey;
    left: number;
    top: number;
    maxHeight: number;
  } | null>(null);

  const [selectedByGroup, setSelectedByGroup] = useState<Record<GroupKey, string>>({
    lines: GROUP_MAP.lines.defaultTool,
    fibGann: GROUP_MAP.fibGann.defaultTool,
    patterns: GROUP_MAP.patterns.defaultTool,
    prediction: GROUP_MAP.prediction.defaultTool,
    shapes: GROUP_MAP.shapes.defaultTool,
    annotations: GROUP_MAP.annotations.defaultTool,
  });

  // Sync group button preview icon whenever activeDrawingTool changes (e.g. via shortcut)
  useEffect(() => {
    if (!activeDrawingTool) return;
    const gKey = findGroupForTool(activeDrawingTool);
    if (!gKey) return;
    setSelectedByGroup((cur) =>
      cur[gKey] === activeDrawingTool ? cur : { ...cur, [gKey]: activeDrawingTool },
    );
  }, [activeDrawingTool]);

  // Close flyout on outside click or Escape
  useEffect(() => {
    if (!openFlyout) return;
    const onPointerDown = (e: MouseEvent) => {
      if (railRef.current && !railRef.current.contains(e.target as Node)) {
        setOpenFlyout(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenFlyout(null);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openFlyout]);

  const activeSlot = slots.find((s) => s.slotId === activeSlotId) ?? slots[0];
  const drawingCount = activeSlot
    ? (drawings[getDrawingKey(activeSlot)]?.length ?? 0)
    : 0;

  const magnetLabel =
    magnetMode === 'normal'
      ? '磁铁吸附：关闭'
      : magnetMode === 'weak_magnet'
        ? '磁铁吸附：弱吸附'
        : '磁铁吸附：强吸附高低点';

  const toggleFlyoutForSlot = (key: FlyoutKey, triggerEl: HTMLElement, estItems = 12) => {
    if (openFlyout?.key === key) {
      setOpenFlyout(null);
      return;
    }
    const slotEl = triggerEl.closest('.rail-slot') ?? triggerEl;
    const rect = slotEl.getBoundingClientRect();
    const maxHeight = Math.max(240, window.innerHeight - 68);
    const estHeight = Math.min(maxHeight, estItems * 36 + 52);
    const clampedTop = Math.max(
      48,
      Math.min(rect.top - 4, window.innerHeight - estHeight - 16),
    );
    setOpenFlyout({
      key,
      left: rect.right + 8,
      top: clampedTop,
      maxHeight,
    });
  };

  const selectTool = (toolName: string, toggleOff = false) => {
    setOpenFlyout(null);
    if (toggleOff && activeDrawingTool === toolName) {
      setActiveDrawingTool(null);
      return;
    }
    const gKey = findGroupForTool(toolName);
    if (gKey) {
      setSelectedByGroup((cur) => ({ ...cur, [gKey]: toolName }));
    }
    setActiveDrawingTool(toolName);
  };

  const renderGroupSlot = (groupKey: GroupKey) => {
    const group = GROUP_MAP[groupKey];
    const allItems = getGroupItems(group);
    const currentToolName = selectedByGroup[groupKey] || group.defaultTool;
    const currentTool =
      allItems.find((item) => item.name === currentToolName) ?? allItems[0];
    const isGroupActive = allItems.some((item) => item.name === activeDrawingTool);
    const isOpen = openFlyout?.key === groupKey;
    const tooltipText = currentTool.shortcut
      ? `${currentTool.label} (${currentTool.shortcut})`
      : currentTool.label;

    return (
      <div
        key={groupKey}
        className={`rail-slot ${isOpen ? 'flyout-open' : ''}`}
      >
        <button
          className={`rail-btn ${isGroupActive ? 'active' : ''}`}
          onClick={() => selectTool(currentTool.name, true)}
          onContextMenu={(e) => {
            e.preventDefault();
            toggleFlyoutForSlot(groupKey, e.currentTarget, allItems.length + group.sections.length);
          }}
          data-tooltip={tooltipText}
        >
          {currentTool.renderIcon(24)}
        </button>

        <button
          className="rail-chevron-btn"
          onClick={(e) => {
            e.stopPropagation();
            toggleFlyoutForSlot(groupKey, e.currentTarget, allItems.length + group.sections.length);
          }}
          aria-label={`展开${group.title}`}
        >
          <FlyoutArrowIcon size={8} />
        </button>

        {isOpen && openFlyout && (
          <div
            className="rail-flyout"
            style={{
              position: 'fixed',
              left: openFlyout.left,
              top: openFlyout.top,
              maxHeight: openFlyout.maxHeight,
            }}
          >
            {group.sections.map((section, sIdx) => (
              <React.Fragment key={section.title}>
                {sIdx > 0 && <div className="rail-flyout-divider" />}
                <div className="rail-flyout-section-title">{section.title}</div>
                {section.items.map((item) => {
                  const selected = activeDrawingTool === item.name;
                  return (
                    <button
                      key={item.name}
                      className={`rail-flyout-item ${selected ? 'active' : ''}`}
                      onClick={() => selectTool(item.name, false)}
                    >
                      <span className="rail-flyout-icon">{item.renderIcon(22)}</span>
                      <span className="rail-flyout-label">{item.label}</span>
                      {item.shortcut && (
                        <span className="rail-flyout-kbd mono">{item.shortcut}</span>
                      )}
                    </button>
                  );
                })}
              </React.Fragment>
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderDirectSlot = (tool: ToolItem) => {
    const isActive = activeDrawingTool === tool.name;
    const tooltipText = tool.shortcut ? `${tool.label} (${tool.shortcut})` : tool.label;
    return (
      <div key={tool.name} className="rail-slot">
        <button
          className={`rail-btn ${isActive ? 'active' : ''}`}
          onClick={() => selectTool(tool.name, true)}
          data-tooltip={tooltipText}
        >
          {tool.renderIcon(24)}
        </button>
      </div>
    );
  };

  return (
    <aside
      ref={railRef}
      className={`left-rail ${openFlyout !== null ? 'has-flyout' : ''}`}
    >
      {/* Crosshair / Selection cursor */}
      <div className="rail-slot">
        <button
          className={`rail-btn ${activeDrawingTool === null ? 'active' : ''}`}
          onClick={() => {
            setOpenFlyout(null);
            setActiveDrawingTool(null);
            dispatchDrawingCommand(activeSlotId, 'cancelTool');
          }}
          data-tooltip="十字准星 / 选择 (Esc)"
        >
          <CrosshairToolIcon size={24} />
        </button>
      </div>

      <div className="rail-sep" />

      {/* 6 TradingView-parity Drawing Tool Groups + Direct Measure Ruler */}
      {renderGroupSlot('lines')}
      {renderGroupSlot('fibGann')}
      {renderGroupSlot('patterns')}
      {renderGroupSlot('prediction')}
      {renderGroupSlot('shapes')}
      {renderGroupSlot('annotations')}
      {renderDirectSlot(MEASURE_TOOL)}

      <div className="rail-sep" />

      {/* Magnet Mode with Submenu */}
      <div className={`rail-slot ${openFlyout?.key === 'magnet' ? 'flyout-open' : ''}`}>
        <button
          className={`rail-btn ${magnetMode !== 'normal' ? 'active' : ''}`}
          onClick={() => {
            setOpenFlyout(null);
            cycleMagnetMode();
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            toggleFlyoutForSlot('magnet', e.currentTarget, 4);
          }}
          data-tooltip={magnetLabel}
        >
          <MagnetToolIcon size={24} strong={magnetMode === 'strong_magnet'} />
        </button>

        <button
          className="rail-chevron-btn"
          onClick={(e) => {
            e.stopPropagation();
            toggleFlyoutForSlot('magnet', e.currentTarget, 4);
          }}
          aria-label="选择磁铁吸附模式"
        >
          <FlyoutArrowIcon size={8} />
        </button>

        {openFlyout?.key === 'magnet' && (
          <div
            className="rail-flyout"
            style={{
              position: 'fixed',
              left: openFlyout.left,
              top: openFlyout.top,
              maxHeight: openFlyout.maxHeight,
            }}
          >
            <div className="rail-flyout-title">磁铁吸附</div>
            {MAGNET_OPTIONS.map((opt) => {
              const selected = magnetMode === opt.mode;
              return (
                <button
                  key={opt.mode}
                  className={`rail-flyout-item ${selected ? 'active' : ''}`}
                  onClick={() => {
                    setMagnetMode(opt.mode);
                    setOpenFlyout(null);
                  }}
                >
                  <span className="rail-flyout-icon">
                    <MagnetToolIcon size={22} strong={Boolean(opt.strong)} />
                  </span>
                  <span className="rail-flyout-label">{opt.label}</span>
                  {selected && (
                    <span className="rail-flyout-check">
                      <Check size={15} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Continuous Drawing Mode */}
      <div className="rail-slot">
        <button
          className={`rail-btn ${stayInDrawingMode ? 'active' : ''}`}
          onClick={() => {
            setOpenFlyout(null);
            toggleStayInDrawingMode();
          }}
          data-tooltip="连续画线模式"
        >
          <StayDrawingIcon size={24} />
        </button>
      </div>

      {/* Lock All Drawings */}
      <div className="rail-slot">
        <button
          className={`rail-btn ${drawingsLocked ? 'warn-active' : ''}`}
          onClick={() => {
            setOpenFlyout(null);
            toggleDrawingsLocked();
          }}
          data-tooltip={drawingsLocked ? '解锁全部画线' : '锁定全部画线'}
        >
          <LockDrawingsIcon size={24} locked={drawingsLocked} />
        </button>
      </div>

      {/* Show / Hide All Drawings */}
      <div className="rail-slot">
        <button
          className={`rail-btn ${!drawingsVisible ? 'warn-active' : ''}`}
          onClick={() => {
            setOpenFlyout(null);
            toggleDrawingsVisible();
          }}
          data-tooltip={drawingsVisible ? '隐藏全部画线' : '显示全部画线'}
        >
          <VisibilityDrawingsIcon size={24} visible={drawingsVisible} />
        </button>
      </div>

      <div className="rail-sep" />

      {/* Clear All Drawings on Active Chart */}
      <div className="rail-slot">
        <button
          className="rail-btn danger"
          onClick={() => {
            setOpenFlyout(null);
            setActiveDrawingTool(null);
            dispatchDrawingCommand(activeSlotId, 'clear');
          }}
          data-tooltip="清空当前图表画线"
        >
          <ClearDrawingsIcon size={24} />
          {drawingCount > 0 && (
            <span className="rail-count-badge mono">{drawingCount}</span>
          )}
        </button>
      </div>
    </aside>
  );
};
