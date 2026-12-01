import type { toeiDisplayLanguage } from './toei-language';
import { spacedTrainTypeName, trainTypeName, isToeiLocalType } from './train-type.ts';

// Colours sampled from the supplied platform LCD reference for this display mode.
const LCD_TYPE_COLORS: Readonly<Partial<Record<string, string>>> = {
  普通: '#000000',
  各駅停車: '#000000',
  快速: '#f37392',
  特急: '#ff0000',
  快特: '#0a764c',
  快速特急: '#379412',
  通勤特急: '#1fb0e6',
  アクセス特急: '#f47b21',
  エアポート快特: '#fa9715',
};

export function toeiTrainTypeName(type: string, railwayId?: string) {
  return type === '快速特急' ? type : trainTypeName(type, railwayId);
}

export function toeiTrainTypeColor(type: string, railwayId?: string) {
  if (isToeiLocalType(type, railwayId)) return railwayId === 'Mita' ? '#006cb7' : '#7eb500';
  if (type === '急行') return railwayId === 'Asakusa' ? '#0073bc' : '#ff0000';
  const name = toeiTrainTypeName(type, railwayId);
  return Object.hasOwn(LCD_TYPE_COLORS, name) ? LCD_TYPE_COLORS[name]! : 'transparent';
}

// Supplementary labels shown on the platform LCD.
export const TOEI_TRAIN_TYPES: Readonly<
  Record<string, Record<ReturnType<typeof toeiDisplayLanguage>, string>>
> = {
  普通: { ja: 'ふつう', en: 'Local', 'zh-Hans': '普通', ko: '보통' },
  各駅停車: { ja: 'かくえきていしゃ', en: 'Local', 'zh-Hans': '各站停车', ko: '각역정차' },
  快速: { ja: 'かいそく', en: 'Rapid', 'zh-Hans': '快速', ko: '쾌속' },
  急行: { ja: 'きゅうこう', en: 'Express', 'zh-Hans': '急行', ko: '급행' },
  特急: { ja: 'とっきゅう', en: 'Limited Exp.', 'zh-Hans': '特快', ko: '특급' },
  快特: { ja: 'かいとく', en: 'Limited Exp.', 'zh-Hans': '特快', ko: '쾌특' },
  快速特急: { ja: 'かいそくとっきゅう', en: 'Limited Exp.', 'zh-Hans': '快速特快', ko: '쾌속특급' },
  通勤特急: {
    ja: 'つうとく',
    en: 'Commuter EXP.',
    'zh-Hans': '通勤特快',
    ko: '통근특급',
  },
  アクセス特急: {
    ja: 'あくせす とっきゅう',
    en: 'Access Exp.',
    'zh-Hans': 'Access 特快',
    ko: '액세스특급',
  },
  エアポート快特: {
    ja: 'えあぽーと かいとく',
    en: 'Limited Exp.',
    'zh-Hans': '快特',
    ko: '쾌특',
  },
};

const LCD_TYPE_NAMES: Readonly<Partial<Record<string, string>>> = {
  アクセス特急: '特急',
  エアポート快特: '快特',
  通勤特急: '通特',
};

/** The next-train badge uses compact names and split side labels. */
export function toeiTrainTypeDisplay(
  type: string,
  railwayId: string | undefined,
  language: ReturnType<typeof toeiDisplayLanguage>,
  secondary: boolean,
) {
  const local = isToeiLocalType(type, railwayId);
  const canonical = toeiTrainTypeName(type, railwayId);
  const prefix = type === 'アクセス特急' ? 'アクセス' : '';
  const airplane = type === 'エアポート快特';
  const name = local ? '各停' : (LCD_TYPE_NAMES[canonical] ?? canonical);
  const label = local
    ? { ja: 'かくてい', en: 'Local', 'zh-Hans': '每站停车', ko: '각역정차' }[language]
    : TOEI_TRAIN_TYPES[canonical]?.[language];
  let translation = label ? [label] : [];
  if (secondary && label) {
    if (language === 'ja') {
      if (type === 'アクセス特急') translation = ['あくせす', 'とっきゅう'];
      else if (airplane) translation = ['えあぽーと', 'かいとく'];
      else if (type === '快速特急') translation = ['かいそく', 'とっきゅう'];
    } else if (language === 'en' && type === '通勤特急') {
      translation = ['Commuter', 'EXP.'];
    } else if (language === 'en' && label.endsWith(' Exp.')) {
      translation = [label.slice(0, -5), 'Exp.'];
    }
  }
  return { name: secondary ? name : spacedTrainTypeName(name), prefix, airplane, translation };
}
