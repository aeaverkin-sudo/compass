import type { ContactItem, ContactType } from "@/shared/types";
import { classifyDescription } from "./description-analytics";
import { isAttachmentType, type AttachmentContactType } from "./portfolio-limits";

/**
 * Portfolio item catalog — what a Compass card can hold.
 *
 * Use cases: personal card, founder, freelancer, company, startup, SMB.
 * Detection fills the left label automatically; attachments infer label from filename when possible.
 */

export type PortfolioCategory =
  | "identity"
  | "contact"
  | "social"
  | "lifestyle"
  | "product"
  | "files"
  | "media";

/** Card stack: who → contact → product → social → lifestyle → files → media. */
const CARD_SHELF_RANK: Record<PortfolioCategory, number> = {
  identity: 0,
  contact: 10,
  product: 20,
  social: 30,
  lifestyle: 35,
  files: 40,
  media: 50,
};

const LIFESTYLE_TEXT_SHELF_RANK = 35;

export type CatalogEntry = {
  category: PortfolioCategory;
  type: ContactType;
  label: string;
  examples: string[];
};

/** Human-readable catalog for docs, tests, and future picker UI. */
export const PORTFOLIO_ITEM_CATALOG: CatalogEntry[] = [
  {
    category: "identity",
    type: "text",
    label: "Description",
    examples: [
      "Founder & CEO at Aded",
      "B2B SaaS for logistics",
      "Industrial design studio, Milan",
      "We build AI tools for clinics",
    ],
  },
  {
    category: "contact",
    type: "email",
    label: "Email",
    examples: ["hello@company.com", "invest@startup.io"],
  },
  {
    category: "contact",
    type: "phone",
    label: "Phone",
    examples: ["+1 415 555 0100", "+44 20 7946 0958"],
  },
  {
    category: "contact",
    type: "whatsapp",
    label: "WhatsApp",
    examples: ["wa.me/14155550100", "+1 415 555 0100"],
  },
  {
    category: "contact",
    type: "telegram",
    label: "Telegram",
    examples: ["t.me/handle", "@handle"],
  },
  {
    category: "contact",
    type: "viber",
    label: "Viber",
    examples: ["viber +351912345678"],
  },
  {
    category: "contact",
    type: "signal",
    label: "Signal",
    examples: ["signal +351912345678"],
  },
  {
    category: "contact",
    type: "messenger",
    label: "Messenger",
    examples: ["m.me/name"],
  },
  {
    category: "contact",
    type: "wechat",
    label: "WeChat",
    examples: ["WeChat name"],
  },
  {
    category: "contact",
    type: "line",
    label: "LINE",
    examples: ["line.me/ti/p/~name"],
  },
  {
    category: "contact",
    type: "discord",
    label: "Discord",
    examples: ["Discord name"],
  },
  {
    category: "contact",
    type: "kakaotalk",
    label: "KakaoTalk",
    examples: ["KakaoTalk name"],
  },
  {
    category: "contact",
    type: "zalo",
    label: "Zalo",
    examples: ["zalo.me/84901234567"],
  },
  {
    category: "social",
    type: "instagram",
    label: "Instagram",
    examples: ["@brand", "instagram.com/company"],
  },
  {
    category: "social",
    type: "linkedin",
    label: "LinkedIn",
    examples: ["linkedin.com/in/name", "linkedin.com/company/acme"],
  },
  {
    category: "social",
    type: "meta",
    label: "Facebook",
    examples: ["facebook.com/page", "meta.com"],
  },
  {
    category: "social",
    type: "x",
    label: "X",
    examples: ["x.com/startup", "twitter.com/founder"],
  },
  {
    category: "social",
    type: "youtube",
    label: "YouTube",
    examples: ["youtube.com/@channel", "youtu.be/demo"],
  },
  {
    category: "social",
    type: "tiktok",
    label: "TikTok",
    examples: ["tiktok.com/@brand"],
  },
  {
    category: "social",
    type: "threads",
    label: "Threads",
    examples: ["threads.net/@name"],
  },
  {
    category: "lifestyle",
    type: "pinterest",
    label: "Pinterest",
    examples: ["pinterest.com/name"],
  },
  {
    category: "social",
    type: "snapchat",
    label: "Snapchat",
    examples: ["snapchat.com/add/name"],
  },
  {
    category: "social",
    type: "reddit",
    label: "Reddit",
    examples: ["reddit.com/user/name"],
  },
  {
    category: "social",
    type: "twitch",
    label: "Twitch",
    examples: ["twitch.tv/name"],
  },
  {
    category: "social",
    type: "github",
    label: "GitHub",
    examples: ["github.com/org", "github.com/user/repo"],
  },
  {
    category: "social",
    type: "behance",
    label: "Behance",
    examples: ["behance.net/studio"],
  },
  {
    category: "social",
    type: "dribbble",
    label: "Dribbble",
    examples: ["dribbble.com/designer"],
  },
  {
    category: "social",
    type: "vimeo",
    label: "Vimeo",
    examples: ["vimeo.com/name"],
  },
  {
    category: "social",
    type: "soundcloud",
    label: "SoundCloud",
    examples: ["soundcloud.com/name"],
  },
  {
    category: "lifestyle",
    type: "spotify",
    label: "Spotify",
    examples: ["open.spotify.com/show/…", "Podcast / audio show"],
  },
  {
    category: "lifestyle",
    type: "applemusic",
    label: "Apple Music",
    examples: ["music.apple.com/…"],
  },
  {
    category: "product",
    type: "website",
    label: "Website",
    examples: ["company.com", "product.io/demo"],
  },
  {
    category: "product",
    type: "calendly",
    label: "Calendly",
    examples: ["calendly.com/founder/30min"],
  },
  {
    category: "product",
    type: "appstore",
    label: "App Store",
    examples: ["apps.apple.com/app/…"],
  },
  {
    category: "product",
    type: "playstore",
    label: "Google Play",
    examples: ["play.google.com/store/apps/…"],
  },
  {
    category: "files",
    type: "pdf",
    label: "PDF",
    examples: ["Pitch deck", "One-pager", "Brochure", "CV", "Price list", "Catalog", "Case study"],
  },
  {
    category: "files",
    type: "presentation",
    label: "Presentation",
    examples: ["Investor deck.pptx", "Product overview.key"],
  },
  {
    category: "files",
    type: "document",
    label: "Document",
    examples: ["Company profile.docx", "Press release", "Terms PDF excluded — use PDF type"],
  },
  {
    category: "files",
    type: "spreadsheet",
    label: "Spreadsheet",
    examples: ["Price list.xlsx", "SKU catalog.csv"],
  },
  {
    category: "files",
    type: "photo",
    label: "Photo",
    examples: ["Logo", "Product shot", "Team photo", "Office", "Certificate scan"],
  },
  {
    category: "media",
    type: "audio",
    label: "Audio",
    examples: ["Podcast clip.mp3", "Voice intro", "Radio ad"],
  },
  {
    category: "media",
    type: "video",
    label: "Video",
    examples: ["Product demo.mp4", "Founder intro (short)"],
  },
];

