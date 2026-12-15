export interface CardDesignMeta {
  src: string;
  title: string;
}

export interface CardTheme {
  id: ThemeId;
  label: string;
  swatch: string;
}

export type ThemeId = "classic" | "emerald" | "frost";

export interface MessagePreset {
  label: string;
  text: string;
}

export const cardDesigns: string[] = [
  "CCG images/ball-4623653_1920.png",
  "CCG images/christmas elk.jpeg",
  "CCG images/christmas reindeer.jpeg",
  "CCG images/HoHoHo.jpeg",
  "CCG images/snowman.jpeg",
  "CCG images/reindeer-9188156_1920.jpg",
  "CCG images/christmas-7596084_1280.png",
  "CCG images/christmas-5718374_1280.png"
];

export const cardDesignMeta: CardDesignMeta[] = [
  { src: "CCG images/ball-4623653_1920.png", title: "Golden Ornament" },
  { src: "CCG images/christmas elk.jpeg", title: "Cozy Reindeer Pair" },
  { src: "CCG images/christmas reindeer.jpeg", title: "Festive Reindeer" },
  { src: "CCG images/HoHoHo.jpeg", title: "Ho! Ho! Ho!" },
  { src: "CCG images/snowman.jpeg", title: "Winter Snowman" },
  { src: "CCG images/reindeer-9188156_1920.jpg", title: "Starry Reindeer" },
  { src: "CCG images/christmas-7596084_1280.png", title: "Holiday Wreath" },
  { src: "CCG images/christmas-5718374_1280.png", title: "Merry Pine" }
];

export const cardThemes: Record<ThemeId, CardTheme> = {
  classic: { id: "classic", label: "Ivory & Crimson", swatch: "linear-gradient(135deg, #fffdf9, #b91c1c)" },
  emerald: { id: "emerald", label: "Pine & Gold", swatch: "linear-gradient(135deg, #0f2f24, #d4a353)" },
  frost: { id: "frost", label: "Winter Frost", swatch: "linear-gradient(135deg, #eff6ff, #1e3a8a)" }
};

export const messagePresets: MessagePreset[] = [
  { label: "Warm Wishes", text: "Wishing you a season filled with warm cocoa, joyful laughter, and unforgettable moments with the people you love most." },
  { label: "Family Love", text: "No matter the distance, you are always close to my heart this Christmas. May your home glow with peace, love, and festive cheer!" },
  { label: "Joy & Peace", text: "May the magic of Christmas brighten every corner of your days and carry peace and happiness into the New Year." }
];
