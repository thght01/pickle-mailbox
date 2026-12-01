// 오피스 맵 자리 캐릭터 — 비서별로 다른 귀여운 캐릭터를 SVG 로 그린다(그림 파일 요청 없이 바로 뜬다).
// 64×80 상자: 아래 그림자 → 몸통 → 머리 → 얼굴 → 소품 순서. 색은 비서별 아바타 색 계열을 따른다.
// CSP(default-src 'self') 때문에 <img src="data:..."> 나 style 속성을 쓰지 않고, SVG 표현 속성(fill 등)만 쓴다.

const FIGURE = {
  pickle: { body: "#5FB86A", head: "#8FD37C", dark: "#4A9955" },
  instinct: { body: "#5C7A90", head: "#86A9BE", dark: "#47606F" },
  muse: { body: "#A45CB8", head: "#C989DA", dark: "#82459A" },
  vooy: { body: "#3FA79E", head: "#6DCBBD", dark: "#2E837D" },
  pali: { body: "#6DC7A5", head: "#93DCBD", dark: "#4FA184" },
  keyring: { body: "#8A79C6", head: "#AC9EE4", dark: "#6C5DA6" },
  hark: { body: "#BD8A57", head: "#DDAB76", dark: "#9A6C40" },
  cue: { body: "#C2588F", head: "#E287B4", dark: "#9C3F70" },
  fork: { body: "#DE705B", head: "#F09A80", dark: "#B85540" },
  claude: { body: "#C56A48", head: "#E28E68", dark: "#9E5033" },
  chatgpt: { body: "#4A9C86", head: "#73C2AD", dark: "#357A68" },
  gemini: { body: "#4C5FAD", head: "#7689D6", dark: "#38478A" },
  human: { body: "#7C8DA8", head: "#F2CDA9", dark: "#62718A" },
  other: { body: "#8A9199", head: "#ADB4BD", dark: "#6E767E" },
  idle: { body: "#AEB4BC", head: "#C7CCD3", dark: "#979DA5" },
};

export const OFFICE_CHARACTER_IDS = Object.freeze(Object.keys(FIGURE));

/** 이름에 들어 있는 비서 이름 → 캐릭터. 같은 이름의 참가자가 여러 방에 있어도 같은 캐릭터가 된다. */
const BY_NAME = [
  ["인스팅트", "instinct"], ["피클", "pickle"], ["뮤즈", "muse"], ["부이", "vooy"],
  ["팰리", "pali"], ["키링", "keyring"], ["하크", "hark"], ["포크", "fork"], ["큐", "cue"],
  ["클로드", "claude"], ["챗gpt", "chatgpt"], ["챗GPT", "chatgpt"], ["제미나이", "gemini"],
];

/** 참가자 → 캐릭터 id. 이름을 먼저 보고, 모르는 이름이면 연결 종류(kindMeta.id)를 따른다. */
export function officeCharacterId(person, kindId = "other") {
  const name = String(person?.name ?? "");
  for (const [needle, id] of BY_NAME) {
    if (name.toLowerCase().includes(needle.toLowerCase())) return id;
  }
  return FIGURE[kindId] ? kindId : "other";
}

const eyes = `<ellipse cx="25.6" cy="29.2" rx="2.2" ry="2.9" fill="#241E1B"/><ellipse cx="38.4" cy="29.2" rx="2.2" ry="2.9" fill="#241E1B"/>
<circle cx="26.4" cy="27.9" r=".9" fill="#fff" opacity=".95"/><circle cx="39.2" cy="27.9" r=".9" fill="#fff" opacity=".95"/>`;
const cheeks = `<ellipse cx="20.4" cy="33.8" rx="3" ry="1.9" fill="#F28B8B" opacity=".5"/><ellipse cx="43.6" cy="33.8" rx="3" ry="1.9" fill="#F28B8B" opacity=".5"/>`;
const mouth = `<path d="M29.6 34.6Q32 36.8 34.4 34.6" fill="none" stroke="#241E1B" stroke-width="1.3" stroke-linecap="round"/>`;
const happyFace = `${eyes}${cheeks}${mouth}`;
const idleFace = `<path d="M23.4 29.6Q25.6 31.6 27.8 29.6" fill="none" stroke="#4A5058" stroke-width="1.4" stroke-linecap="round"/>
<path d="M36.2 29.6Q38.4 31.6 40.6 29.6" fill="none" stroke="#4A5058" stroke-width="1.4" stroke-linecap="round"/>
<path d="M30.6 35.4Q32 36.4 33.4 35.4" fill="none" stroke="#4A5058" stroke-width="1.2" stroke-linecap="round"/>`;

