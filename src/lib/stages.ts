export interface StageColorStyle {
  bgLight: string;
  borderLight: string;
  textDark: string;
  columnBg: string;
  columnBorder: string;
  dot: string;
}

export function getStageColorStyles(slug?: string, colorHex?: string): StageColorStyle {
  switch (slug) {
    case 'new-lead':
      return {
        bgLight: '#eff6ff',
        borderLight: '#bfdbfe',
        textDark: '#1d4ed8',
        columnBg: '#f8faff',
        columnBorder: '#dbeafe',
        dot: '#3b82f6',
      };
    case 'contacted':
      return {
        bgLight: '#ecfeff',
        borderLight: '#a5f3fc',
        textDark: '#0e7490',
        columnBg: '#f0fdfc',
        columnBorder: '#cffafe',
        dot: '#06b6d4',
      };
    case 'requirement-identified':
      return {
        bgLight: '#f5f3ff',
        borderLight: '#ddd6fe',
        textDark: '#6d28d9',
        columnBg: '#faf5ff',
        columnBorder: '#ede9fe',
        dot: '#8b5cf6',
      };
    case 'site-visit-scheduled':
      return {
        bgLight: '#fefce8',
        borderLight: '#fef08a',
        textDark: '#a16207',
        columnBg: '#fefdeb',
        columnBorder: '#fef3c7',
        dot: '#eab308',
      };
    case 'site-visit-completed':
      return {
        bgLight: '#f0fdfa',
        borderLight: '#99f6e4',
        textDark: '#0f766e',
        columnBg: '#f2fbf9',
        columnBorder: '#ccfbf1',
        dot: '#14b8a6',
      };
    case 'negotiation':
      return {
        bgLight: '#fff7ed',
        borderLight: '#fed7aa',
        textDark: '#c2410c',
        columnBg: '#fffaf5',
        columnBorder: '#ffedd5',
        dot: '#f97316',
      };
    case 'closed-won':
      return {
        bgLight: '#f0fdf4',
        borderLight: '#bbf7d0',
        textDark: '#15803d',
        columnBg: '#f4fbf6',
        columnBorder: '#dcfce7',
        dot: '#22c55e',
      };
    case 'lost':
      return {
        bgLight: '#fef2f2',
        borderLight: '#fecdd3',
        textDark: '#b91c1c',
        columnBg: '#fff5f5',
        columnBorder: '#fee2e2',
        dot: '#ef4444',
      };
    default: {
      const hex = colorHex || '#64748b';
      return {
        bgLight: `${hex}18`,
        borderLight: `${hex}35`,
        textDark: '#1e293b',
        columnBg: `${hex}0d`,
        columnBorder: `${hex}25`,
        dot: hex,
      };
    }
  }
}
