import { type RegionId } from '../types/game';

export interface ExplorerAvatarOption {
  id: string;
  emoji: string;
  label: string;
  defaultNickname: string;
}

export const EXPLORER_AVATARS: ExplorerAvatarOption[] = [
  { id: 'fox', emoji: '🦊', label: 'Gezgin Tilki', defaultNickname: 'Gezgin Tilki' },
  { id: 'owl', emoji: '🦉', label: 'Bilge Baykuş', defaultNickname: 'Bilge Baykuş' },
  { id: 'eagle', emoji: '🦅', label: 'Anadolu Kartalı', defaultNickname: 'Anadolu Kartalı' },
  { id: 'turtle', emoji: '🐢', label: 'Akıllı Kaplumbağa', defaultNickname: 'Akıllı Kaplumbağa' },
];

export interface SouvenirStamp {
  plate: number;
  provinceName: string;
  regionId: RegionId;
  title: string;
  emoji: string;
  tagline: string;
  stampColor: string;
}

export const SOUVENIR_STAMPS: SouvenirStamp[] = [
  // Marmara Bölgesi (3)
  {
    plate: 34,
    provinceName: 'İstanbul',
    regionId: 'marmara',
    title: 'Boğaziçi Köprüsü',
    emoji: '🌉',
    tagline: 'İki kıtayı birleştiren masal şehri',
    stampColor: '#0EA5E9',
  },
  {
    plate: 17,
    provinceName: 'Çanakkale',
    regionId: 'marmara',
    title: 'Truva & Destan',
    emoji: '🐎',
    tagline: 'Boğazın ve tarihin kahraman şehri',
    stampColor: '#0284C7',
  },
  {
    plate: 16,
    provinceName: 'Bursa',
    regionId: 'marmara',
    title: 'Uludağ Zirvesi',
    emoji: '⛷️',
    tagline: 'Yeşil dağlar ve bembeyaz kar macerası',
    stampColor: '#0369A1',
  },

  // Ege Bölgesi (3)
  {
    plate: 35,
    provinceName: 'İzmir',
    regionId: 'ege',
    title: 'Saat Kulesi',
    emoji: '🕰️',
    tagline: 'Ege rüzgârı ve güler yüzlü sahil',
    stampColor: '#10B981',
  },
  {
    plate: 20,
    provinceName: 'Denizli',
    regionId: 'ege',
    title: 'Pamukkale',
    emoji: '♨️',
    tagline: 'Pamuk gibi bembeyaz şifalı sular',
    stampColor: '#059669',
  },
  {
    plate: 48,
    provinceName: 'Muğla',
    regionId: 'ege',
    title: 'Mavi Yolculuk',
    emoji: '⛵',
    tagline: 'Turkuaz koylar ve yelkenli rüyası',
    stampColor: '#047857',
  },

  // Akdeniz Bölgesi (3)
  {
    plate: 7,
    provinceName: 'Antalya',
    regionId: 'akdeniz',
    title: 'Portakal Bahçeleri',
    emoji: '🍊',
    tagline: 'Güneş, şelaleler ve antik tiyatrolar',
    stampColor: '#F59E0B',
  },
  {
    plate: 1,
    provinceName: 'Adana',
    regionId: 'akdeniz',
    title: 'Taşköprü Hatırası',
    emoji: '🌉',
    tagline: 'Çukurova bereketi ve Seyhan Nehri',
    stampColor: '#D97706',
  },
  {
    plate: 31,
    provinceName: 'Hatay',
    regionId: 'akdeniz',
    title: 'Medeniyetler Mozaiği',
    emoji: '🏛️',
    tagline: 'Binlerce yıllık tarih ve kardeşlik',
    stampColor: '#B45309',
  },

  // İç Anadolu Bölgesi (3)
  {
    plate: 6,
    provinceName: 'Ankara',
    regionId: 'ic-anadolu',
    title: 'Başkent & Anıtkabir',
    emoji: '🏛️',
    tagline: 'Türkiye Cumhuriyeti’nin kalbi',
    stampColor: '#EAB308',
  },
  {
    plate: 50,
    provinceName: 'Nevşehir',
    regionId: 'ic-anadolu',
    title: 'Kapadokya Balonları',
    emoji: '🎈',
    tagline: 'Peribacaları üzerinde gökyüzü turu',
    stampColor: '#CA8A04',
  },
  {
    plate: 42,
    provinceName: 'Konya',
    regionId: 'ic-anadolu',
    title: 'Altın Başaklar',
    emoji: '🌾',
    tagline: 'Geniş ovalar ve Mevlâna hoşgörüsü',
    stampColor: '#A16207',
  },

  // Karadeniz Bölgesi (3)
  {
    plate: 53,
    provinceName: 'Rize',
    regionId: 'karadeniz',
    title: 'Yeşil Çay Bahçesi',
    emoji: '🍵',
    tagline: 'Yağmur damlaları ve taze çay kokusu',
    stampColor: '#14B8A6',
  },
  {
    plate: 61,
    provinceName: 'Trabzon',
    regionId: 'karadeniz',
    title: 'Sümela & Yaylalar',
    emoji: '⛰️',
    tagline: 'Bulutlara komşu yemyeşil dağlar',
    stampColor: '#0D9488',
  },
  {
    plate: 55,
    provinceName: 'Samsun',
    regionId: 'karadeniz',
    title: 'Bandırma Vapuru',
    emoji: '🚢',
    tagline: '19 Mayıs’ta başlayan büyük yolculuk',
    stampColor: '#0F766E',
  },

  // Doğu Anadolu Bölgesi (3)
  {
    plate: 4,
    provinceName: 'Ağrı',
    regionId: 'dogu-anadolu',
    title: 'Ağrı Dağı Zirvesi',
    emoji: '🏔️',
    tagline: 'Türkiye’nin en yüksek karlı çatısı',
    stampColor: '#8B5CF6',
  },
  {
    plate: 65,
    provinceName: 'Van',
    regionId: 'dogu-anadolu',
    title: 'Van Kedisi & Gölü',
    emoji: '🐈',
    tagline: 'Biri mavi biri kehribar sevimli gözler',
    stampColor: '#7C3AED',
  },
  {
    plate: 25,
    provinceName: 'Erzurum',
    regionId: 'dogu-anadolu',
    title: 'Palandöken Karı',
    emoji: '❄️',
    tagline: 'Çifte Minare ve bembeyaz kış sporu',
    stampColor: '#6D28D9',
  },

  // Güneydoğu Anadolu Bölgesi (3)
  {
    plate: 63,
    provinceName: 'Şanlıurfa',
    regionId: 'guneydogu-anadolu',
    title: 'Göbeklitepe Mirası',
    emoji: '🏛️',
    tagline: 'İnsanlık tarihinin en eski tapınağı',
    stampColor: '#F97316',
  },
  {
    plate: 27,
    provinceName: 'Gaziantep',
    regionId: 'guneydogu-anadolu',
    title: 'Fıstıklı Baklava',
    emoji: '🥮',
    tagline: 'Zeugma mozaikleri ve nefis lezzetler',
    stampColor: '#EA580C',
  },
  {
    plate: 47,
    provinceName: 'Mardin',
    regionId: 'guneydogu-anadolu',
    title: 'Taş Evler Diyarı',
    emoji: '🕌',
    tagline: 'Mezopotamya ovasına bakan altın taşlar',
    stampColor: '#C2410C',
  },
];

const STAMP_BY_PLATE = new Map<number, SouvenirStamp>(
  SOUVENIR_STAMPS.map((stamp) => [stamp.plate, stamp])
);

export function getStampByPlate(plate: number): SouvenirStamp | undefined {
  return STAMP_BY_PLATE.get(plate);
}