/**
 * Typed shortcut `service:handle` → contact type.
 * Example: `instagram:@radiomir`, `youtube:Toples`, `tiktok:brand`.
 */
export const SERVICE_PREFIX_ALIASES: Readonly<Record<string, ContactType>> = {
  instagram: "instagram",
  insta: "instagram",
  ig: "instagram",
  youtube: "youtube",
  yt: "youtube",
  tiktok: "tiktok",
  spotify: "spotify",
  applemusic: "applemusic",
  linkedin: "linkedin",
  li: "linkedin",
  github: "github",
  x: "x",
  twitter: "x",
  meta: "meta",
  facebook: "meta",
  fb: "meta",
  telegram: "telegram",
  tg: "telegram",
  тг: "telegram",
  whatsapp: "whatsapp",
  wa: "whatsapp",
  ватсап: "whatsapp",
  вотсап: "whatsapp",
  threads: "threads",
  pinterest: "pinterest",
  pin: "pinterest",
  snapchat: "snapchat",
  snap: "snapchat",
  reddit: "reddit",
  twitch: "twitch",
  viber: "viber",
  вайбер: "viber",
  signal: "signal",
  messenger: "messenger",
  wechat: "wechat",
  weixin: "wechat",
  line: "line",
  discord: "discord",
  kakaotalk: "kakaotalk",
  kakao: "kakaotalk",
  zalo: "zalo",
  vimeo: "vimeo",
  soundcloud: "soundcloud",
  behance: "behance",
  dribbble: "dribbble",
  calendly: "calendly",
  position: "position",
};

