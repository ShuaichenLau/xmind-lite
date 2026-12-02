// Visual themes. Colours are resolved per node via `branch` (index of the depth-1 ancestor).

// NOTE: single quotes only — this string is also embedded in SVG/HTML attributes.
export const FONT_STACK =
  "system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif";

export const THEMES = {
  classic: {
    label: '经典蓝',
    bg: '#f7f8fa',
    root: { fill: '#2f6feb', text: '#ffffff', stroke: '#2f6feb' },
    palette: ['#3b7ff0', '#f2994a', '#27ae60', '#9b51e0', '#eb5757', '#2d9cdb', '#e2b93b', '#6c8b2f'],
    level1: { text: '#ffffff' },
    leaf: { fill: '#ffffff', text: '#1f2328' },
    edge: '#a9b5c7',
    toggleFill: '#ffffff',
    toggleStroke: '#b9c3d2',
    toggleText: '#5c6b80',
  },
  dark: {
    label: '深色',
    bg: '#16181d',
    root: { fill: '#3f7ef5', text: '#ffffff', stroke: '#3f7ef5' },
    palette: ['#4f8ef7', '#f2994a', '#41c07a', '#b07cf0', '#ef6a6a', '#3fb6d8', '#e0bf4a', '#93b04a'],
    level1: { text: '#0f1116' },
    leaf: { fill: '#22262f', text: '#e8ecf3' },
    edge: '#4b5566',
    toggleFill: '#22262f',
    toggleStroke: '#4b5566',
    toggleText: '#c3cbd8',
  },
};

export const THEME_KEYS = ['classic', 'dark'];

// 护眼绿（豆沙绿）画布背景
export const EYE_CARE_BG = '#c7edcc';

/** 视图模式 -> 主题名（深色模式换整套配色，护眼绿只换画布背景） */
export function themeNameForMode(mode) {
  return mode === 'dark' ? 'dark' : 'classic';
}

/** 画布实际背景色：护眼模式用豆沙绿，深色用深色主题背景 */
export function canvasBgForMode(theme, mode) {
  if (mode === 'eyecare') return EYE_CARE_BG;
  return (theme || THEMES.classic).bg;
}

export function getTheme(name) {
  return THEMES[name] || THEMES.classic;
}

export function branchColor(theme, branch) {
  if (branch < 0) return theme.root.stroke;
  return theme.palette[branch % theme.palette.length];
}

export function hexToRgba(hex, alpha) {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function nodeColors(theme, node) {
  const color = branchColor(theme, node.branch);
  if (node.depth === 0) {
    return { fill: theme.root.fill, stroke: theme.root.stroke, text: theme.root.text, color, weight: 700 };
  }
  if (node.depth === 1) {
    return { fill: color, stroke: color, text: theme.level1.text, color, weight: 600 };
  }
  return { fill: theme.leaf.fill, stroke: color, text: theme.leaf.text, color, weight: 400 };
}