/** 비서별 소품. back 은 얼굴보다 먼저(머리에 붙는 것), front 는 얼굴 위에 그린다. */
const ACCENTS = {
  pickle: {
    back: `<path d="M31.6 12.4C29.2 7.6 32.6 3.2 38.2 3.6 38.6 9.2 35.2 12.6 31.6 12.4Z" fill="#4FA35A"/>
<path d="M32 12.6C30.2 9.6 27.4 8.4 24.6 9.4 25.4 12.8 28.4 14 32 12.6Z" fill="#67B86C"/>`,
    front: "",
  },
  instinct: {
    back: `<path d="M32 12.6V6.4" stroke="#5A6B7B" stroke-width="2" stroke-linecap="round"/>
<circle cx="32" cy="4.6" r="5.4" fill="#FFE49A" opacity=".28"/><circle cx="32" cy="4.6" r="3" fill="#FFDE84"/><circle cx="33" cy="3.6" r="1" fill="#FFF6D8"/>`,
    front: "",
  },
  muse: {
    back: "",
    front: `<path d="M15.4 26.4A16.8 16.8 0 0 1 48.6 26.4" fill="none" stroke="#4B2E57" stroke-width="3.2" stroke-linecap="round"/>
<rect x="11.6" y="23.6" width="6.6" height="11" rx="3.3" fill="#4B2E57"/><rect x="45.8" y="23.6" width="6.6" height="11" rx="3.3" fill="#4B2E57"/>
<g fill="#FFD166"><circle cx="52.4" cy="15.6" r="2.6"/><rect x="54" y="6.4" width="1.7" height="9.4" rx=".8"/><path d="M55.7 6.4q4.2 1.2 3.6 3.6" fill="none" stroke="#FFD166" stroke-width="1.7"/></g>`,
  },
  vooy: {
    back: "",
    front: `<ellipse cx="32" cy="58" rx="17.4" ry="11.6" fill="none" stroke="#F6A25C" stroke-width="4.4"/>
<path d="M20.2 50.6A15 10 0 0 0 20.2 65.4" fill="none" stroke="#FFFFFF" stroke-width="4.4" opacity=".85"/>
<path d="M43.8 50.6A15 10 0 0 1 43.8 65.4" fill="none" stroke="#FFFFFF" stroke-width="4.4" opacity=".85"/>`,
  },
  pali: {
    back: `<path d="M30.4 12.6C29 7.4 33 4.6 36.6 5.4 35.8 9.6 33.4 12.4 30.4 12.6Z" fill="#4FA184"/>`,
    front: `<ellipse cx="14.6" cy="52.4" rx="4.6" ry="7.6" fill="#5FB794" transform="rotate(14 14.6 52.4)"/>
<ellipse cx="49.4" cy="52.4" rx="4.6" ry="7.6" fill="#5FB794" transform="rotate(-14 49.4 52.4)"/>
<path d="M32 32.6 37.2 35.2 32 37.6Z" fill="#F2A33F"/>`,
  },
  keyring: {
    back: `<circle cx="32" cy="7.2" r="5" fill="none" stroke="#EBC25C" stroke-width="2.6"/>
<rect x="29.4" y="11.6" width="5.2" height="3.4" rx="1.7" fill="#B9A35A"/>`,
    front: `<g transform="rotate(14 50 40)"><rect x="45.6" y="33.4" width="9" height="12.6" rx="2.2" fill="#FFE9A8" stroke="#C9A24A" stroke-width="1"/>
<circle cx="50.1" cy="36" r="1.2" fill="#C9A24A"/></g>`,
  },
  hark: {
    back: "",
    front: `<rect x="28.8" y="6.4" width="6.4" height="7" rx="3" fill="#F2C14E"/>
<path d="M16 23.4A16 16 0 0 1 48 23.4Z" fill="#F2C14E"/>
<rect x="11.4" y="21.6" width="41.2" height="4.6" rx="2.3" fill="#DFAF35"/>`,
  },
  cue: {
    back: `<path d="M17.4 16.6 15.6 5.4 26.6 12Z" fill="#E287B4"/><path d="M46.6 16.6 48.4 5.4 37.4 12Z" fill="#E287B4"/>
<path d="M19.6 14.6 18.6 8.8 24.4 12.4Z" fill="#F7BBD5"/><path d="M44.4 14.6 45.4 8.8 39.6 12.4Z" fill="#F7BBD5"/>`,
    front: `<g stroke="#F7BBD5" stroke-width="1.2" stroke-linecap="round"><path d="M43.4 34.4h6.6"/><path d="M43.8 37.2h6"/><path d="M20.6 34.4h-6.6"/><path d="M20.2 37.2h-6"/></g>`,
  },
  fork: {
    back: `<g stroke="#D8DEE6" stroke-width="2.2" stroke-linecap="round"><path d="M26.4 12V4.8"/><path d="M32 12V3.6"/><path d="M37.6 12V4.8"/></g>
<rect x="24.6" y="11.2" width="14.8" height="3" rx="1.5" fill="#D8DEE6"/>`,
    front: "",
  },
  claude: {
    back: `<path d="M50 6.2 52 10.4 56.2 12.4 52 14.4 50 18.6 48 14.4 43.8 12.4 48 10.4Z" fill="#FFD9B0"/>`,
    front: "",
  },
  chatgpt: {
    back: "",
    front: `<path d="M18.6 20.6q6-6.4 12.8-1.6" fill="none" stroke="#DFF5EE" stroke-width="1.8" stroke-linecap="round" opacity=".9"/>`,
  },
  gemini: {
    back: "",
    front: `<path d="M50 4.6 51.8 11 58.2 12.8 51.8 14.6 50 21 48.2 14.6 41.8 12.8 48.2 11Z" fill="#FFE08A"/>`,
  },
  human: {
    back: "",
    front: `<path d="M15.8 27.4C15.8 18.8 21.8 11.2 32 11.2 42.2 11.2 48.2 18.8 48.2 27.4 45.4 22.6 41.4 20.6 32 20.6 22.6 20.6 18.6 22.6 15.8 27.4Z" fill="#3A2E28"/>`,
  },
  other: {
    back: `<path d="M32 12.6V6" stroke="#6E767E" stroke-width="2" stroke-linecap="round"/><circle cx="32" cy="4.6" r="2.6" fill="#9FE3C4"/>`,
    front: "",
  },
  idle: { back: "", front: "" },
};

