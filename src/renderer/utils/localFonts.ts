/** Chinese names of common system fonts; `queryLocalFonts` only gives the English family. */
const CJK_FONT_NAMES: Record<string, string> = {
  'Microsoft YaHei': '微软雅黑',
  'Microsoft YaHei UI': '微软雅黑 UI',
  'Microsoft JhengHei': '微软正黑体',
  'Microsoft JhengHei UI': '微软正黑体 UI',
  SimSun: '宋体',
  NSimSun: '新宋体',
  'SimSun-ExtB': '宋体-ExtB',
  SimHei: '黑体',
  KaiTi: '楷体',
  FangSong: '仿宋',
  DengXian: '等线',
  'DengXian Light': '等线 Light',
  YouYuan: '幼圆',
  LiSu: '隶书',
  STXihei: '华文细黑',
  STKaiti: '华文楷体',
  STSong: '华文宋体',
  STFangsong: '华文仿宋',
  STZhongsong: '华文中宋',
  STHeiti: '华文黑体',
  STXingkai: '华文行楷',
  STLiti: '华文隶书',
  STXinwei: '华文新魏',
  STCaiyun: '华文彩云',
  STHupo: '华文琥珀',
  FZShuTi: '方正舒体',
  FZYaoTi: '方正姚体',
  MiSans: 'MiSans',
  'HarmonyOS Sans SC': '鸿蒙黑体',
  'Source Han Sans SC': '思源黑体',
  'Source Han Serif SC': '思源宋体',
  'Noto Sans SC': '思源黑体 Noto',
  'Noto Serif SC': '思源宋体 Noto',
  'PingFang SC': '苹方',
};

export function fontDisplayName(family: string): string {
  return CJK_FONT_NAMES[family] ?? family;
}

/** Fonts offered when the system list can't be read. */
const FALLBACK_FAMILIES = ['Microsoft YaHei UI', 'SimHei', 'SimSun', 'KaiTi', 'FangSong', 'DengXian', 'Consolas'];

interface LocalFontData {
  family: string;
}

let cache: Promise<string[]> | null = null;

/** Installed font families, Chinese-named ones first, then A–Z. */
export function loadLocalFontFamilies(): Promise<string[]> {
  cache ??= (async () => {
    const query = (window as unknown as { queryLocalFonts?: () => Promise<LocalFontData[]> })
      .queryLocalFonts;
    let families: string[] = [];
    try {
      if (query) families = (await query()).map((f) => f.family);
    } catch {
      families = [];
    }
    // '@' families are the vertical-writing twins of CJK fonts.
    const unique = [...new Set(families.filter((f) => f && !f.startsWith('@')))];
    if (unique.length === 0) {
      cache = null;
      return FALLBACK_FAMILIES;
    }
    const named = (f: string) => (f in CJK_FONT_NAMES ? 0 : 1);
    return unique.sort(
      (a, b) => named(a) - named(b) || fontDisplayName(a).localeCompare(fontDisplayName(b), 'zh-CN'),
    );
  })();
  return cache;
}
