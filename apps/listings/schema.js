import regions from "./regions.json" with { type: "json" };

export const kinds = {
  "sell-app": ["APP 出售", "Sell an app"],
  service: ["APP 代上架", "App publishing service"],
  "sell-account": ["出售开发者账户", "Sell a developer account"],
  "buy-app": ["购买 APP", "Buy an app"],
  "buy-account": ["购买开发者账户", "Buy a developer account"],
};

export const labels = {
  note: ["交付或需求说明","Delivery or request details"],
  title: ["标题", "Title"], platform: ["平台", "Platform"],
  regions: ["上架地区", "Regions"], category: ["应用分类", "App category"],
  package: ["包类型", "Package type"], mode: ["上架方式", "Publishing method"],
  features: ["功能", "Features"], custom: ["定制功能", "Custom features"],
  tracking: ["埋点", "Attribution"], account: ["账户类型", "Account type"],
  registration: ["注册类型", "Registration type"], warranty: ["质保", "Warranty"],
  warrantyDays: ["质保天数", "Warranty days"],
  price: ["价格（USDT）", "Price (USDT)"], min: ["最低预算（USDT）", "Minimum budget (USDT)"],
  max: ["最高预算（USDT）", "Maximum budget (USDT)"], days: ["交付周期（天）", "Delivery (days)"],
  hours: ["交付周期（小时）", "Delivery (hours)"], payer: ["担保费承担方", "Escrow fee payer"],
  channel: ["联系渠道", "Contact channel"], contact: ["联系方式", "Contact"],
};

const platform = { apple: ["App Store", "App Store"], google: ["Google Play", "Google Play"] };
const categories = {
  finance: ["金融", "Finance"], gaming: ["游戏", "Games"], accounting: ["财务", "Accounting"],
  tools: ["工具", "Tools"], social: ["社交", "Social"], entertainment: ["娱乐", "Entertainment"],
  commerce: ["购物/电商", "Shopping"], productivity: ["效率办公", "Productivity"],
  health: ["健康医疗", "Health"], education: ["教育", "Education"], lifestyle: ["生活实用", "Lifestyle"],
  photo: ["摄影与录像", "Photo and video"], news: ["新闻资讯", "News"],
  travel: ["出行导航", "Travel and navigation"], other: ["其他", "Other"],
};
const packages = { white: ["白包", "White-label"], feature: ["功能包", "Feature package"], existing: ["现包", "Existing package"] };
const features = {
  h5: ["任意更换 H5 链接", "Change H5 URL"], ab: ["AB 面开关", "AB switch"],
  status: ["状态栏颜色调整", "Status bar color"], routing: ["内外部跳转", "Internal and external navigation"],
  internal: ["内部跳转", "Internal navigation"], external: ["外部跳转", "External navigation"],
  hot: ["热更新", "Hot updates"],
};
const options = {
  platform, regions, category: categories, package: packages,
  mode: { variant: ["马甲包", "Variant package"], white: packages.white, feature: packages.feature, ab: ["AB 包", "AB package"] },
  features,
  custom: {
    logo: ["Logo", "Logo"], name: ["APP 名称", "App name"], category: ["应用类型", "App category"],
    summary: ["应用简介", "App description"], screenshots: ["应用展示图", "App screenshots"],
    native: ["原生包上架", "Native package publishing"], ...features,
  },
  tracking: { ad: ["AD","AD"], af: ["AF","AF"], both: ["AD&AF","AD&AF"], none: ["不支持", "Unavailable"] },
  account: {
    new: ["新开发者账户", "New developer account"], old: ["老开发者账户", "Established developer account"],
    white: ["带白包账号", "Account with white-label package"], feature: ["带功能包账号", "Account with feature package"],
  },
  registration: { business: ["企业", "Business"], personal: ["个人", "Individual"] },
  warranty: { no: ["无质保", "No warranty"], yes: ["有质保", "Warranty"] },
  payer: { seller: ["商家承担", "Seller pays"], buyer: ["买家承担", "Buyer pays"] },
  channel: { other: ["其他","Other"], qq: ["QQ","QQ"], wechat: ["微信","WeChat"], email: ["邮箱","Email"], telegram: ["Telegram","Telegram"], whatsapp: ["WhatsApp","WhatsApp"] },
};

export const statuses = {
  open: ["上架中", "Published"], hidden: ["已下架", "Hidden"],
  matched: ["已匹配", "Matched"], cancelled: ["已取消", "Cancelled"],
};

const types = {
  "sell-app": ["platform","regions","category","package","features","tracking","price","days"],
  service: ["platform","mode","regions","custom","tracking","price","days"],
  "sell-account": ["platform","account","price","hours"],
  "buy-app": ["platform","regions","category","package","features","tracking","min","max","hours"],
  "buy-account": ["platform","account","registration","min","max","hours"],
};
export const isBuyer = kind => kind.startsWith("buy-");
export const fields = kind => [...types[kind], "warranty", "warrantyDays", "payer"];
export const multiples = new Set(["regions","features","custom"]);

export function choices(kind, name) {
  if (name === "platform" && ["sell-app","service","sell-account","buy-account"].includes(kind)) {
    return { ...platform, other: ["其他","Other"] };
  }
  return options[name];
}

export function contactLink(channel, value) {
  if (channel === "email" && /^[^\s@<>?&#%,;]+@[^\s@<>?&#%,;]+\.[^\s@<>?&#%,;]+$/.test(value)) return "mailto:" + value;
  if (channel === "telegram" && /^@?[a-zA-Z0-9_]{5,32}$/.test(value)) return "https://t.me/" + value.replace(/^@/, "");
  if (channel === "whatsapp" && /^\+?[1-9]\d{6,14}$/.test(value)) return "https://wa.me/" + value.replace(/^\+/, "");
  if (channel === "qq" && /^[1-9]\d{4,11}$/.test(value)) return "https://wpa.qq.com/msgrd?v=3&uin=" + value;
  return null;
}