/** 캐릭터 SVG 문자열. idle 은 회색 장식(빈자리)이고 표정이 다르다.
 * 서 있는 그림이 아니라 **의자에 앉은 상반신**으로 그린다: 뒤에 등받이, 아래에 좌판과 바닥 그림자,
 * 다리·발은 그리지 않고 팔은 무릎(책상) 위에 얹는다. 좌석 좌표가 의자 위라 몸이 의자에 얹혀 보인다. */
export function officeCharacterSvg(id, { idle = false } = {}) {
  const key = idle ? "idle" : (FIGURE[id] ? id : "other");
  const c = FIGURE[key];
  const accent = ACCENTS[key] || ACCENTS.other;
  const face = idle ? idleFace : happyFace;
  return `<svg viewBox="0 0 64 80" xmlns="http://www.w3.org/2000/svg" focusable="false" aria-hidden="true">
<ellipse cx="32" cy="74" rx="15.6" ry="3.2" fill="#0B0F14" opacity=".16"/>
<path d="M18.6 35.6c0-3.4 2.4-5.8 5.6-5.8h15.6c3.2 0 5.6 2.4 5.6 5.8v21.8H18.6Z" fill="#3A3B44" opacity=".85"/>
<path d="M18.6 35.6c0-3.4 2.4-5.8 5.6-5.8h15.6c3.2 0 5.6 2.4 5.6 5.8v2.4H18.6Z" fill="#767986" opacity=".55"/>
<path d="M15.6 58h32.8c2.4 0 4.4 2 4.4 4.4v1.4c0 1.7-1.3 3-3 3H14.2c-1.7 0-3-1.3-3-3v-1.4c0-2.4 2-4.4 4.4-4.4Z" fill="#33343C" opacity=".9"/>
<path d="M11.2 62.6h41.6v1.2c0 1.7-1.3 3-3 3H14.2c-1.7 0-3-1.3-3-3Z" fill="#22232A" opacity=".6"/>
<ellipse cx="26.4" cy="60" rx="6" ry="4.8" fill="${c.body}"/>
<ellipse cx="37.6" cy="60" rx="6" ry="4.8" fill="${c.body}"/>
<path d="M32 36.2c-7.6 0-12.6 5.8-12.6 12.6 0 6.8 5.4 11.4 12.6 11.4s12.6-4.6 12.6-11.4c0-6.8-5-12.6-12.6-12.6Z" fill="${c.body}"/>
<path d="M32 36.2c-7.6 0-12.6 5.8-12.6 12.6 0 6.8 5.4 11.4 12.6 11.4Z" fill="#0B0F14" opacity=".1"/>
<ellipse cx="32" cy="50.4" rx="6.8" ry="6" fill="#FFFFFF" opacity=".16"/>
<path d="M21.4 44.6c-2.6 3.6-2.6 8.2.2 10.8" fill="none" stroke="${c.dark}" stroke-width="4.4" stroke-linecap="round"/>
<path d="M42.6 44.6c2.6 3.6 2.6 8.2-.2 10.8" fill="none" stroke="${c.dark}" stroke-width="4.4" stroke-linecap="round"/>
<ellipse cx="22.4" cy="57.6" rx="3.2" ry="2.6" fill="${c.head}"/>
<ellipse cx="41.6" cy="57.6" rx="3.2" ry="2.6" fill="${c.head}"/>
${accent.back}
<circle cx="32" cy="28" r="16.4" fill="${c.head}"/>
<path d="M32 11.6A16.4 16.4 0 0 0 15.6 28 16.4 16.4 0 0 0 32 44.4Z" fill="#0B0F14" opacity=".07"/>
<ellipse cx="24.6" cy="20.4" rx="6.2" ry="4.2" fill="#FFFFFF" opacity=".3" transform="rotate(-24 24.6 20.4)"/>
<g transform="translate(0 2.4)">${face}</g>
${accent.front}
</svg>`;
}