const SKIP_PREFIXES = new Set(["http", "https", "mailto", "tel", "data"]);

export function matchServicePrefix(alias: string): ContactType | null {
  const key = alias.trim().toLowerCase();
  if (SKIP_PREFIXES.has(key)) return null;
  return SERVICE_PREFIX_ALIASES[key] ?? null;
}

/** `telegram @nick`, `tg: +351…`, `viber +351…`, `signal +351…`. Separator is a space or a colon. A slash is a service mark, not this shortcut. */
const MESSENGER_INPUT =
  /^(telegram|tg|тг|whatsapp|wa|ватсап|вотсап|viber|вайбер|signal)(?:\s*:\s*|\s+(?!\/))(.+)$/iu;

const MESSENGER_TYPES = new Set<ContactType>(["telegram", "whatsapp", "viber", "signal"]);

export function splitMessengerInput(raw: string): { type: ContactType; handle: string } | null {
  const match = raw.trim().match(MESSENGER_INPUT);
  if (!match) return null;
  const type = matchServicePrefix(match[1] ?? "");
  const handle = (match[2] ?? "").trim();
  if (!type || !MESSENGER_TYPES.has(type) || !handle) return null;
  return { type, handle };
}

/** A phone is a leading + and digits. Spaces, hyphens, brackets and dots are punctuation, not part of the number. */
export function messengerPhoneDigits(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed.startsWith("+")) return null;
  const body = trimmed.slice(1);
  if (!body || !/^[\d\s().-]+$/.test(body)) return null;
  const digits = body.replace(/[\s().-]/g, "");
  return digits || null;
}

/** `@nick` or nick: a letter, then letters, digits or underscores. */
export function messengerUsername(value: string): string | null {
  const match = value.trim().match(/^@?([A-Za-z][A-Za-z0-9_]*)$/);
  return match?.[1] ?? null;
}

/** Digits with no leading +. Not a phone — the country code has to be typed. */
export function messengerNationalDigits(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith("+") || trimmed.startsWith("@")) return null;
  if (!/^[\d\s().-]+$/.test(trimmed)) return null;
  const digits = trimmed.replace(/[\s().-]/g, "");
  return digits || null;
}

/** Canonical profile / search URL for a typed handle. */
export function profileUrlForType(type: ContactType, handle: string): string | null {
  const id = handle.replace(/^@/, "").trim();
  if (!id) return null;

  switch (type) {
    case "instagram":
      return `https://instagram.com/${id}`;
    case "youtube":
      return `https://youtube.com/@${id}`;
    case "tiktok":
      return `https://tiktok.com/@${id}`;
    case "spotify":
      return `https://open.spotify.com/search/${encodeURIComponent(id)}`;
    case "applemusic":
      return `https://music.apple.com/search?term=${encodeURIComponent(id)}`;
    case "linkedin":
      return `https://linkedin.com/in/${id}`;
    case "github":
      return `https://github.com/${id}`;
    case "x":
      return `https://x.com/${id}`;
    case "meta":
      return `https://facebook.com/${id}`;
    case "telegram": {
      const phone = messengerPhoneDigits(handle);
      if (phone) return `https://t.me/+${phone}`;
      const nick = messengerUsername(handle);
      return nick ? `https://t.me/${nick}` : null;
    }
    case "whatsapp": {
      const phone = messengerPhoneDigits(handle);
      return phone ? `https://wa.me/${phone}` : null;
    }
    case "threads":
      return `https://www.threads.net/@${id}`;
    case "pinterest":
      return `https://pinterest.com/${id}`;
    case "snapchat":
      return `https://snapchat.com/add/${id}`;
    case "reddit":
      return `https://reddit.com/user/${id}`;
    case "twitch":
      return `https://twitch.tv/${id}`;
    case "viber": {
      const phone = messengerPhoneDigits(handle);
      return phone ? `viber://chat?number=%2B${phone}` : null;
    }
    case "signal": {
      const phone = messengerPhoneDigits(handle);
      return phone ? `https://signal.me/#p/+${phone}` : null;
    }
    case "messenger": {
      const nick = messengerUsername(handle);
      return nick ? `https://m.me/${nick}` : null;
    }
    case "line": {
      const nick = messengerUsername(handle);
      return nick ? `https://line.me/ti/p/~${nick}` : null;
    }
    case "zalo": {
      const phone = messengerPhoneDigits(handle);
      return phone ? `https://zalo.me/${phone}` : null;
    }
    case "vimeo":
      return id ? `https://vimeo.com/${id}` : null;
    case "soundcloud":
      return id ? `https://soundcloud.com/${id}` : null;
    case "behance":
      return `https://behance.net/${id}`;
    case "dribbble":
      return `https://dribbble.com/${id}`;
    case "calendly":
      return `https://calendly.com/${id}`;
    default:
      return null;
  }
}

