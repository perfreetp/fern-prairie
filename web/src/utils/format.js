export const CATEGORY_MAP = {
  tent: { label: '帐篷', icon: '⛺' },
  sleeping_bag: { label: '睡袋', icon: '🛌' },
  tarp: { label: '天幕', icon: '🪁' },
  stove: { label: '炉具', icon: '🔥' },
};

export const SEASON_MAP = {
  1: '夏季',
  2: '春秋',
  3: '三季',
  4: '四季/严冬',
};

export const STATUS_MAP = {
  draft: { label: '草稿', type: 'info' },
  pending: { label: '待审核', type: 'warning' },
  approved: { label: '已通过', type: 'success' },
  returned: { label: '已退回', type: 'danger' },
};

export function fmtWeight(g) {
  if (g == null) return '-';
  return g >= 1000 ? `${(g / 1000).toFixed(2)} kg` : `${g} g`;
}

export function fmtPrice(cents) {
  if (cents == null) return '-';
  return `¥${(cents / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function fmtTime(s) {
  return s ? s.replace('T', ' ').slice(0, 19) : '-';
}
