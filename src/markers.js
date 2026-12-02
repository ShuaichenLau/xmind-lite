// Rendering of XMind marker ids (emoji-ish glyphs + priority badges).

const PRIORITY = ['#e03e3e', '#e8873a', '#e2b93b', '#4caf50', '#2f80ed', '#8e6fd8', '#9aa3b2'];

const EMOJI = {
  'star-red': '⭐', 'star-yellow': '⭐', 'star-green': '⭐', 'star-blue': '⭐', 'star-purple': '⭐', 'star-orange': '⭐',
  'flag-red': '🚩', 'flag-green': '🚩', 'flag-blue': '🚩', 'flag-orange': '🚩', 'flag-purple': '🚩', 'flag-gray': '🚩',
  'task-done': '✅', 'task-start': '▶️', 'task-oct': '🕗', 'task-pause': '⏸️',
  'smiley-smile': '😀', 'smiley-laugh': '😄', 'smiley-angry': '😠', 'smiley-cry': '😢',
  'smiley-surprise': '😮', 'smiley-boring': '😐', 'smiley-embarrass': '😅',
  'symbol-plus': '➕', 'symbol-minus': '➖', 'symbol-question': '❓', 'symbol-exclam': '❗', 'symbol-attention': '⚠️',
  'symbol-arrow-up': '⬆️', 'symbol-arrow-down': '⬇️', 'symbol-arrow-left': '⬅️', 'symbol-arrow-right': '➡️',
  'people-check': '👤', 'people-question': '🤔', 'people-warning': '😰', 'people-wait': '🕒',
  'arrow-right': '→', 'arrow-left': '←', 'arrow-up': '↑', 'arrow-down': '↓',
  'crown': '👑', 'light-bulb': '💡', 'heart': '❤️', 'half-stars': '✨', 'no': '🚫',
  'month-jan': '1月', 'month-feb': '2月', 'month-mar': '3月', 'month-apr': '4月', 'month-may': '5月',
  'month-jun': '6月', 'month-jul': '7月', 'month-aug': '8月', 'month-sep': '9月', 'month-oct': '10月',
  'month-nov': '11月', 'month-dec': '12月',
  'day-1': '1', 'day-2': '2', 'day-3': '3', 'day-4': '4', 'day-5': '5', 'day-6': '6', 'day-7': '7',
  'week-1': 'W1', 'week-2': 'W2', 'week-3': 'W3', 'week-4': 'W4',
};

export function markerInfo(markerId) {
  if (!markerId) return null;
  const m = /^priority-([1-7])$/.exec(markerId);
  if (m) {
    const n = Number(m[1]);
    return { type: 'priority', text: String(n), color: PRIORITY[n - 1] };
  }
  const emoji = EMOJI[markerId];
  if (emoji) return { type: 'emoji', text: emoji, color: '#6b7280' };
  return { type: 'dot', text: '•', color: '#94a3b8' };
}

export function labelsText(labels) {
  return labels && labels.length ? labels.join(' ') : '';
}