export function displayHandleForType(type: ContactType, handle: string): string {
  const id = handle.replace(/^@/, "").trim();
  if (
    type === "instagram" ||
    type === "tiktok" ||
    type === "telegram" ||
    type === "youtube" ||
    type === "threads" ||
    type === "snapchat"
  ) {
    return id ? `@${id}` : handle;
  }
  return id || handle;
}

/** Hostname (or suffix) → contact type for pasted URLs. Longest match wins. */
export const SOCIAL_DOMAIN_MAP: ReadonlyArray<[string, ContactType]> = [
  ["linkedin.com", "linkedin"],
  ["instagram.com", "instagram"],
  ["facebook.com", "meta"],
  ["fb.com", "meta"],
  ["meta.com", "meta"],
  ["twitter.com", "x"],
  ["x.com", "x"],
  ["youtube.com", "youtube"],
  ["youtu.be", "youtube"],
  ["tiktok.com", "tiktok"],
  ["threads.net", "threads"],
  ["threads.com", "threads"],
  ["pinterest.com", "pinterest"],
  ["pin.it", "pinterest"],
  ["snapchat.com", "snapchat"],
  ["reddit.com", "reddit"],
  ["twitch.tv", "twitch"],
  ["signal.me", "signal"],
  ["m.me", "messenger"],
  ["messenger.com", "messenger"],
  ["line.me", "line"],
  ["vimeo.com", "vimeo"],
  ["soundcloud.com", "soundcloud"],
  ["on.soundcloud.com", "soundcloud"],
  ["zalo.me", "zalo"],
  ["discord.com", "discord"],
  ["discord.gg", "discord"],
  ["open.kakao.com", "kakaotalk"],
  ["invite.viber.com", "viber"],
  ["github.com", "github"],
  ["behance.net", "behance"],
  ["dribbble.com", "dribbble"],
  ["open.spotify.com", "spotify"],
  ["spotify.com", "spotify"],
  ["music.apple.com", "applemusic"],
  ["t.me", "telegram"],
  ["telegram.me", "telegram"],
  ["wa.me", "whatsapp"],
  ["whatsapp.com", "whatsapp"],
  ["calendly.com", "calendly"],
  ["apps.apple.com", "appstore"],
  ["play.google.com", "playstore"],
];

/** Extension → file rubric. One list, used for uploads and pasted filenames. */
const FILE_EXTENSIONS: Record<AttachmentContactType, readonly string[]> = {
  pdf: ["pdf"],
  photo: [
    "jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "svg", "bmp", "tif", "tiff", "avif", "ico",
    "raw", "cr2", "cr3", "nef", "arw", "dng", "raf", "orf", "rw2", "pef", "srw",
  ],
  presentation: ["ppt", "pptx", "key", "odp"],
  document: [
    "doc", "docx", "txt", "rtf", "odt", "pages", "md", "tex",
    "ai", "psd", "indd", "sketch", "fig", "xd", "eps", "afdesign",
    "zip", "rar", "7z",
  ],
  spreadsheet: ["xls", "xlsx", "csv", "ods", "numbers", "tsv"],
  audio: ["mp3", "m4a", "wav", "aac", "flac", "aiff", "aif", "ogg", "wma", "alac", "opus", "caf"],
  video: ["mp4", "mov", "m4v", "avi", "mkv", "webm", "wmv", "mpg", "mpeg", "mts", "m2ts", "3gp"],
};

const EXTENSION_TYPE = new Map<string, AttachmentContactType>(
  (Object.entries(FILE_EXTENSIONS) as [AttachmentContactType, readonly string[]][]).flatMap(
    ([type, extensions]) => extensions.map((extension) => [extension, type] as const),
  ),
);

