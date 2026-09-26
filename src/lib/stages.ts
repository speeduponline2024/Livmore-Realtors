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
    case 'new':
    case 'new-lead':
    case 'new_lead':
      return {
        bgLight: '#eff6ff',
        borderLight: '#bfdbfe',
        textDark: '#1d4ed8',
        columnBg: '#f8faff',
        columnBorder: '#dbeafe',
        dot: '#3b82f6',
      };
    case 'engaged':
    case 'contacted':
      return {
        bgLight: '#ecfeff',
        borderLight: '#a5f3fc',
        textDark: '#0e7490',
        columnBg: '#f0fdfc',
        columnBorder: '#cffafe',
        dot: '#06b6d4',
      };
    case 'qualified':
    case 'requirement-identified':
    case 'requirement_identified':
      return {
        bgLight: '#f5f3ff',
        borderLight: '#ddd6fe',
        textDark: '#6d28d9',
        columnBg: '#faf5ff',
        columnBorder: '#ede9fe',
        dot: '#8b5cf6',
      };
    case 'call_scheduled':
    case 'call-scheduled':
      return {
        bgLight: '#f0f9ff',
        borderLight: '#bae6fd',
        textDark: '#0369a1',
        columnBg: '#f8fcff',
        columnBorder: '#e0f2fe',
        dot: '#0284c7',
      };
    case 'call_completed':
    case 'call-completed':
      return {
        bgLight: '#f0fdfa',
        borderLight: '#99f6e4',
        textDark: '#0f766e',
        columnBg: '#f2fbf9',
        columnBorder: '#ccfbf1',
        dot: '#0d9488',
      };
    case 'visit_scheduled':
    case 'visit-scheduled':
    case 'site-visit-scheduled':
    case 'site_visit_scheduled':
      return {
        bgLight: '#fefce8',
        borderLight: '#fef08a',
        textDark: '#a16207',
        columnBg: '#fefdeb',
        columnBorder: '#fef3c7',
        dot: '#eab308',
      };
    case 'visit_completed':
    case 'visit-completed':
    case 'site-visit-completed':
    case 'site_visit_completed':
      return {
        bgLight: '#ecfdf5',
        borderLight: '#a7f3d0',
        textDark: '#047857',
        columnBg: '#f0fdf7',
        columnBorder: '#d1fae5',
        dot: '#10b981',
      };
    case 'negotiation':
    case 'negotiation-decision':
    case 'negotiation_decision':
      return {
        bgLight: '#fff7ed',
        borderLight: '#fed7aa',
        textDark: '#c2410c',
        columnBg: '#fffaf5',
        columnBorder: '#ffedd5',
        dot: '#f97316',
      };
    case 'hot':
    case 'hot-lead':
    case 'hot_lead':
      return {
        bgLight: '#fff1f2',
        borderLight: '#fecdd3',
        textDark: '#be123c',
        columnBg: '#fff5f6',
        columnBorder: '#ffe4e6',
        dot: '#f43f5e',
      };
    case 'converted':
    case 'converted-booked':
    case 'closed-won':
    case 'closed_won':
      return {
        bgLight: '#f0fdf4',
        borderLight: '#bbf7d0',
        textDark: '#15803d',
        columnBg: '#f4fbf6',
        columnBorder: '#dcfce7',
        dot: '#16a34a',
      };
    case 'follow_up':
    case 'follow-up':
    case 'in-follow-up':
    case 'in_follow_up':
      return {
        bgLight: '#faf5ff',
        borderLight: '#e9d5ff',
        textDark: '#7e22ce',
        columnBg: '#fcf8ff',
        columnBorder: '#f3e8ff',
        dot: '#a855f7',
      };
    case 'dormant':
      return {
        bgLight: '#f8fafc',
        borderLight: '#cbd5e1',
        textDark: '#475569',
        columnBg: '#f8fafc',
        columnBorder: '#e2e8f0',
        dot: '#64748b',
      };
    case 'lost':
    case 'lost-not-interested':
    case 'lost_not_interested':
      return {
        bgLight: '#fef2f2',
        borderLight: '#fecdd3',
        textDark: '#b91c1c',
        columnBg: '#fff5f5',
        columnBorder: '#fee2e2',
        dot: '#ef4444',
      };
    default: {
      const hex = colorHex || '#6366f1';
      return {
        bgLight: `${hex}18`,
        borderLight: `${hex}40`,
        textDark: hex,
        columnBg: `${hex}0d`,
        columnBorder: `${hex}28`,
        dot: hex,
      };
    }
  }
}