/** Last extension of a filename or URL, ignoring ?query and #hash. */
export function attachmentTypeForName(name: string): AttachmentContactType | null {
  const path = name.split(/[?#]/)[0] ?? name;
  const extension = path.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
  if (!extension) return null;
  return EXTENSION_TYPE.get(extension) ?? null;
}

const MIME_TO_ATTACHMENT: ReadonlyArray<[string | RegExp, AttachmentContactType]> = [
  ["application/pdf", "pdf"],
  ["image/vnd.adobe.photoshop", "document"],
  ["application/postscript", "document"],
  ["application/illustrator", "document"],
  ["application/zip", "document"],
  ["application/x-zip-compressed", "document"],
  ["application/vnd.rar", "document"],
  ["application/x-7z-compressed", "document"],
  ["application/vnd.ms-powerpoint", "presentation"],
  ["application/vnd.openxmlformats-officedocument.presentationml.presentation", "presentation"],
  ["application/vnd.oasis.opendocument.presentation", "presentation"],
  ["application/msword", "document"],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "document"],
  ["application/vnd.oasis.opendocument.text", "document"],
  ["application/rtf", "document"],
  ["text/plain", "document"],
  ["text/markdown", "document"],
  ["application/vnd.ms-excel", "spreadsheet"],
  ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "spreadsheet"],
  ["application/vnd.oasis.opendocument.spreadsheet", "spreadsheet"],
  ["text/csv", "spreadsheet"],
  ["text/tab-separated-values", "spreadsheet"],
  [/^audio\//, "audio"],
  [/^image\//, "photo"],
];

/** Filename hints → display label (left column / PDF export). */
const FILENAME_LABEL_RULES: ReadonlyArray<[RegExp, string]> = [
  [/pitch|deck/i, "Pitch Deck"],
  [/one[-_]?pager/i, "One-pager"],
  [/brochure/i, "Brochure"],
  [/catalog|catalogue/i, "Catalog"],
  [/price|pricelist|pricing/i, "Price List"],
  [/case[-_]?study/i, "Case Study"],
  [/resume|cv/i, "CV"],
  [/press[-_]?kit/i, "Press Kit"],
  [/white[-_]?paper/i, "White Paper"],
  [/logo/i, "Logo"],
  [/product/i, "Product"],
  [/team/i, "Team"],
  [/demo/i, "Demo"],
  [/intro/i, "Intro"],
  [/show[-_]?reel|reel/i, "Showreel"],
  [/treatment/i, "Treatment"],
  [/storyboard/i, "Storyboard"],
  [/mood[-_]?board/i, "Moodboard"],
  [/lookbook/i, "Lookbook"],
  [/invoice/i, "Invoice"],
  [/contract/i, "Contract"],
  [/\bnda\b/i, "NDA"],
  [/\bscript\b/i, "Script"],
];

/** iOS — extension list avoids the Photo Library / Take Photo action sheet. */
export const PORTFOLIO_GALLERY_ACCEPT = FILE_EXTENSIONS.photo.map((extension) => `.${extension}`).join(",");

/** Documents and media. Images stay on the gallery picker. */
export const PORTFOLIO_FILE_ACCEPT = (
  ["pdf", "presentation", "document", "spreadsheet", "audio"] as const
)
  .flatMap((type) => FILE_EXTENSIONS[type].map((extension) => `.${extension}`))
  .join(",");

/** @deprecated Use PORTFOLIO_FILE_ACCEPT */
export const PORTFOLIO_DOCUMENT_ACCEPT = PORTFOLIO_FILE_ACCEPT;

/** A new video file. Old stored videos stay. Voice notes do not come through here. */
export function isPortfolioVideoFile(file: { type: string; name: string }): boolean {
  if (file.type.startsWith("video/")) return true;
  return attachmentTypeForName(file.name) === "video";
}

export function detectAttachmentType(file: File): AttachmentContactType {
  for (const [mime, type] of MIME_TO_ATTACHMENT) {
    if (typeof mime === "string") {
      if (file.type === mime) return type;
    } else if (mime.test(file.type)) {
      return type;
    }
  }

  const named = attachmentTypeForName(file.name);
  if (named) return named;

  if (file.type.startsWith("image/")) return "photo";
  return "document";
}

export function inferAttachmentLabel(type: AttachmentContactType, filename: string): string {
  const base = filename.replace(/\.[^.]+$/, "").trim();

  for (const [pattern, label] of FILENAME_LABEL_RULES) {
    if (pattern.test(base) || pattern.test(filename)) return label;
  }

  const defaults: Record<AttachmentContactType, string> = {
    pdf: "PDF",
    photo: "Photo",
    presentation: "Presentation",
    document: "Document",
    spreadsheet: "Spreadsheet",
    audio: "Audio",
    video: "Video",
  };

  return defaults[type];
}

/** A pasted Google Maps or Apple Maps link. An address on its own does not become one. */
export function isMapLink(raw: string) {
  const value = raw.trim();
  if (!value) return false;
  let url: URL;
  try {
    url = new URL(value.startsWith("http") ? value : `https://${value}`);
  } catch {
    return false;
  }
  const host = url.hostname.replace(/^www\./, "").toLowerCase();
  const path = url.pathname.toLowerCase();
  if (host === "maps.apple.com" || host.endsWith(".maps.apple.com")) return true;
  if (host === "maps.google.com" || host.endsWith(".maps.google.com")) return true;
  if (host === "maps.app.goo.gl") return true;
  if ((host === "google.com" || host.endsWith(".google.com")) && path.startsWith("/maps")) return true;
  if (host === "goo.gl" && path.startsWith("/maps")) return true;
  return false;
}

export function matchSocialDomain(hostname: string): ContactType | null {
  const host = hostname.replace(/^www\./, "").toLowerCase();
  for (const [domain, type] of SOCIAL_DOMAIN_MAP) {
    if (host === domain || host.endsWith(`.${domain}`)) return type;
  }
  return null;
}

export function catalogCategory(type: ContactType): PortfolioCategory {
  const fromCatalog = PORTFOLIO_ITEM_CATALOG.find((entry) => entry.type === type);
  if (fromCatalog) return fromCatalog.category;
  if (type === "link" || type === "custom") return "product";
  return "identity";
}

export function cardShelfRank(type: ContactType): number {
  return CARD_SHELF_RANK[catalogCategory(type)];
}

export function cardItemShelfRank(item: ContactItem): number {
  if (item.type === "text" && classifyDescription(item.value) === "lifestyle") {
    return LIFESTYLE_TEXT_SHELF_RANK;
  }
  return cardShelfRank(item.type);
}

/** A named service. Mail, phone, a bare website, and files are not one. */
export function isPlatformLink(type: ContactType): boolean {
  if (
    type === "email" ||
    type === "phone" ||
    type === "website" ||
    type === "link" ||
    type === "text" ||
    type === "position" ||
    type === "custom" ||
    isAttachmentType(type)
  ) {
    return false;
  }
  return PORTFOLIO_ITEM_CATALOG.some((entry) => entry.type === type);
}

export function typeLabel(type: ContactType): string {
  const fromCatalog = PORTFOLIO_ITEM_CATALOG.find((entry) => entry.type === type);
  if (fromCatalog) return fromCatalog.label;

  const fallback: Record<ContactType, string> = {
    instagram: "Instagram",
    linkedin: "LinkedIn",
    meta: "Facebook",
    x: "X",
    youtube: "YouTube",
    tiktok: "TikTok",
    threads: "Threads",
    pinterest: "Pinterest",
    snapchat: "Snapchat",
    reddit: "Reddit",
    twitch: "Twitch",
    github: "GitHub",
    behance: "Behance",
    dribbble: "Dribbble",
    spotify: "Spotify",
    applemusic: "Apple Music",
    calendly: "Calendly",
    appstore: "App Store",
    playstore: "Google Play",
    website: "Website",
    email: "Email",
    phone: "Phone",
    pdf: "PDF",
    photo: "Photo",
    presentation: "Presentation",
    document: "Document",
    spreadsheet: "Spreadsheet",
    audio: "Audio",
    video: "Video",
    telegram: "Telegram",
    whatsapp: "WhatsApp",
    viber: "Viber",
    signal: "Signal",
    messenger: "Messenger",
    wechat: "WeChat",
    line: "LINE",
    discord: "Discord",
    kakaotalk: "KakaoTalk",
    zalo: "Zalo",
    vimeo: "Vimeo",
    soundcloud: "SoundCloud",
    link: "Website",
    text: "Description",
    position: "Position",
    custom: "Website",
  };

  return fallback[type] ?? "Link";
}
