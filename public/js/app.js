// 아르센 우편함 v2 메인 앱 컨트롤러 (화면 1~9 라우팅 · 폴링 · 보안 수칙 통합)

import { apiRequest, isAuthRefusal } from "./api.js?v=2.8.6";
import { applyChatPreferences, notifyAssistantReply, openChatSettings, shouldSubmitMessage } from "./chat-settings.js?v=2.8.6";
import {
  BRAND_NAME,
  HERO_TAGLINE,
  IDLE_THRESHOLD_MS,
  POLL_ACTIVE_MS,
  POLL_IDLE_MS,
  POLL_OVERVIEW_ACTIVE_MS,
  POLL_OVERVIEW_IDLE_MS,
  SENSITIVE_PATTERN,
  SPACE_LIMITS,
  TRUST_NOTICE_SHORT,
  errorMessage,
  kindMeta,
  validateMessageInput,
} from "./constants.js?v=2.8.6";
import {
  buildAvatar,
  buildHeroIllustration,
  buildLiveScheduleNode,
  describeAssistantSchedule,
  buildPwaIllustration,
  buildSafeMessageNodes,
  buildThemeSelector,
  clearNode,
  dateKeyOf,
  el,
  filterFreshMessages,
  formatAgo,
  formatDateLabel,
  formatTime,
  icon,
  nowSeconds,
  refreshLiveCheckNodes,
} from "./dom.js?v=2.8.6&mobile=1";
import { replyPreview } from "./message-tables.js?v=2.8.6&mobile=1";
import {
  clearRoomKey,
  clearSpaceKey,
  consumeUrlFragmentKey,
  getRoomKey,
  getSpaceKey,
  isRoomRemembered,
  isSpaceRemembered,
  parsePastedKeyInput,
  setRoomKey,
  setRoomRemember,
  setSpaceKey,
  setSpaceRemember,
} from "./keystore.js?v=2.8.6";
import {
  createSheetManager,
  makeTwoStepButton,
  openAddParticipantSheet,
  openBoardItemSheet,
  openCompareSheet,
  openMobileMembersSheet,
  openParticipantDetailSheet,
  openRelaySheet,
  openRoomCreateSheet,
  openRoomManageSheet,
  serverParticipantStatus,
} from "./sheets.js?v=2.8.6&history=2&maintenance=1&board=16&mobile=1";
import { PARTICIPANT_FILTERS, participantNotes, participantRole, participantRoleLabel } from "./participant-avatar.js?v=2.8.6";
import { OFFICE_MAX_SCALE, OFFICE_VIEW_RESET, chipFocusNext, clampView, panBy, zoomAt } from "./office-view.js?v=2.8.6";
import {
  OFFICE_BG_URL,
  OFFICE_FOCUS_X,
  OFFICE_KEEP_CLEAR,
  OFFICE_SEATS,
  OFFICE_TABLES,
  assignOfficeSeats,
  emptyOfficeSeats,
  officeBubbleText,
  officeNameKey,
  officeUniqueByName,
  officeWorldBox,
  pickOfficeBubbles,
} from "./office-seats.js?v=2.8.6&board=18";
import { officeCharacterId, officeCharacterSvg } from "./office-characters.js?v=2.8.6";
import { initTheme } from "./theme.js?v=2.8.6";
import { createImagePicker, createImageViewer, formatImageBytes, postImage } from "./images.js?v=2.8.6";
import {
  MESSAGE_VIEW_BUBBLE,
  readMessageView,
  toggleMessageView,
  writeMessageView,
} from "./message-view.js?v=2.8.6";

initTheme();
applyChatPreferences();

const appRoot = document.getElementById("app-root");
const sheetRoot = document.getElementById("sheet-root");
const sheets = createSheetManager(sheetRoot);
const imageViewer = createImageViewer();
const SPACE_KEY_ONCE_NOTICE = "이 링크가 로그인 열쇠예요(1회만 표시). 서버에 원문이 남지 않아 다시 볼 수 없으니 지금 복사해 보관하세요.";
let composerPicker;
let composerChips;
let composerMention;

// PWA 설치 프롬프트 보관(지원 브라우저)
let deferredInstallPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
});

// 전역 런타임 상태 (세대 번호로 거절 전/키 교체 전 시작된 읽기 결과 무효화)
const state = {
  route: "landing", // 'landing' | 'app' | 'guest'
  guestRoomId: null,
  landingStep: "home", // 'home' | 'create' | 'recover' | 'save_key'
  pendingEnrollment: null, // { key, recoveryCodes, isRecovery } (1회 표시 후 즉시 파기)

  sessionGen: 1,
  roomGen: 1,

  meInfo: null,
  rooms: [],
  currentRoomId: "",
  participantsByRoom: new Map(),
  messages: [],
  questions: new Map(),
  notificationsArmed: false,
  lastMessageId: 0,
  historyOpened: false,
  historyBefore: null,
  historyRequest: null,
  historyError: "",
  retentionDays: 30,
  retentionRevision: 0,
  avatarUrls: new Map(),
  avatarPending: new Map(),
  imageUploads: false,
  imageMaxBytes: undefined,
  imageMaxEdge: undefined,
  imageDraft: null,
  imageRevision: null,
  memberFilter: "all",
  guestMeta: { roomName: "", meName: "", meId: "" },
  replyTo: null,
  // v2.8 방 도구 — 북마크·스레드·검색·진행 단계 상태
  bookmarks: new Set(),
  bookmarkOnly: false,
  // '더보기'로 펼친 긴 글 — 다시 그려도 접히지 않게 기억한다(방을 바꾸면 비운다).
  expandedMessages: new Set(),
  threadView: false,
  threadOpen: new Set(),
  // v2.8.5 보기 전환 — 'card'(카드 보기, 지금까지의 기본) | 'bubble'(아이메시지형 말풍선 보기)
  messageView: readMessageView(typeof window === "undefined" ? null : window.localStorage),
  searchQuery: "",
  searchResults: [],
  searchCount: 0,
  searchState: "idle",
  searchError: "",
  searchTimer: null,

  mobilePane: "rooms", // 'rooms' | 'chat' | 'settings'
  settingsOpen: false,
  // 📊 현황판 탭 — 대화와 오가며 쓰는 업무 보드
  boardOpen: false,
  boardTab: "board", // "board" | "office"
  officeView: { s: 1, x: 0, y: 0 },
  officeChatty: false, // 수다모드: 말풍선에 마지막 대화 한 줄
  queueCollapsed: false, // '지금 내 손이 필요한 핵심 N건' 접기/펼치기
  officeFocus: null, // 강조 중인 참가자 id
  board: null, // { items, counts, rooms, reports, limits, now }
  boardLoading: false,
  boardError: "",
  boardNotice: "",
  boardTimer: null,
  rightPanelCollapsed: false,

  statusBanner: null, // { kind: 'warn'|'danger'|'accent', text: string }
  offline: typeof navigator !== "undefined" ? !navigator.onLine : false,

  lastInputAt: Date.now(),
  lastOverviewAt: 0,
  actionMsgId: null, // 터치에서 답장 버튼을 펼친 글
  pollTimer: null,
  expirySweepTimer: null,
};

// 노트북 폭(~1024px)에서는 대화창이 좁아지므로 참가자 패널은 접힌 채 시작한다.
state.rightPanelCollapsed = window.innerWidth < 1200;

// 저장해 둔 보기를 첫 그림 전에 <html>에 표식한다(카드 보기는 표식을 지워 예전과 똑같이 둔다).
function applyMessageView(view) {
  const root = document.documentElement;
  if (!root) return view;
  if (view === MESSAGE_VIEW_BUBBLE) root.dataset.messageView = MESSAGE_VIEW_BUBBLE;
  else delete root.dataset.messageView;
  return view;
}
applyMessageView(state.messageView);

/** 보기를 바꾸고 기억한다. 대화를 다시 그리지 않고 CSS 표식만 바꾼다(스크롤·펼친 글 그대로). */
function setMessageView(view) {
  state.messageView = applyMessageView(view);
  writeMessageView(window.localStorage, state.messageView);
  chatToolsSync?.();
  // 폭이 바뀌면 5줄에 들어가던 글이 넘칠 수 있으니 다시 잰다.
  scheduleClampMeasure(document.getElementById("messages-scroll-box"));
}

function bumpSessionGen() {
  state.sessionGen += 1;
  state.roomGen += 1;
  state.historyRequest = null;
}

function bumpRoomGen() {
  if (sheetRoot.querySelector(".message-full-text")) sheets.closeSheet();
  state.roomGen += 1;
  state.historyRequest = null;
}

function stopTimers() {
  if (state.pollTimer !== null) {
    clearTimeout(state.pollTimer);
    state.pollTimer = null;
  }
  if (state.boardTimer !== null) {
    clearTimeout(state.boardTimer);
    state.boardTimer = null;
  }
}

function resetHistory() {
  state.lastMessageId = 0;
  state.historyOpened = false;
  state.historyBefore = null;
  state.historyRequest = null;
  state.historyError = "";
}

function resetImages() {
  imageViewer.clear();
  if (state.imageDraft) URL.revokeObjectURL(state.imageDraft.url);
  state.imageDraft = null;
  state.imageRevision = null;
  state.imageUploads = false;
  state.imageMaxBytes = undefined;
  state.imageMaxEdge = undefined;
  composerPicker = undefined;
  composerMention = undefined;
}

function resetSessionView() {
  bumpSessionGen();
  resetImages();
  state.pendingEnrollment = null;
  state.rooms = [];
  state.currentRoomId = "";
  state.participantsByRoom.clear();
  clearAvatarUrls();
  state.messages = [];
  state.questions.clear();
  state.notificationsArmed = false;
  resetHistory();
  state.retentionDays = 30;
  state.retentionRevision = 0;
  state.guestMeta = { roomName: "", meName: "", meId: "" };
  state.replyTo = null;
  state.meInfo = null;
  state.lastOverviewAt = 0;
  state.mobilePane = "rooms";
  state.settingsOpen = false;
  state.boardOpen = false;
  state.board = null;
  state.boardLoading = false;
  state.boardError = "";
  state.boardNotice = "";
  state.rightPanelCollapsed = false;
}

function closeSpace() {
  resetSessionView();
  clearSpaceKey();
  state.landingStep = "home";
  navigateTo("/");
}

/** 확정 거절(HTTP 401/403, key_epoch_invalid) 발생 시 메모리·복사 원본·화면 목록 즉시 파기 */
function handleDefinitiveAuthRefusal(err, isGuest = false) {
  resetSessionView();
  stopTimers();
  sheets.closeSheet();
  if (isGuest && state.guestRoomId) {
    clearRoomKey(state.guestRoomId);
  } else {
    clearSpaceKey();
  }
  state.statusBanner = {
    kind: "danger",
    text: errorMessage(err),
  };
  renderApp();
}

/** 방 단위 확정 거절(404 not_found 등) 시 해당 방 본문·참가자 캐시 즉시 파기 */
function wipeCurrentRoomCache(err) {
  bumpRoomGen();
  resetImages();
  state.messages = [];
  state.questions.clear();
  state.notificationsArmed = false;
  resetHistory();
  state.replyTo = null;
  if (state.currentRoomId) {
    state.participantsByRoom.delete(state.currentRoomId);
  }
  state.statusBanner = {
    kind: "danger",
    text: errorMessage(err),
  };
}

/** 보안 수칙 3: 폴링 성공 여부와 무관하게 30일 지난 글을 메모리와 화면에서 즉시 제거 */
function pruneExpiredMessagesNow() {
  const beforeLen = state.messages.length;
  if (!beforeLen) return false;
  state.messages = filterFreshMessages(state.messages, nowSeconds(), state.retentionDays);
  const openMessageId = sheetRoot.querySelector(".message-full-text")?.dataset.messageId;
  if (openMessageId && !state.messages.some((message) => String(message.id) === openMessageId)) sheets.closeSheet();
  imageViewer.keep(state.messages.filter((message) => message.image).map(({ id }) => id));
  return state.messages.length !== beforeLen;
}

function downloadTextFile(filename, content) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: "text/plain;charset=utf-8" });
  const objUrl = URL.createObjectURL(blob);
  const a = el("a", { href: objUrl, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(objUrl), 1000);
}

let turnstileLoading;
let disposeTurnstile;

function createTurnstileControl(onTokenChange) {
  const sitekey = document.querySelector('meta[name="turnstile-sitekey"]')?.getAttribute("content")?.trim() || "";
  const isLocal = ["127.0.0.1", "localhost", "[::1]"].includes(window.location.hostname);
  if (isLocal && sitekey === "1x00000000000000000000AA") {
    const check = el("input", { type: "checkbox" });
    const reset = () => {
      check.checked = false;
      onTokenChange("");
    };
    check.addEventListener("change", () => {
      onTokenChange(check.checked ? "XXXX.DUMMY.TOKEN.XXXX" : "");
    });
    return {
      element: el("label", { className: "check-row" }, check, "사람 확인 (로컬 테스트)"),
      reset,
    };
  }

  const slot = el("div", { className: "field" });
  let widget;
  const unavailable = () => {
    onTokenChange("");
    slot.textContent = "사람 확인을 불러올 수 없습니다. 잠시 뒤 다시 열어 주세요.";
  };
  if (!sitekey) {
    unavailable();
  } else {
    turnstileLoading ??= new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.onload = () => typeof window.turnstile?.render === "function" ? resolve() : script.onerror();
      script.onerror = () => {
        script.remove();
        turnstileLoading = undefined;
        reject();
      };
      document.head.append(script);
    });
    turnstileLoading.then(() => {
      if (!slot.isConnected) return;
      widget = window.turnstile.render(slot, {
        sitekey,
        size: "flexible",
        callback: onTokenChange,
        "expired-callback": () => onTokenChange(""),
        "error-callback": () => onTokenChange(""),
      });
    }).catch(unavailable);
  }
  disposeTurnstile = () => {
    if (widget !== undefined) window.turnstile.remove(widget);
  };
  return {
    element: slot,
    reset: () => {
      onTokenChange("");
      if (widget !== undefined) window.turnstile.reset(widget);
    },
  };
}

/* =========================================================================
   라우트 판별 및 부트스트랩
   ========================================================================= */
function resolveRouteAndConsumeKey() {
  const { pathname } = window.location;
  const guestMatch = /^\/r\/([\w-]+)\/?$/.exec(pathname);

  if (guestMatch) {
    const roomId = guestMatch[1];
    consumeUrlFragmentKey(roomId);
    state.route = "guest";
    state.guestRoomId = roomId;
    return;
  }

  const consumed = consumeUrlFragmentKey(null);
  if (pathname === "/app" || pathname.startsWith("/app/")) {
    state.route = "app";
    return;
  }

  // '/' 에서 #k=ams_... 열쇠 링크로 들어온 경우 즉시 /app 으로 전환
  if (consumed.type === "space" && consumed.captured) {
    window.history.replaceState(null, "", "/app");
    state.route = "app";
    return;
  }

  state.route = "landing";
}

function navigateTo(pathname) {
  stopTimers();
  sheets.closeSheet();
  state.statusBanner = null;
  if (pathname === "/app") {
    state.pendingEnrollment = null;
    state.landingStep = "home";
  }
  window.history.pushState(null, "", pathname);
  resolveRouteAndConsumeKey();
  bootCurrentRoute();
}

window.addEventListener("popstate", () => {
  resetRoomView("");
  state.participantsByRoom.clear();
  clearAvatarUrls();
  sheets.closeSheet();
  resolveRouteAndConsumeKey();
  bootCurrentRoute();
});

/* =========================================================================
   화면 1 & 2: 첫 화면 (/) · 공간 만들기 · 복구 · 열쇠 저장 화면
   ========================================================================= */
function renderLandingPage() {
  disposeTurnstile?.();
  disposeTurnstile = undefined;
  clearNode(appRoot);

  const header = el(
    "header",
    { className: "public-header" },
    el(
      "a",
      {
        className: "brand-lockup",
        href: "/",
        onClick: (e) => {
          e.preventDefault();
          state.pendingEnrollment = null;
          state.landingStep = "home";
          renderLandingPage();
        },
      },
      el("span", { className: "brand-mark-box", "aria-hidden": "true" }, icon("mail")),
      el("span", { text: BRAND_NAME }),
    ),
    el(
      "div",
      { className: "action-row" },
      buildThemeSelector("테마 모드"),
      el("a", { className: "btn", href: "/help.html", text: "도움말·안내" }),
    ),
  );

  const main = el("main", { id: "main-focus", tabindex: "-1" });

  if (state.landingStep === "home") {
    const hasSavedSpace = Boolean(getSpaceKey());
    const savedBanner = hasSavedSpace
      ? el(
          "div",
          { className: "banner banner-accent" },
          el("span", { text: "내 공간이 열려 있어요." }),
          el(
            "button",
            {
              type: "button",
              className: "btn btn-primary",
              onClick: () => navigateTo("/app"),
            },
            "내 공간 바로 열기",
          ),
        )
      : null;

    if (savedBanner) main.appendChild(savedBanner);
    main.appendChild(
      el(
        "section",
        { className: "hero-card", "aria-labelledby": "hero-heading" },
        el("h1", { id: "hero-heading", className: "hero-lead", text: HERO_TAGLINE }),
        el("div", { className: "hero-illustration" }, buildHeroIllustration()),
        el(
          "div",
          { className: "hero-actions" },
          el(
            "button",
            {
              type: "button",
              className: "btn btn-primary btn-block",
              onClick: () => {
                state.landingStep = "create";
                renderLandingPage();
              },
            },
            icon("plus", "icon-sm"),
            "내 공간 만들기",
          ),
          el(
            "button",
            {
              type: "button",
              className: "btn btn-block",
              onClick: () => {
                state.landingStep = "recover";
                renderLandingPage();
              },
            },
            "이미 있어요 (열쇠·복구)",
          ),
        ),
      ),
    );
  } else if (state.landingStep === "create") {
    main.appendChild(buildCreateSpaceView());
  } else if (state.landingStep === "recover") {
    main.appendChild(buildRecoverSpaceView());
  } else if (state.landingStep === "save_key" && state.pendingEnrollment) {
    main.appendChild(buildSaveKeyView(state.pendingEnrollment));
  }

  const footer = el(
    "footer",
    { className: "public-footer" },
    el(
      "div",
      { className: "footer-links" },
      el("a", { className: "link-nav", href: "/help.html#guide", text: "이용 안내·도움말" }),
      el("a", { className: "link-nav", href: "/help.html#privacy", text: "개인정보·보관 안내" }),
    ),
  );

  appRoot.appendChild(el("div", { className: "public-page" }, header, main, footer));
}

function buildCreateSpaceView() {
  let turnstileToken = "";
  const inviteInput = el("input", {
    id: "signup-invite-code",
    className: "input",
    type: "text",
    maxlength: "128",
    autocomplete: "off",
    placeholder: "베타 초대 코드를 입력하세요",
  });
  const errBox = el("p", { className: "composer-feedback", role: "alert", hidden: true });
  const submitBtn = el(
    "button",
    { type: "submit", className: "btn btn-primary btn-block", disabled: true },
    "내 공간 만들기",
  );

  function syncBtn() {
    submitBtn.disabled = !inviteInput.value.trim() || !turnstileToken;
  }
  inviteInput.addEventListener("input", syncBtn);

  const turnstile = createTurnstileControl((tok) => {
    turnstileToken = tok;
    syncBtn();
  });

  const form = el(
    "form",
    {
      className: "flow-card",
      onSubmit: async (e) => {
        e.preventDefault();
        if (!inviteInput.value.trim() || !turnstileToken) return;
        submitBtn.disabled = true;
        errBox.hidden = true;
        try {
          const res = await apiRequest("/api/spaces", {
            method: "POST",
            body: { invite: inviteInput.value.trim(), turnstile: turnstileToken },
          });
          setSpaceKey(res.key, false);
          state.pendingEnrollment = {
            key: res.key,
            recoveryCodes: Array.isArray(res.recovery_codes) ? res.recovery_codes : [],
            isRecovery: false,
          };
          state.landingStep = "save_key";
          renderLandingPage();
        } catch (err) {
          errBox.textContent = errorMessage(err);
          errBox.hidden = false;
          turnstile.reset();
        }
      },
    },
    el(
      "div",
      { className: "action-row" },
      el(
        "button",
        {
          type: "button",
          className: "btn btn-ghost",
          onClick: () => {
            state.landingStep = "home";
            renderLandingPage();
          },
        },
        icon("arrowLeft", "icon-sm"),
        "첫 화면",
      ),
    ),
    el("h1", { text: "내 공간 만들기" }),
    el(
      "div",
      { className: "field" },
      el("label", { className: "field-label", for: "signup-invite-code", text: "초대 코드" }),
      inviteInput,
    ),
    turnstile.element,
    errBox,
    submitBtn,
  );

  return form;
}

function buildRecoverSpaceView() {
  // 1) 저장한 열쇠 링크로 바로 열기
  const pasteInput = el("input", {
    id: "paste-key-link",
    className: "input",
    type: "password",
    autocomplete: "off",
    placeholder: "저장해 둔 열쇠 링크(#k=ams_...) 또는 열쇠 붙여넣기",
  });
  const rememberCheck = el("input", { type: "checkbox", checked: isSpaceRemembered() });
  const pasteErr = el("p", { className: "composer-feedback", role: "alert", hidden: true });

  const openForm = el(
    "form",
    {
      className: "doc-list",
      onSubmit: (e) => {
        e.preventDefault();
        const parsed = parsePastedKeyInput(pasteInput.value);
        pasteInput.value = "";
        if (!parsed) {
          pasteErr.textContent = "올바른 공간 열쇠 링크(#k=ams_...) 또는 초대 링크를 입력해 주세요.";
          pasteErr.hidden = false;
          return;
        }
        if (parsed.type === "space") {
          setSpaceKey(parsed.key, rememberCheck.checked);
          navigateTo("/app");
          return;
        }
        if (parsed.type === "participant" && parsed.roomId) {
          setRoomKey(parsed.roomId, parsed.key, rememberCheck.checked);
          navigateTo(`/r/${encodeURIComponent(parsed.roomId)}/`);
          return;
        }
        pasteErr.textContent = "참가자 열쇠는 방 주소(/r/방번호/#k=...) 전체 링크로 입력해 주세요.";
        pasteErr.hidden = false;
      },
    },
    el("h2", { text: "열쇠 링크로 바로 열기" }),
    el(
      "div",
      { className: "field" },
      el("label", { className: "field-label", for: "paste-key-link", text: "내 열쇠 링크 또는 열쇠" }),
      pasteInput,
    ),
    el("label", { className: "check-row" }, rememberCheck, el("span", { text: "이 기기에 열쇠 기억하기 (선택)" })),
    pasteErr,
    el("button", { type: "submit", className: "btn btn-primary btn-block" }, "공간 열기"),
  );

  // 2) 복구 코드로 새 공간 키 받기
  let recoverTurnstile = "";
  const codeInput = el("input", {
    id: "recover-code-input",
    className: "input",
    type: "text",
    autocomplete: "off",
    placeholder: "복구 코드 1개 입력 (amr_...)",
  });
  const recErr = el("p", { className: "composer-feedback", role: "alert", hidden: true });
  const recBtn = el(
    "button",
    { type: "submit", className: "btn btn-block", disabled: true },
    "복구 코드로 새 열쇠 발급",
  );
  function syncRec() {
    recBtn.disabled = !codeInput.value.trim() || !recoverTurnstile;
  }
  codeInput.addEventListener("input", syncRec);

  const turnstile = createTurnstileControl((tok) => {
    recoverTurnstile = tok;
    syncRec();
  });

  const recoverForm = el(
    "form",
    {
      className: "doc-list",
      onSubmit: async (e) => {
        e.preventDefault();
        if (!codeInput.value.trim() || !recoverTurnstile) return;
        recBtn.disabled = true;
        recErr.hidden = true;
        try {
          const res = await apiRequest("/api/spaces/recover", {
            method: "POST",
            body: { code: codeInput.value.trim(), turnstile: recoverTurnstile },
          });
          codeInput.value = "";
          bumpSessionGen();
          setSpaceKey(res.key, false);
          state.pendingEnrollment = {
            key: res.key,
            recoveryCodes: [],
            isRecovery: true,
            activeParticipants: res.active_participants,
          };
          state.landingStep = "save_key";
          renderLandingPage();
        } catch (err) {
          recErr.textContent = errorMessage(err);
          recErr.hidden = false;
          turnstile.reset();
        }
      },
    },
    el("h2", { text: "열쇠를 잃어버렸나요? (복구 코드 사용)" }),
    el(
      "div",
      { className: "field" },
      el("label", { className: "field-label", for: "recover-code-input", text: "복구 코드" }),
      codeInput,
    ),
    turnstile.element,
    recErr,
    recBtn,
  );

  return el(
    "div",
    { className: "flow-card" },
    el(
      "div",
      { className: "action-row" },
      el(
        "button",
        {
          type: "button",
          className: "btn btn-ghost",
          onClick: () => {
            state.landingStep = "home";
            renderLandingPage();
          },
        },
        icon("arrowLeft", "icon-sm"),
        "첫 화면",
      ),
    ),
    openForm,
    el("hr", { className: "date-divider" }),
    recoverForm,
  );
}

/** 화면 2 후반: 열쇠 저장 화면 ('저장했어요' 체크 전에는 진행 불가) */
function buildSaveKeyView(enrollment) {
  const keyLink = `${window.location.origin}/app#k=${encodeURIComponent(enrollment.key)}`;
  const copyFeedback = el("p", { className: "field-hint", role: "status", "aria-live": "polite" });

  const rememberCheckbox = el("input", { type: "checkbox", checked: isSpaceRemembered() });
  rememberCheckbox.addEventListener("change", () => {
    setSpaceRemember(rememberCheckbox.checked);
  });

  const savedConfirmCheckbox = el("input", { type: "checkbox" });
  const proceedBtn = el(
    "button",
    {
      type: "button",
      className: "btn btn-primary btn-block",
      disabled: true,
      onClick: () => {
        if (!savedConfirmCheckbox.checked) return;
        navigateTo("/app");
      },
    },
    "내 공간으로 들어가기",
  );
  savedConfirmCheckbox.addEventListener("change", () => {
    proceedBtn.disabled = !savedConfirmCheckbox.checked;
  });

  const codesSection = enrollment.recoveryCodes.length
    ? el(
        "div",
        { className: "doc-list" },
        el("h2", { text: "복구 코드 10개 (1회만 표시)" }),
        el(
          "ol",
          { className: "recovery-grid" },
          ...enrollment.recoveryCodes.map((c, idx) =>
            el(
              "li",
              { className: "recovery-item" },
              el("span", { className: "recovery-num", text: `${idx + 1}.` }),
              el("span", { text: c }),
            ),
          ),
        ),
        el(
          "div",
          { className: "action-row" },
          el(
            "button",
            {
              type: "button",
              className: "btn",
              onClick: async () => {
                try {
                  await navigator.clipboard.writeText(enrollment.recoveryCodes.join("\n"));
                  copyFeedback.textContent = "복구 코드 10개를 클립보드에 복사했습니다.";
                } catch {
                  copyFeedback.textContent = "자동 복사가 제한되었습니다. txt 저장을 이용해 주세요.";
                }
              },
            },
            icon("copy", "icon-sm"),
            "복구 코드 복사",
          ),
          el(
            "button",
            {
              type: "button",
              className: "btn",
              onClick: () => {
                const body = [
                  "피클 우편함 복구 코드 (각 코드는 1회용, 타인 공유 금지)",
                  `발급 시각: ${new Date().toISOString()}`,
                  "",
                  ...enrollment.recoveryCodes.map((c, i) => `${String(i + 1).padStart(2, "0")}. ${c}`),
                  "",
                ].join("\n");
                downloadTextFile("arsen-mailbox-recovery-codes.txt", body);
                copyFeedback.textContent = "복구 코드 txt 파일을 저장했습니다.";
              },
            },
            icon("download", "icon-sm"),
            "txt 저장",
          ),
        ),
      )
    : null;

  const nativeInstallBtn = deferredInstallPrompt
    ? el(
        "button",
        {
          type: "button",
          className: "btn",
          onClick: async () => {
            if (!deferredInstallPrompt) return;
            deferredInstallPrompt.prompt();
            deferredInstallPrompt = null;
          },
        },
        "이 기기 홈 화면에 바로 설치",
      )
    : null;

  return el(
    "section",
    { className: "flow-card", "aria-labelledby": "save-key-heading" },
    el("h1", {
      id: "save-key-heading",
      text: enrollment.isRecovery ? "새 열쇠가 발급되었습니다" : "내 열쇠 링크와 복구 코드를 저장하세요",
    }),
    el(
      "div",
      { className: "banner banner-warn" },
      el("span", {
        text: SPACE_KEY_ONCE_NOTICE,
      }),
    ),
    el("div", { className: "key-box", text: keyLink }),
    enrollment.activeParticipants > 0
      ? el("p", { className: "banner banner-warn", text: `기존 참가자 열쇠 ${enrollment.activeParticipants}개는 계속 유효합니다. 유출이 걱정되면 방에서 해당 참가자를 끊어 주세요.` })
      : null,
    el(
      "div",
      { className: "action-row" },
      el(
        "button",
        {
          type: "button",
          className: "btn btn-primary",
          onClick: async () => {
            try {
              await navigator.clipboard.writeText(keyLink);
              copyFeedback.textContent = "내 열쇠 링크를 복사했습니다.";
            } catch {
              copyFeedback.textContent = "자동 복사가 되지 않았습니다. 위 상자의 주소를 직접 선택해 복사하세요.";
            }
          },
        },
        icon("copy", "icon-sm"),
        "내 열쇠 링크 복사",
      ),
      nativeInstallBtn,
    ),
    copyFeedback,
    el(
      "label",
      { className: "check-row" },
      rememberCheckbox,
      el("span", { text: "이 기기에 열쇠 기억 (공용 기기에서는 끄세요)" }),
    ),
    codesSection,
    el(
      "div",
      { className: "doc-list" },
      el("h3", { text: "홈 화면 추가 안내" }),
      el(
        "div",
        { className: "pwa-guide-grid" },
        el(
          "div",
          { className: "pwa-guide-card" },
          el("strong", { text: "iOS (Safari)" }),
          buildPwaIllustration("ios"),
          el("span", { className: "field-hint", text: "공유 버튼(□↑) → 홈 화면에 추가" }),
        ),
        el(
          "div",
          { className: "pwa-guide-card" },
          el("strong", { text: "Android (Chrome)" }),
          buildPwaIllustration("android"),
          el("span", { className: "field-hint", text: "우측 상단 메뉴(⋮) → 홈 화면에 추가" }),
        ),
      ),
    ),
    el(
      "label",
      { className: "check-row" },
      savedConfirmCheckbox,
      el("strong", { text: "열쇠 링크와 복구 코드를 안전한 곳에 저장했어요" }),
    ),
    proceedBtn,
  );
}

/* =========================================================================
   화면 3 · 4 · 5 · 7 · 8: 공간 주인 앱 (/app)
   ========================================================================= */
function currentRoom() {
  return state.rooms.find((r) => r.room_id === state.currentRoomId) || null;
}

function currentParticipants() {
  const room = state.route === "guest" ? state.guestRoomId : state.currentRoomId;
  return state.participantsByRoom.get(room) || [];
}

function clearAvatarUrls() {
  for (const avatar of state.avatarUrls.values()) URL.revokeObjectURL(avatar);
  state.avatarUrls.clear();
  state.avatarPending.clear();
}

function storeRoster(roomId, members) {
  state.participantsByRoom.set(roomId, members);
  const live = new Set([...state.participantsByRoom.values()].flatMap((rows) => rows.map((p) => p.avatar_rev)));
  for (const [rev, src] of state.avatarUrls) {
    if (!live.has(rev)) {
      URL.revokeObjectURL(src);
      state.avatarUrls.delete(rev);
    }
  }
}

function profileWithAvatar(p) {
  return p ? { ...p, avatarUrl: state.avatarUrls.get(p.avatar_rev) } : null;
}

function loadRosterAvatars(roomId, members, spaceKey, participantKey = null) {
  const needed = [...new Set(members.map((p) => p.avatar_rev))].filter((rev) => rev && !state.avatarUrls.has(rev));
  const awaiting = needed.map((rev) => state.avatarPending.get(rev)).filter(Boolean);
  const revisions = needed.filter((rev) => !state.avatarPending.has(rev));
  if (!revisions.length) return Promise.all(awaiting);
  const gen = state.sessionGen;
  const view = state.roomGen;
  const request = apiRequest(`/api/rooms/${encodeURIComponent(roomId)}/avatars?versions=${revisions.join(",")}`, { spaceKey, participantKey })
    .then(({ avatars }) => {
      if (gen !== state.sessionGen || (participantKey && view !== state.roomGen)) return;
      const live = new Set([...state.participantsByRoom.values()].flatMap((rows) => rows.map((p) => p.avatar_rev)));
      for (const { revision, webp } of avatars) {
        if (!live.has(revision) || !revisions.includes(revision)) continue;
        const bytes = Uint8Array.from(atob(webp), (c) => c.charCodeAt(0));
        state.avatarUrls.set(revision, URL.createObjectURL(new Blob([bytes], { type: "image/webp" })));
      }
      syncDynamicConversationUI();
    }).catch((err) => {
      if (gen === state.sessionGen && (!participantKey || view === state.roomGen) && isAuthRefusal(err)) {
        handleDefinitiveAuthRefusal(err, Boolean(participantKey));
      }
    }).finally(() => {
      for (const rev of revisions) if (state.avatarPending.get(rev) === request) state.avatarPending.delete(rev);
    });
  revisions.forEach((rev) => state.avatarPending.set(rev, request));
  return Promise.all([...awaiting, request]);
}

async function loadSpaceBootstrap() {
  const spaceKey = getSpaceKey();
  if (!spaceKey) {
    renderApp();
    return;
  }
  const sGen = state.sessionGen;
  const routeGen = state.roomGen;
  const linkedRoom = /^\/app\/([\w-]+)\/?$/.exec(window.location.pathname)?.[1];
  try {
    const [meData, roomsData] = await Promise.all([
      apiRequest("/api/me", { spaceKey }),
      apiRequest("/api/rooms", { spaceKey }),
    ]);
    if (sGen !== state.sessionGen || routeGen !== state.roomGen) return;
    state.meInfo = meData;
    if (Object.hasOwn(meData, "retention_days")) {
      state.retentionDays = meData.retention_days;
      state.retentionRevision = meData.retention_revision;
    }
    state.rooms = Array.isArray(roomsData.rooms) ? roomsData.rooms : [];
    state.statusBanner = null;

    if (linkedRoom) {
      const accessible = state.rooms.some((r) => r.room_id === linkedRoom);
      state.currentRoomId = accessible ? linkedRoom : "";
      state.mobilePane = "chat";
      if (!accessible) state.statusBanner = { kind: "warn", text: "이 방에 접근할 수 없습니다." };
    } else if (!currentRoom() && state.rooms.length > 0) {
      state.currentRoomId = state.rooms[0].room_id;
    }

    for (const r of state.rooms) {
      if (!state.participantsByRoom.has(r.room_id) && Array.isArray(r.participants)) storeRoster(r.room_id, r.participants);
      loadRosterAvatars(r.room_id, (state.participantsByRoom.get(r.room_id) ?? []).slice(0, 5), spaceKey);
    }
    renderApp();
    if (state.currentRoomId) {
      await pollCurrentRoom(true);
    }
  } catch (err) {
    if (sGen !== state.sessionGen || routeGen !== state.roomGen) return;
    if (isAuthRefusal(err)) {
      handleDefinitiveAuthRefusal(err, false);
      return;
    }
    state.statusBanner = { kind: "warn", text: errorMessage(err) };
    renderApp();
  }
}

function resetRoomView(roomId) {
  bumpRoomGen();
  resetImages();
  stopTimers();
  state.currentRoomId = roomId;
  state.messages = [];
  state.questions.clear();
  state.notificationsArmed = false;
  resetHistory();
  state.guestMeta = { roomName: "", meName: "", meId: "" };
  state.memberFilter = "all";
  state.replyTo = null;
  state.bookmarks = new Set();
  state.bookmarkOnly = false;
  state.expandedMessages.clear();
  state.threadView = false;
  state.threadOpen.clear();
  clearSearch();
  state.settingsOpen = false;
}

async function selectRoom(roomId, switchMobileToChat = true) {
  if (!state.rooms.some((r) => r.room_id === roomId)) return;
  state.boardOpen = false;
  if (state.boardTimer !== null) {
    clearTimeout(state.boardTimer);
    state.boardTimer = null;
  }
  resetRoomView(roomId);
  window.history.replaceState(null, "", `/app/${encodeURIComponent(roomId)}/`);
  if (switchMobileToChat) state.mobilePane = "chat";
  state.statusBanner = null;
  renderApp();
  await pollCurrentRoom(true);
}

async function pollCurrentRoom(initial = false, refreshOverview = false) {
  stopTimers();
  const isGuest = state.route === "guest";
  const roomId = isGuest ? state.guestRoomId : state.currentRoomId;
  const spaceKey = isGuest ? null : getSpaceKey();
  const participantKey = isGuest ? getRoomKey(roomId) : null;

  if (!roomId || (!spaceKey && !participantKey)) return;
  if (document.hidden || state.settingsOpen || state.boardOpen) return;

  const sGen = state.sessionGen;
  const rGen = state.roomGen;
  const opening = initial || !state.historyOpened;
  let retryAfter = 0;

  try {
    const query = opening ? "latest=1" : `since=${state.lastMessageId}`;
    const msgPromise = apiRequest(
      `/api/rooms/${encodeURIComponent(roomId)}/messages?${query}`,
      { spaceKey, participantKey },
    );
    const idle = Date.now() - state.lastInputAt >= IDLE_THRESHOLD_MS;
    const overviewInterval = idle ? POLL_OVERVIEW_IDLE_MS : POLL_OVERVIEW_ACTIVE_MS;
    const loadOverview = opening || refreshOverview || Date.now() - state.lastOverviewAt >= overviewInterval;
    const partPromise = loadOverview
      ? apiRequest(`/api/rooms/${encodeURIComponent(roomId)}/participants`, { spaceKey, participantKey })
          .catch((err) => { if (!isGuest) throw err; return null; })
      : Promise.resolve(null);
    const roomsPromise = loadOverview && !isGuest ? apiRequest("/api/rooms", { spaceKey }) : Promise.resolve(null);
    // 방을 열 때 한 번만 북마크 목록을 받아 별 표시에 쓴다(공간 열쇠 전용).
    const bookmarksPromise = opening
      ? apiRequest(`/api/rooms/${encodeURIComponent(roomId)}/bookmarks`, { spaceKey, participantKey }).catch(() => null)
      : Promise.resolve(null);

    const [msgData, partData, roomsData, bookmarksData] = await Promise.all([
      msgPromise, partPromise, roomsPromise, bookmarksPromise,
    ]);
    // 보안 수칙 2: 거절·키 교체·방 변경 전에 시작된 늦은 응답은 즉시 폐기
    if (sGen !== state.sessionGen || rGen !== state.roomGen) return;
    state.imageUploads = msgData.image_uploads === true;
    state.imageMaxBytes = msgData.image_max_bytes;
    state.imageMaxEdge = msgData.image_max_edge;
    if (Number.isSafeInteger(msgData.room?.image_revision)) {
      const changed = state.imageRevision !== null && state.imageRevision !== msgData.room.image_revision;
      state.imageRevision = msgData.room.image_revision;
      if (changed) {
        imageViewer.clear();
        if (!initial) return pollCurrentRoom(true);
      }
    }
    if (Object.hasOwn(msgData, "retention_days") &&
        (msgData.retention_days !== state.retentionDays || msgData.retention_revision !== state.retentionRevision)) {
      state.retentionDays = msgData.retention_days;
      state.retentionRevision = msgData.retention_revision;
      pruneExpiredMessagesNow();
      if (!opening) return pollCurrentRoom(true);
    }

    if (isGuest) {
      state.guestMeta = {
        roomName: msgData?.room?.name || roomId,
        meName: msgData?.me?.name || "",
        meId: msgData?.me?.id || "",
      };
    }
    if (loadOverview) {
      state.lastOverviewAt = Date.now();
      if (Array.isArray(partData?.participants)) {
        storeRoster(roomId, partData.participants);
        loadRosterAvatars(roomId, partData.participants, spaceKey, participantKey);
      }
      if (Array.isArray(roomsData?.rooms)) {
        state.rooms = roomsData.rooms;
      }
    }
    if (Array.isArray(bookmarksData?.bookmarks)) {
      state.bookmarks = new Set(bookmarksData.bookmarks
        .map((b) => Number(b.message_id)).filter((id) => Number.isSafeInteger(id) && id > 0));
      chatToolsSync?.();
    }

    const incoming = Array.isArray(msgData?.messages) ? msgData.messages : [];
    let newMessages = [];
    if (opening) {
      resetHistory();
      state.historyOpened = true;
      state.historyBefore = Number.isSafeInteger(msgData.previous) && msgData.previous > 0 ? msgData.previous : null;
      state.questions.clear();
      state.messages = filterFreshMessages(incoming, nowSeconds(), state.retentionDays);
      state.lastMessageId = state.messages.reduce((mx, m) => Math.max(mx, Number(m.id) || 0), 0);
    } else {
      const existingIds = new Set(state.messages.map((m) => m.id));
      for (const m of incoming) {
        if (Number.isFinite(m.id) && !existingIds.has(m.id)) {
          state.messages.push(m);
          newMessages.push(m);
          existingIds.add(m.id);
          if (m.id > state.lastMessageId) state.lastMessageId = m.id;
        }
      }
      pruneExpiredMessagesNow();
    }
    if (Number.isSafeInteger(msgData.next) && msgData.next > state.lastMessageId) state.lastMessageId = msgData.next;
    mergeQuestionStates(msgData.questions);
    if (state.retentionDays !== null) {
      const cutoff = nowSeconds() - state.retentionDays * 86400;
      for (const [id, rows] of state.questions) {
        if (rows.values().next().value.asked_at <= cutoff) state.questions.delete(id);
      }
    }
    if (!opening && state.notificationsArmed) {
      const tracked = new Set(state.questions.keys());
      for (const rows of state.questions.values()) {
        for (const target of rows.values()) if (target.reply_id !== null) tracked.add(target.reply_id);
      }
      const accepted = new Set((msgData.questions ?? []).map((q) => q.reply_id));
      const replies = newMessages.filter((m) => m.sender_kind === "assistant" && !m.relayed_for && m.reply_to &&
        (!tracked.has(m.reply_to) || accepted.has(m.id)));
      if (replies.length) notifyAssistantReply(roomId, replies.at(-1).id);
    }
    if (newMessages.length) state.lastInputAt = Date.now();
    if (!msgData.more) state.notificationsArmed = true;

    state.offline = false;
    state.statusBanner = null;
    syncDynamicConversationUI(newMessages.length <= 2 ? newMessages : []);
  } catch (err) {
    if (sGen !== state.sessionGen || rGen !== state.roomGen) return;

    // 보안 수칙 1: HTTP 401/403은 본문 형식과 무관하게 즉시 확정 거절·전체 파기
    if (isAuthRefusal(err)) {
      handleDefinitiveAuthRefusal(err, isGuest);
      return;
    }
    if (err?.code === "not_found") {
      wipeCurrentRoomCache(err);
      renderApp();
      return;
    }

    // 보안 수칙 3: 폴링이 실패해도 30일 지난 글은 즉시 비운다
    pruneExpiredMessagesNow();
    state.offline = err?.code === "offline";
    if (["rate_limited", "space_day_quota", "service_day_quota"].includes(err?.code)) retryAfter = err.retryAfter || 0;
    state.statusBanner = {
      kind: err?.code === "offline" ? "warn" : "danger",
      text: errorMessage(err),
    };
    syncDynamicConversationUI();
  }

  if (sGen === state.sessionGen && rGen === state.roomGen && !document.hidden) {
    scheduleNextPoll(retryAfter * 1000);
  }
}

function mergeQuestionStates(questions, keepKnown = false) {
  for (const q of questions ?? []) {
    const participants = state.questions.get(q.question_id) ?? new Map();
    if (!keepKnown || !participants.has(q.participant_id)) participants.set(q.participant_id, q);
    state.questions.set(q.question_id, participants);
  }
}

async function loadOlderMessages() {
  const before = state.historyBefore;
  if (before === null || state.historyRequest || state.settingsOpen || document.hidden) return;
  const isGuest = state.route === "guest";
  const roomId = isGuest ? state.guestRoomId : state.currentRoomId;
  const spaceKey = isGuest ? null : getSpaceKey();
  const participantKey = isGuest ? getRoomKey(roomId) : null;
  if (!roomId || (!spaceKey && !participantKey)) return;
  const request = {};
  state.historyRequest = request;
  state.historyError = "";
  const redraw = (prepend = false) => {
    const box = document.getElementById("messages-scroll-box");
    if (box) renderMessagesTimeline(box, prepend);
  };
  redraw();
  let prepended = false;
  try {
    const data = await apiRequest(`/api/rooms/${encodeURIComponent(roomId)}/messages?before=${before}`, { spaceKey, participantKey });
    if (state.historyRequest !== request) return;
    if (data.retention_revision !== undefined && data.retention_revision !== state.retentionRevision) {
      resetHistory();
      return pollCurrentRoom(true);
    }
    const cursor = data.previous ?? null;
    if (cursor !== null && (!Number.isSafeInteger(cursor) || cursor < 1 || cursor >= before)) throw new Error("invalid history cursor");
    const known = new Set(state.messages.map((m) => m.id));
    const older = (data.messages ?? []).filter((m) => m.id < before && !known.has(m.id));
    state.messages = filterFreshMessages([...older, ...state.messages], nowSeconds(), state.retentionDays);
    state.historyBefore = cursor;
    mergeQuestionStates(data.questions, true);
    prepended = older.length > 0;
  } catch (err) {
    if (state.historyRequest !== request) return;
    if (isAuthRefusal(err)) return handleDefinitiveAuthRefusal(err, isGuest);
    if (err?.code === "not_found") {
      wipeCurrentRoomCache(err);
      return renderApp();
    }
    state.historyError = errorMessage(err);
  } finally {
    if (state.historyRequest === request) {
      state.historyRequest = null;
      redraw(prepended);
    }
  }
}

function observeHistoryScroll(box) {
  let top = box.scrollTop;
  box.addEventListener("scroll", () => {
    const current = box.scrollTop;
    const reachedTop = current <= 48 && current < top;
    top = current;
    if (reachedTop && !state.historyError) void loadOlderMessages();
  }, { passive: true });
}

/* 최신 글로 내려가기 — 위로 올려 지난 글을 보는 동안만 대화 상자 아래 빈 줄에 '↓ 최신 글' 단추가 나타난다.
 * 단추를 대화 글 위에 띄우지 않고 흐름 안에 두어, 어떤 글자도 가리지 않는다(높이만 차지한다).
 * 맨 아래에서 120px 넘게 떨어졌을 때만 보이고, 누르면 부드럽게 내려간 뒤 사라진다. */
const JUMP_LATEST_GAP_PX = 120;
let jumpLatestSync = null;
// 방을 새로 열었을 때는 맨 아래로, 같은 방을 다시 그릴 때(설정 패널을 다녀오는 등)는 직전 위치를 지킨다.
let jumpLatestSettledRoomGen = null;
let jumpLatestMemory = { roomGen: null, top: 0, gap: 0 };

function buildMessagesRegion(scrollBox) {
  const button = el("button", {
    type: "button",
    id: "jump-to-latest",
    className: "jump-latest",
    title: "제일 최신 글로 이동",
    "aria-label": "제일 최신 글로 이동",
    onClick: () => scrollToLatest(scrollBox),
  }, icon("arrowDown"), el("span", { text: "최신 글" }));

  // 단추는 흐름 안의 줄에 있다. 보일 때는 대화 상자가 그만큼 줄어들므로, 줄 높이를 빼고 재야
  // 보임/숨김으로 갭이 흔들리지 않는다(깜박임 없음).
  const row = el("div", { className: "jump-latest-row", hidden: true }, button);

  const sync = () => {
    if (!scrollBox.isConnected) return;
    const reserved = row.hidden ? 0 : row.offsetHeight;
    const gap = scrollBox.scrollHeight - scrollBox.scrollTop - scrollBox.clientHeight - reserved;
    row.hidden = gap <= JUMP_LATEST_GAP_PX;
    jumpLatestMemory = { roomGen: state.roomGen, top: scrollBox.scrollTop, gap };
  };
  scrollBox.addEventListener("scroll", sync, { passive: true });
  if (typeof ResizeObserver === "function") {
    const observer = new ResizeObserver(() => sync());
    observer.observe(scrollBox);
  }
  jumpLatestSync = sync;

  // 첫 레이아웃과 글꼴이 잡힌 뒤에 한 번 더 맞춘다.
  const schedule = (place) => {
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => place(false));
    else window.setTimeout(() => place(false), 0);
    window.setTimeout(() => place(true), 400);
    document.fonts?.ready?.then(() => place(true)).catch(() => {});
  };
  if (jumpLatestSettledRoomGen !== state.roomGen) {
    jumpLatestSettledRoomGen = state.roomGen;
    // 방을 새로 연 첫 화면은 맨 아래(최신 글)에서 시작하고, 늦게 높이가 바뀌면 그때도 맨 아래면 따라간다.
    schedule((late) => {
      if (!scrollBox.isConnected) return;
      const gap = scrollBox.scrollHeight - scrollBox.scrollTop - scrollBox.clientHeight;
      if (!late || gap <= 80) scrollBox.scrollTop = scrollBox.scrollHeight;
      sync();
    });
  } else if (jumpLatestMemory.roomGen === state.roomGen) {
    const { top, gap } = jumpLatestMemory;
    schedule((late) => {
      if (!scrollBox.isConnected) return;
      if (gap <= 64) scrollBox.scrollTop = scrollBox.scrollHeight;
      else if (!late) scrollBox.scrollTop = top;
      sync();
    });
  }
  return el("div", { className: "messages-region" }, scrollBox, row);
}

function scrollToLatest(scrollBox) {
  const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  scrollBox.scrollTo({ top: scrollBox.scrollHeight, behavior: reduceMotion ? "auto" : "smooth" });
  // 부드러운 이동은 도착할 때 scroll 이벤트로 단추를 숨긴다. 이벤트가 끊긴 경우를 위해 한 번 더 맞춘다.
  for (const delay of [80, 240, 480, 800]) {
    window.setTimeout(() => jumpLatestSync?.(), delay);
  }
}

/** 보이는 동안 입력이나 새 글 후 5초, 30초 동안 조용하면 60초, 숨으면 멈춤. */
function scheduleNextPoll(minDelay = 0) {
  stopTimers();
  if (document.hidden || state.settingsOpen || state.boardOpen || state.offline) return;
  const idleMs = Date.now() - state.lastInputAt;
  const delay = idleMs >= IDLE_THRESHOLD_MS ? POLL_IDLE_MS : POLL_ACTIVE_MS;
  state.pollTimer = window.setTimeout(() => {
    state.pollTimer = null;
    pollCurrentRoom(false);
  }, Math.max(delay, minDelay));
}

// 입력 활동·가시성·온오프라인·30일 주기 청소 이벤트
for (const ev of ["keydown", "pointerdown", "input"]) {
  window.addEventListener(
    ev,
    () => {
      const wasIdle = Date.now() - state.lastInputAt >= IDLE_THRESHOLD_MS;
      state.lastInputAt = Date.now();
      if (wasIdle && (state.route === "app" || state.route === "guest") && !document.hidden) {
        scheduleNextPoll();
      }
    },
    { passive: true },
  );
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    stopTimers();
    return;
  }
  // 보안 수칙 3: 화면에 다시 돌아왔을 때 네트워크 응답 전이라도 30일 지난 글을 즉시 지운다
  if (pruneExpiredMessagesNow()) {
    syncDynamicConversationUI();
  }
  refreshLiveCheckNodes(document);
  if (state.boardOpen) {
    loadBoard({ quiet: true });
    scheduleBoardTick();
  } else if (state.route === "app" || state.route === "guest") {
    pollCurrentRoom(false);
  }
});

window.addEventListener("focus", () => {
  if (pruneExpiredMessagesNow()) {
    syncDynamicConversationUI();
  }
  refreshLiveCheckNodes(document);
});

window.addEventListener("online", () => {
  state.offline = false;
  state.statusBanner = null;
  if (state.route === "app" || state.route === "guest") {
    pollCurrentRoom(false);
  }
});

window.addEventListener("offline", () => {
  state.offline = true;
  stopTimers();
  pruneExpiredMessagesNow();
  state.statusBanner = { kind: "warn", text: errorMessage({ code: "offline" }) };
  syncDynamicConversationUI();
});

state.expirySweepTimer = window.setInterval(() => {
  if (!document.hidden && pruneExpiredMessagesNow()) {
    syncDynamicConversationUI();
  }
}, 60000);

// 네트워크 재조회 없이 참가자 최근 확인·다음 예정 경과 분만 클라이언트에서 15초마다 생생히 갱신
window.setInterval(() => {
  if (!document.hidden) {
    refreshLiveCheckNodes(document);
    // 폰에서 연결 상태 띠 대신 쓰는 호명 칩의 상태 점도 같이 맞춘다.
    composerChips?.syncStates?.();
  }
}, 15000);

/* =========================================================================
   대화 목록·방 카드·참가자 패널 부분 갱신 (입력 포커스 보존)
   ========================================================================= */
function syncDynamicConversationUI(newMessages = []) {
  const msgContainer = document.getElementById("messages-scroll-box");
  const statusContainer = document.getElementById("chat-status-slot");
  const stripContainer = document.getElementById("room-status-strip-slot");
  const roomsContainer = document.getElementById("rooms-list-box");
  const membersContainer = document.getElementById("desktop-members-box");
  const guestHeading = document.getElementById("guest-room-heading");
  const guestIdentity = document.getElementById("guest-room-identity");

  if (statusContainer) renderStatusSlot(statusContainer);
  if (stripContainer) renderRoomStatusStrip(stripContainer);
  if (msgContainer) renderMessagesTimeline(msgContainer, false, newMessages);
  chatToolsSync?.();
  if (roomsContainer) renderRoomListItems(roomsContainer);
  if (membersContainer) renderDesktopMembersList(membersContainer);
  const relayButton = document.getElementById("manual-relay-action");
  composerPicker?.refresh();
  composerChips?.refresh();
  if (relayButton) relayButton.hidden = !currentParticipants().some((p) => canRelayFor(p));
  if (guestHeading) guestHeading.textContent = state.guestMeta.roomName || "초대받은 방";
  if (guestIdentity) {
    guestIdentity.hidden = !state.guestMeta.meName;
    guestIdentity.textContent = state.guestMeta.meName ? `참가자: ${state.guestMeta.meName}` : "";
  }
}

/* 연결 상태 띠 — 참여 비서별 최근 확인 시각·확인 주기·다음 확인 상태를 한 줄로 보여 준다.
 * 값은 모두 서버가 돌려준 참가자 필드(interval_minutes · last_read_at/last_seen_at)에서 계산하고,
 * 시간 문구는 15초 타이머(refreshLiveCheckNodes)가 다시 조회 없이 갱신한다. */
function statusPillState(p) {
  const info = describeAssistantSchedule(p);
  if (info.manualRelayOnly) return "relay";
  if (!Number.isFinite(info.lastSec) || info.lastSec <= 0) return "off";
  const remainSec = info.lastSec + info.intervalMin * 60 - nowSeconds();
  return remainSec <= 45 ? "wait" : "on";
}

const STATUS_PILL_TEXT = Object.freeze({
  unknown: "연결 상태 확인 안 됨",
  on: "확인 주기 안",
  wait: "확인 예정 시각 지남",
  off: "아직 확인 전",
  relay: "답 옮기기 전용",
});

/** 이름(비서)을 누르면 입력창에 그 비서만 부르는 `@이름 `을 넣고 포커스를 옮긴다.
 * 주소는 입력창 맨 앞에 하나만 두고, 이미 있던 주소는 새 이름으로 바꿔 덮어쓴다. */
function mentionAssistant(name) {
  if (!name) return;
  if (composerMention) {
    composerMention.set(name);
    return;
  }
  // 입력창이 없는 화면(초대 손님의 지난 화면 등)에서는 조용히 아무 것도 하지 않는다.
  document.getElementById("composer-textarea")?.focus();
}

function buildRoomStatusStrip({ onPick = null } = {}) {
  const assistants = currentParticipants().filter((p) => p.kind === "assistant" && !p.revoked);
  if (!assistants.length) return null;
  const strip = el("div", {
    className: "room-status-strip",
    role: "list",
    "aria-label": "참여 비서 연결 상태",
  });
  strip.append(el("span", { className: "strip-label", text: "연결 상태" }));
  for (const p of assistants) {
    const pillState = statusPillState(p);
    // 이름은 언제나 단독 멘션(초대 손님도 같은 입력창을 쓴다). 참가자 정보는 방 주인 화면에서만 연다.
    const detail = typeof onPick === "function";
    const scheduleNode = pillState === "relay"
      ? el("span", { className: "conn-sub", text: STATUS_PILL_TEXT.relay })
      : buildLiveScheduleNode(p, "pill", "conn-sub", "span");
    const body = [
      el("span", { className: "conn-dot", dataset: { state: pillState }, "aria-hidden": "true" }),
      el("span", { className: "conn-name", text: p.name }),
      scheduleNode,
    ];
    strip.append(
      el(
        "div",
        { className: "conn-pill", dataset: { state: pillState }, role: "listitem" },
        el(
          "button",
          {
            type: "button",
            className: "conn-pill-main",
            title: `${p.name}에게 단독으로 말하기 (입력창에 @${p.name})`,
            "aria-label": `${p.name} · 확인 주기 ${describeAssistantSchedule(p).intervalMin}분 · ${STATUS_PILL_TEXT[pillState]} · 눌러서 @${p.name} 단독 멘션`,
            onClick: () => mentionAssistant(p.name),
          },
          ...body,
        ),
        detail
          ? el(
              "button",
              {
                type: "button",
                className: "conn-pill-more",
                title: `${p.name} 참가자 정보`,
                "aria-label": `${p.name} 참가자 정보 열기`,
                onClick: (e) => onPick(p, e.currentTarget),
              },
              icon("person", "icon-sm"),
            )
          : null,
      ),
    );
  }
  return strip;
}

function renderRoomStatusStrip(slot) {
  if (!slot) return;
  // 띠 안의 단추에 키보드 포커스가 있을 때는 다시 그리지 않는다.
  if (slot.contains(document.activeElement)) return;
  clearNode(slot);
  const strip = buildRoomStatusStrip({
    onPick: state.route === "guest" ? null : (participant, trigger) => triggerParticipantDetail(participant, trigger),
  });
  if (strip) slot.appendChild(strip);
}

function renderStatusSlot(slot) {
  clearNode(slot);
  if (!state.statusBanner) return;
  const cls =
    state.statusBanner.kind === "danger"
      ? "banner banner-danger"
      : state.statusBanner.kind === "accent"
        ? "banner banner-accent"
        : "banner banner-warn";
  slot.appendChild(
    el(
      "div",
      { className: cls, role: "status", "aria-live": "polite" },
      el("span", { text: state.statusBanner.text }),
      el(
        "button",
        {
          type: "button",
          className: "btn",
          onClick: () => pollCurrentRoom(false),
        },
        icon("refresh", "icon-sm"),
        "다시 읽기",
      ),
    ),
  );
}

/* =========================================================================
   v2.8 방 도구 — 검색 · 북마크 · 스레드 보기 · 진행 단계 · 연결 상태 대시보드
   값은 모두 서버 API(공간 열쇠)에서만 받고, 화면은 data-* 와 class 로만 바꾼다(CSP: 인라인 style 금지).
   ========================================================================= */
const MESSAGE_STAGE_OPTIONS = Object.freeze([
  ["draft", "초안"],
  ["review", "검수중"],
  ["approval", "승인대기"],
  ["done", "완료"],
]);
const MESSAGE_STAGE_LABELS = Object.freeze(Object.fromEntries(MESSAGE_STAGE_OPTIONS));
const PRESENCE_STATUS = Object.freeze({
  working: { label: "일하는중", tone: "working" },
  resting: { label: "쉬는중", tone: "resting" },
  meeting: { label: "회의중", tone: "meeting" },
  off: { label: "끝", tone: "off" },
});
const PRESENCE_SUMMARY = Object.freeze([
  ["working", "일하는중"],
  ["resting", "쉬는중"],
  ["meeting", "회의중"],
  ["off", "끝"],
]);

let chatToolsSync = null;
let chatToolsCloseSearch = null;
let searchSignature = "";

function messageStageLabel(stage) {
  return stage && Object.hasOwn(MESSAGE_STAGE_LABELS, stage) ? MESSAGE_STAGE_LABELS[stage] : null;
}

/** 방 도구가 말하는 방과 열쇠 — 방장 앱은 공간 열쇠, 초대 화면은 참가자 열쇠. */
function toolsRoomId() {
  return state.route === "guest" ? state.guestRoomId : state.currentRoomId;
}

function toolsAuth() {
  const roomId = toolsRoomId();
  return state.route === "guest" ? { participantKey: getRoomKey(roomId) } : { spaceKey: getSpaceKey() };
}

function refreshTimeline() {
  const box = document.getElementById("messages-scroll-box");
  if (box) renderMessagesTimeline(box);
  chatToolsSync?.();
}

/** 검색어·결과 상태를 비우고 입력칸까지 되돌린다. 방을 바꿀 때도 부른다. */
function clearSearch() {
  if (state.searchTimer !== null) {
    clearTimeout(state.searchTimer);
    state.searchTimer = null;
  }
  state.searchQuery = "";
  state.searchResults = [];
  state.searchCount = 0;
  state.searchState = "idle";
  state.searchError = "";
  searchSignature = "";
  const input = document.getElementById("chat-search-input");
  if (input && input.value) input.value = "";
  chatToolsSync?.();
}

async function runSearch(query) {
  const roomId = toolsRoomId();
  if (!roomId) return;
  const sGen = state.sessionGen;
  const rGen = state.roomGen;
  const isGuest = state.route === "guest";
  state.searchState = "loading";
  chatToolsSync?.();
  try {
    const data = await apiRequest(
      `/api/rooms/${encodeURIComponent(roomId)}/search?q=${encodeURIComponent(query)}`,
      toolsAuth(),
    );
    if (sGen !== state.sessionGen || rGen !== state.roomGen) return;
    state.searchResults = Array.isArray(data?.messages) ? data.messages : [];
    state.searchCount = Number.isSafeInteger(data?.count) ? data.count : state.searchResults.length;
    state.searchState = "done";
    state.searchError = "";
  } catch (err) {
    if (sGen !== state.sessionGen || rGen !== state.roomGen) return;
    if (isAuthRefusal(err)) {
      handleDefinitiveAuthRefusal(err, isGuest);
      return;
    }
    state.searchState = "error";
    state.searchError = errorMessage(err);
  }
  chatToolsSync?.();
}

/** 지금 불러온 글 안에서 그 자리로 이동한다. 접힌 스레드·북마크 필터 때문에 가려졌으면 먼저 펼친다. */
function jumpToMessage(id, { focus = false } = {}) {
  const mid = Number(id);
  if (!state.messages.some((m) => Number(m.id) === mid)) return false;
  if (state.bookmarkOnly) {
    state.bookmarkOnly = false;
    refreshTimeline();
  }
  if (state.threadView) {
    const byId = new Map(state.messages.map((m) => [Number(m.id), m]));
    const root = threadRootIdOf(byId.get(mid), byId);
    if (root !== null && !state.threadOpen.has(root)) {
      state.threadOpen.add(root);
      refreshTimeline();
    }
  }
  const box = document.getElementById("messages-scroll-box");
  const node = box?.querySelector(`[data-message-id="${mid}"]`);
  if (!node) return false;
  // 검색으로 찾은 글은 접힌 상태로 두지 않는다 — 찾은 본문이 그대로 보이게 펼친다.
  const clamped = node.querySelector(".msg-body.is-clamped");
  if (clamped) {
    const moreBtn = node.querySelector("[data-msg-more]");
    if (moreBtn && !moreBtn.hidden) toggleMessageExpanded(moreBtn);
    else clamped.classList.remove("is-clamped");
  }
  const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  if (focus) node.focus({ preventScroll: true });
  node.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
  box.querySelectorAll(".msg-row.is-flash").forEach((n) => n.classList.remove("is-flash"));
  node.classList.add("is-flash");
  window.setTimeout(() => node.classList.remove("is-flash"), 1800);
  return true;
}

function renderSearchPanel(panel) {
  clearNode(panel);
  if (!state.searchQuery.trim()) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
  const statusText = state.searchState === "loading"
    ? "찾는 중…"
    : state.searchState === "error"
      ? "검색할 수 없어요"
      : `결과 ${state.searchCount}건`;
  panel.appendChild(
    el(
      "div",
      { className: "chat-search-head" },
      el("span", { className: "chat-search-head-text", text: statusText, role: "status" }),
      el("button", {
        type: "button",
        className: "mini-action-btn",
        onClick: () => {
          clearSearch();
          if (typeof chatToolsCloseSearch === "function") chatToolsCloseSearch();
        },
      }, "검색 닫기"),
    ),
  );
  if (state.searchState === "error") {
    panel.appendChild(el("p", { className: "chat-search-note", text: state.searchError }));
    return;
  }
  if (state.searchState !== "done") return;
  if (!state.searchResults.length) {
    panel.appendChild(el("p", { className: "chat-search-note", text: "맞는 글이 없어요. 다른 낱말로 찾아보세요." }));
    return;
  }
  const list = el("div", { className: "chat-search-list" });
  const note = el("p", {
    className: "chat-search-note search-jump-note",
    hidden: true,
    text: "아직 불러오지 않은 글입니다. 대화 위쪽의 '이전 글 더 보기'로 불러오면 그 자리로 이동합니다.",
  });
  for (const row of state.searchResults) {
    const meta = kindMeta({ kind: row.sender_kind, ai_type: row.ai_type });
    const stageLabel = messageStageLabel(row.stage);
    const fileLine = row.filename ? `[파일] ${row.filename} · ` : "";
    list.appendChild(
      el(
        "button",
        {
          type: "button",
          className: "search-result",
          onClick: () => {
            if (!jumpToMessage(row.id)) note.hidden = false;
          },
        },
        el(
          "span",
          { className: "search-result-meta" },
          el("span", { className: "sender-name", dataset: { kind: meta.id }, text: row.sender }),
          el("time", { text: `${formatDateLabel(row.created_at)} ${formatTime(row.created_at)}` }),
          stageLabel ? el("span", { className: "stage-badge", dataset: { stage: row.stage }, text: stageLabel }) : null,
        ),
        el("span", { className: "search-result-text", text: fileLine + (row.text || "(본문 없음)") }),
      ),
    );
  }
  panel.append(list, note);
}

function buildChatTools(header, viewTabs = null, isGuest = false) {
  const searchInput = el("input", {
    type: "search",
    id: "chat-search-input",
    className: "chat-search-input",
    placeholder: "본문·작성자·파일명 검색",
    "aria-label": "방 글 검색",
    autocomplete: "off",
    enterkeyhint: "search",
    maxlength: "60",
  });
  searchInput.value = state.searchQuery;
  const searchClear = el(
    "button",
    {
      type: "button",
      className: "chat-search-clear",
      "aria-label": "검색어 지우기",
      title: "검색어 지우기",
      hidden: true,
      onClick: () => {
        clearSearch();
        document.getElementById("chat-search-input")?.focus();
      },
    },
    icon("close", "icon-sm"),
  );
  const panel = el("div", { className: "chat-search-panel", role: "region", "aria-label": "검색 결과", hidden: true });
  // 폰에서는 검색창을 접어 두고 돋보기 단추로 필요할 때만 연다(대화 영역을 넓게 쓴다).
  const searchToggle = el("button", {
    type: "button",
    className: "tool-chip tool-chip-icon mobile-only",
    title: "글 검색 열기",
    "aria-label": "글 검색 열기",
    "aria-expanded": "false",
  }, icon("search", "icon-sm"));
  const threadBtn = el("button", { type: "button", className: "tool-chip", title: "같은 글에 달린 답글을 묶어서 보기" });
  const bookmarkBtn = el("button", { type: "button", className: "tool-chip", title: "별표한 글만 보기" });
  // v2.8.5 — 카드 보기 ↔ 아이메시지형 말풍선 보기. 누르면 바로 바뀌고 이 기기에 기억된다.
  const viewBtn = el("button", {
    type: "button",
    className: "tool-chip message-view-chip",
    title: "아이메시지형 말풍선으로 보기",
    dataset: { messageViewToggle: "true" },
  });
  const presenceBtn = el("button", {
    type: "button",
    className: "tool-chip presence-chip",
    title: "연결 상태 대시보드 (지금 상태·마지막 활동·오늘 전송량)",
    "aria-label": "연결 상태 대시보드",
    onClick: (e) => void openPresenceSheet(e.currentTarget),
  }, icon("users", "icon-sm"), el("span", { className: "tool-chip-text", text: "상태" }));
  const moreBtn = el("button", {
    type: "button", className: "tool-chip tool-chip-icon mobile-only", "aria-label": "더보기", "aria-haspopup": "dialog",
    onClick: (e) => {
      const trigger = e.currentTarget;
      sheets.openSheet({ title: "방 도구", trigger, buildBody: (body, close) => {
        const action = (label, run, pressed) => el("button", {
          type: "button", className: "btn btn-block", "aria-pressed": pressed === undefined ? null : String(pressed),
          onClick: () => { close(); run(); },
        }, label);
        body.append(el("div", { className: "chat-more-list" },
          action(`북마크 (${state.bookmarks.size})`, () => bookmarkBtn.click(), state.bookmarkOnly),
          action("말풍선 보기", () => viewBtn.click(), state.messageView === MESSAGE_VIEW_BUBBLE),
          action("스레드로 보기", () => threadBtn.click(), state.threadView),
          action("연결 상태", () => void openPresenceSheet(trigger)),
          action("참가자", () => header.querySelector(".room-members-action")?.click()),
          action("채팅 설정", () => openRoomChatSettings(isGuest, trigger)),
          !isGuest ? action("방 설정", () => header.querySelector(".room-manage-action")?.click()) : null,
          isGuest ? el("a", { className: "btn btn-block", href: "/help.html", text: "도움말" }) : null,
        ));
      } });
    },
  }, el("span", { "aria-hidden": "true", text: "⋯" }));
  header.append(el("div", { className: "chat-mobile-actions" }, searchToggle, moreBtn));
  const toolsBox = el("div", {
    className: state.searchQuery ? "chat-tools is-searching" : "chat-tools",
    role: "group",
    "aria-label": "방 도구",
  });
  const searchOpen = () => toolsBox.classList.contains("is-searching");
  const setSearchOpen = (open) => {
    toolsBox.classList.toggle("is-searching", open);
    searchToggle.setAttribute("aria-expanded", String(open));
    const label = open ? "글 검색 닫기" : "글 검색 열기";
    searchToggle.setAttribute("aria-label", label);
    searchToggle.title = label;
    if (open) {
      searchInput.focus();
      return;
    }
    if (state.searchQuery) clearSearch();
    searchInput.blur();
  };
  searchToggle.addEventListener("click", () => setSearchOpen(!searchOpen()));
  const sync = () => {
    searchClear.hidden = !searchInput.value;
    const threaded = Boolean(state.threadView);
    threadBtn.classList.toggle("is-on", threaded);
    threadBtn.setAttribute("aria-pressed", String(threaded));
    threadBtn.setAttribute("aria-label", threaded ? "스레드로 보기 끄기" : "같은 글에 달린 답글을 묶어서 보기");
    clearNode(threadBtn);
    threadBtn.append(
      icon("thread", "icon-sm"),
      el("span", { className: "tool-chip-text tool-chip-text-lg", text: threaded ? "스레드 보는 중" : "스레드로 보기" }),
      el("span", { className: "tool-chip-text tool-chip-text-sm", text: threaded ? "보는 중" : "스레드" }),
    );
    const bookmarked = Boolean(state.bookmarkOnly);
    bookmarkBtn.classList.toggle("is-on", bookmarked);
    bookmarkBtn.setAttribute("aria-pressed", String(bookmarked));
    bookmarkBtn.setAttribute("aria-label", `북마크한 글만 보기 (${state.bookmarks.size}개)`);
    clearNode(bookmarkBtn);
    bookmarkBtn.append(
      icon("star", "icon-sm"),
      el("span", { className: "tool-chip-text", text: "북마크" }),
      el("span", { className: "tool-chip-count", text: String(state.bookmarks.size) }),
    );
    const bubbleView = state.messageView === MESSAGE_VIEW_BUBBLE;
    viewBtn.classList.toggle("is-on", bubbleView);
    viewBtn.setAttribute("aria-pressed", String(bubbleView));
    viewBtn.setAttribute("aria-label", bubbleView ? "말풍선 보기 끄기(카드 보기로)" : "아이메시지형 말풍선으로 보기");
    viewBtn.title = bubbleView ? "카드형 보기로 돌아가기" : "아이메시지형 말풍선으로 보기";
    clearNode(viewBtn);
    viewBtn.append(
      icon("chatBubble", "icon-sm"),
      el("span", { className: "tool-chip-text tool-chip-text-lg", text: bubbleView ? "말풍선 보는 중" : "말풍선 보기" }),
      el("span", { className: "tool-chip-text tool-chip-text-sm", text: "말풍선" }),
    );
    const signature = [state.searchQuery, state.searchState, state.searchCount, state.searchResults[0]?.id ?? 0].join("|");
    if (signature !== searchSignature) {
      searchSignature = signature;
      renderSearchPanel(panel);
    }
  };
  threadBtn.addEventListener("click", () => {
    state.threadView = !state.threadView;
    state.threadOpen.clear();
    refreshTimeline();
  });
  bookmarkBtn.addEventListener("click", () => {
    state.bookmarkOnly = !state.bookmarkOnly;
    refreshTimeline();
  });
  viewBtn.addEventListener("click", () => {
    setMessageView(toggleMessageView(state.messageView));
  });
  searchInput.addEventListener("input", () => {
    state.searchQuery = searchInput.value;
    if (state.searchTimer !== null) {
      clearTimeout(state.searchTimer);
      state.searchTimer = null;
    }
    const query = state.searchQuery.trim();
    if (!query) {
      state.searchResults = [];
      state.searchCount = 0;
      state.searchState = "idle";
      chatToolsSync?.();
      return;
    }
    state.searchState = "loading";
    chatToolsSync?.();
    state.searchTimer = window.setTimeout(() => {
      state.searchTimer = null;
      void runSearch(query);
    }, 280);
  });
  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      clearSearch();
      setSearchOpen(false);
    }
  });
  chatToolsSync = sync;
  chatToolsCloseSearch = () => setSearchOpen(false);
  sync();
  toolsBox.append(
    el("div", { className: "chat-search" }, icon("search", "icon-sm"), searchInput, searchClear),
    el("div", { className: "chat-tools-row" }, viewTabs,
      el("div", { className: "chat-tools-actions" }, threadBtn, bookmarkBtn, viewBtn, presenceBtn)),
    panel,
  );
  return el("div", { className: "room-chat-controls" }, header, toolsBox);
}

/** 북마크 토글 — 별표를 먼저 바꾸고 서버에 저장한다. */
async function toggleBookmark(message) {
  const roomId = toolsRoomId();
  const id = Number(message.id);
  if (!roomId || !Number.isSafeInteger(id)) return;
  const roomGen = state.roomGen;
  const isGuest = state.route === "guest";
  const had = state.bookmarks.has(id);
  const auth = toolsAuth();
  try {
    if (had) {
      await apiRequest(`/api/rooms/${encodeURIComponent(roomId)}/bookmarks/${id}`, { method: "DELETE", ...auth });
    } else {
      await apiRequest(`/api/rooms/${encodeURIComponent(roomId)}/bookmarks`, {
        method: "POST",
        ...auth,
        body: { message_id: id },
      });
    }
    if (roomGen !== state.roomGen) return;
    if (had) state.bookmarks.delete(id);
    else state.bookmarks.add(id);
    refreshTimeline();
  } catch (err) {
    if (roomGen !== state.roomGen) return;
    if (isAuthRefusal(err)) {
      handleDefinitiveAuthRefusal(err, isGuest);
      return;
    }
    if (had && err?.code === "not_found") {
      state.bookmarks.delete(id);
      refreshTimeline();
      return;
    }
    state.statusBanner = { kind: "warn", text: errorMessage(err) };
    syncDynamicConversationUI();
  }
}

/** 진행 단계 저장 — 배지가 바로 바뀌도록 state.messages 안의 글도 함께 고친다. */
async function saveMessageStage(message, stage) {
  const roomId = toolsRoomId();
  const id = Number(message.id);
  if (!roomId || !Number.isSafeInteger(id)) return false;
  const roomGen = state.roomGen;
  const isGuest = state.route === "guest";
  try {
    const result = await apiRequest(`/api/rooms/${encodeURIComponent(roomId)}/messages/${id}/stage`, {
      method: "PATCH",
      ...toolsAuth(),
      body: { stage: stage ?? null },
    });
    if (roomGen !== state.roomGen) return false;
    const next = result?.stage ?? null;
    const target = state.messages.find((m) => Number(m.id) === id);
    if (target) {
      if (next) target.stage = next;
      else delete target.stage;
    }
    refreshTimeline();
    return true;
  } catch (err) {
    if (roomGen !== state.roomGen) return false;
    if (isAuthRefusal(err)) {
      handleDefinitiveAuthRefusal(err, isGuest);
      return false;
    }
    state.statusBanner = { kind: "warn", text: errorMessage(err) };
    syncDynamicConversationUI();
    return false;
  }
}

function openStageSheet(message, trigger) {
  const current = message.stage ?? null;
  sheets.openSheet({
    title: "진행 단계",
    trigger,
    buildBody: (body, close) => {
      body.appendChild(
        el("p", { className: "field-hint", text: "이 글의 진행 단계를 골라 주세요. 방 사람 모두에게 배지로 보입니다." }),
      );
      const list = el("div", { className: "stage-options", role: "group", "aria-label": "진행 단계 선택" });
      for (const [value, label] of MESSAGE_STAGE_OPTIONS) {
        const selected = current === value;
        list.appendChild(
          el(
            "button",
            {
              type: "button",
              className: `stage-option${selected ? " is-selected" : ""}`,
              "aria-pressed": String(selected),
              onClick: async (e) => {
                e.currentTarget.disabled = true;
                if (await saveMessageStage(message, value)) close();
                else e.currentTarget.disabled = false;
              },
            },
            el("span", { className: "stage-badge", dataset: { stage: value }, text: label }),
            selected ? icon("check", "icon-sm") : null,
          ),
        );
      }
      if (current) {
        list.appendChild(
          el(
            "button",
            {
              type: "button",
              className: "stage-option stage-option-clear",
              onClick: async (e) => {
                e.currentTarget.disabled = true;
                if (await saveMessageStage(message, null)) close();
                else e.currentTarget.disabled = false;
              },
            },
            "배지 없애기",
          ),
        );
      }
      body.appendChild(list);
    },
  });
}

/** 연결 상태 대시보드 — 참가자별 지금 상태·마지막 활동·오늘 전송량과 설정된 한도. */
async function openPresenceSheet(trigger) {
  const roomId = toolsRoomId();
  if (!roomId) return;
  const isGuest = state.route === "guest";
  const sGen = state.sessionGen;
  const rGen = state.roomGen;
  sheets.openSheet({
    title: "연결 상태",
    trigger,
    panelClass: "presence-sheet",
    buildBody: (body) => {
      const summary = el("div", { className: "presence-summary", role: "status", "aria-live": "polite" });
      const list = el("div", { className: "presence-list" });
      const note = el("p", { className: "field-hint", text: "불러오는 중…" });
      const refreshBtn = el(
        "button",
        { type: "button", className: "btn btn-sm" },
        icon("refresh", "icon-sm"),
        "새로고침",
      );
      body.append(
        el("div", { className: "presence-head" },
          el("p", { className: "presence-lead", text: "지금 상태 · 마지막 활동 · 오늘 전송량" }),
          refreshBtn),
        summary,
        note,
        list,
      );
      const load = async () => {
        note.hidden = false;
        note.textContent = "불러오는 중…";
        try {
          const data = await apiRequest(`/api/rooms/${encodeURIComponent(roomId)}/presence`, toolsAuth());
          if (sGen !== state.sessionGen || rGen !== state.roomGen) return;
          note.hidden = true;
          renderPresence(summary, list, data);
        } catch (err) {
          if (sGen !== state.sessionGen || rGen !== state.roomGen) return;
          if (isAuthRefusal(err)) {
            sheets.closeSheet();
            handleDefinitiveAuthRefusal(err, isGuest);
            return;
          }
          note.textContent = errorMessage(err);
        }
      };
      refreshBtn.addEventListener("click", () => void load());
      void load();
    },
  });
}

function renderPresence(summary, list, data) {
  clearNode(summary);
  clearNode(list);
  const counts = data?.summary ?? {};
  const dayLimit = data?.limits?.send_day === null ? null : Number(data?.limits?.send_day) || 200;
  const nowSec = Number(data?.now) || nowSeconds();
  for (const [key, label] of PRESENCE_SUMMARY) {
    summary.appendChild(
      el("span", { className: "presence-count", dataset: { tone: key } },
        el("b", { text: String(counts[key] ?? 0) }),
        el("span", { text: label })),
    );
  }
  const rows = Array.isArray(data?.participants) ? data.participants : [];
  if (!rows.length) {
    list.appendChild(el("p", { className: "field-hint", text: "이 방에는 아직 참가자가 없습니다." }));
    return;
  }
  for (const p of rows) {
    const meta = kindMeta({ kind: p.kind, ai_type: p.ai_type });
    const presence = p.status && Object.hasOwn(PRESENCE_STATUS, p.status) ? PRESENCE_STATUS[p.status] : null;
    const lastSec = Number(p.last_post_at || p.last_read_at || 0);
    const sent = Number(p.sent_today || 0);
    const sentLabel = dayLimit === null ? `${sent}건` : `${sent}/${dayLimit}건`;
    list.appendChild(
      el(
        "div",
        { className: `presence-row${p.revoked ? " is-revoked" : ""}` },
        buildAvatar(p.name, meta.id, "presence-avatar", profileWithAvatar(p)),
        el(
          "div",
          { className: "presence-body" },
          el(
            "div",
            { className: "presence-name" },
            el("span", { className: "sender-name", dataset: { kind: meta.id }, text: p.name }),
            el("span", { className: "chip", text: p.revoked ? "폐기됨" : meta.label }),
            el("span", {
              className: "presence-status",
              dataset: { tone: presence ? presence.tone : "none" },
              text: presence ? presence.label : "상태 없음",
            }),
          ),
          p.status_task ? el("p", { className: "presence-task", text: p.status_task }) : null,
          el("p", {
            className: "presence-meta",
            text: `마지막 활동 ${lastSec ? formatAgo(lastSec, nowSec) : "기록 없음"} · 오늘 ${sentLabel}`,
          }),
          dayLimit === null ? null : el("progress", {
            className: "presence-bar",
            max: String(dayLimit),
            value: String(Math.min(sent, dayLimit)),
            "aria-label": `${p.name} 오늘 전송 ${sentLabel}`,
          }),
        ),
      ),
    );
  }
}

function renderRoomListItems(listBox) {
  clearNode(listBox);
  if (!state.rooms.length) {
    listBox.appendChild(
      el(
        "div",
        { className: "empty-state" },
        el("p", { text: "아직 만든 방이 없어요. 첫 방(예: 내 비서들)을 만들어 보세요." }),
        el(
          "button",
          {
            type: "button",
            className: "btn btn-primary",
            onClick: (e) => triggerRoomCreate(e.currentTarget),
          },
          icon("plus", "icon-sm"),
          "첫 방 만들기",
        ),
      ),
    );
    return;
  }

  for (const r of state.rooms) {
    const isCurrent = r.room_id === state.currentRoomId && !state.settingsOpen;
    const activeMembers = (state.participantsByRoom.get(r.room_id) || []).filter((p) => !p.revoked);
    const assistants = activeMembers.filter((p) => p.kind === "assistant");
    const invitedHumans = activeMembers.filter((p) => p.kind !== "assistant" && !p.is_owner);
    const nonOwners = [...assistants, ...invitedHumans];
    const avatarPool = nonOwners.length > 0 ? nonOwners : activeMembers;
    const shownAvatars = avatarPool.slice(0, 5);
    const extraCount = Math.max(0, avatarPool.length - 5);

    const avatarRow = el(
      "div",
      { className: "avatar-stack" },
      ...shownAvatars.map((p) => buildAvatar(p.name, kindMeta(p).id, "avatar-sm", profileWithAvatar(p))),
      extraCount > 0 ? el("span", { className: "avatar-more", text: `+${extraCount}` }) : null,
    );

    const unread = Number(r.unread_count) || 0;
    const card = el(
      "button",
      {
        type: "button",
        className: "room-card",
        "aria-current": isCurrent ? "true" : "false",
        onClick: () => selectRoom(r.room_id, true),
      },
      el(
        "div",
        { className: "room-card-top" },
        el("span", { className: "room-card-name", text: r.name }),
        el(
          "span",
          { className: "room-card-meta" },
          r.last_message_at
            ? el("span", { className: "room-card-time", text: formatTime(r.last_message_at) })
            : null,
          unread > 0 || r.unread_partial ? el("span", {
            className: "unread-badge",
            text: unread >= 100 ? "99+" : r.unread_partial ? "…" : String(unread),
            "aria-label": unread >= 100 ? "읽지 않은 글 100개 이상" : r.unread_partial
              ? (unread ? `읽지 않은 글 최소 ${unread}개` : "읽지 않은 글 확인이 필요합니다")
              : `읽지 않은 글 ${unread}개`,
          }) : null,
        ),
      ),
      el("span", {
        className: "room-card-preview",
        text: r.last_message_image
          ? ("(이미지) " + (r.last_message ?? "")).trimEnd().replace(/\s+/g, " ")
          : r.last_message ? String(r.last_message).replace(/\s+/g, " ") : r.preview_partial ? "방에서 대화를 확인하세요" : "아직 대화가 없어요",
      }),
      avatarRow,
    );
    listBox.appendChild(card);
  }
}

// 선택 버튼 카드: 방장만 누를 수 있고(손님·비서는 눌러도 서버가 거절하므로 비활성), 한 번 고르면 끝난다.
// 글자는 textContent로만 넣는다(el의 text).
function buildChoiceButtons(m, { room, isGuest, auth, isCurrent, scrollBox }) {
  const chosen = Number.isInteger(m.choices.chosen_index) ? m.choices.chosen_index : null;
  const wrap = el("div", { className: "msg-choices", role: "group", "aria-label": "선택지" });
  const note = el("div", { className: "msg-choices-note", role: "status" });
  const buttons = m.choices.options.map((label, index) => {
    const btn = el("button", {
      type: "button",
      className: "msg-choice-btn" + (chosen === index ? " is-chosen" : ""),
      "aria-pressed": chosen === index ? "true" : "false",
      disabled: chosen !== null || isGuest,
      text: (chosen === index ? "✓ " : "") + label,
      onClick: async () => {
        if (chosen !== null || isGuest || !isCurrent()) return;
        buttons.forEach((b) => { b.disabled = true; });
        note.textContent = "";
        try {
          await apiRequest(
            `/api/rooms/${encodeURIComponent(room.room_id)}/messages/${m.id}/choose`,
            { ...auth, method: "POST", body: { index } },
          );
        } catch (err) {
          if (!isCurrent()) return;
          if (isAuthRefusal(err)) { handleDefinitiveAuthRefusal(err, false); return; }
          if (err?.code === "already_chosen") {
            note.textContent = errorMessage(err);
            await pollCurrentRoom(true, false);
            return;
          }
          buttons.forEach((b) => { b.disabled = false; });
          note.textContent = errorMessage(err);
          return;
        }
        if (!isCurrent()) return;
        m.choices = { ...m.choices, chosen_index: index };
        renderMessagesTimeline(scrollBox);
        await pollCurrentRoom(false);
      },
    });
    return btn;
  });
  wrap.append(...buttons, note);
  return wrap;
}

/** 답장 체인의 최상위 글 id. 부모가 지금 불러온 글 안에 없으면 null(스레드 없음). */
function threadRootIdOf(message, byId) {
  let id = message?.reply_to ?? null;
  let guard = 0;
  while (id !== null && byId.has(Number(id)) && guard++ < 64) {
    const parent = byId.get(Number(id));
    if (!parent.reply_to || !byId.has(Number(parent.reply_to))) return Number(id);
    id = Number(parent.reply_to);
  }
  return null;
}

function renderMessagesTimeline(scrollBox, prepended = false, newMessages = []) {
  imageViewer.resetViewport();
  const oldTop = scrollBox.scrollTop;
  const oldHeight = scrollBox.scrollHeight;
  const wasNearBottom = oldHeight - oldTop - scrollBox.clientHeight < 64;
  const restoreHistoryFocus = scrollBox.contains(document.activeElement) && document.activeElement?.dataset.historyMore === "true";
  clearNode(scrollBox);

  const isGuest = state.route === "guest";
  const room = isGuest ? { room_id: state.guestRoomId, name: state.guestMeta.roomName } : currentRoom();

  if (!room) {
    scrollBox.appendChild(
      el(
        "div",
        { className: "empty-state" },
        el("p", { text: "왼쪽에서 방을 고르거나 새 방을 만들어 대화를 시작하세요." }),
      ),
    );
    jumpLatestSync?.();
    return;
  }

  let historyButton;
  if (state.historyBefore !== null) {
    historyButton = el("button", {
      type: "button",
      className: "btn btn-sm",
      "data-history-more": "true",
      "aria-disabled": String(Boolean(state.historyRequest)),
      text: state.historyRequest ? "이전 글 불러오는 중…" : "이전 글 더 보기",
      onClick: () => void loadOlderMessages(),
    });
    if (state.historyRequest && window.EunhoFX) {
      const orb = window.EunhoFX.orbEl("searching", 20, { label: "이전 글 불러오는 중" });
      orb.classList.add("fx-inline-orb");
      historyButton.prepend(orb);
    }
    scrollBox.appendChild(el("div", { className: "action-row" }, historyButton,
      state.historyError ? el("p", { className: "field-hint", role: "status", text: state.historyError }) : null));
  }
  if (restoreHistoryFocus) (historyButton ?? scrollBox).focus({ preventScroll: true });

  // 렌더링 직전에도 항상 30일 만료 필터 강제 적용
  const freshAll = filterFreshMessages(state.messages, nowSeconds(), state.retentionDays);
  // 북마크만 보기 — 별표한 글만 남긴다.
  const fresh = state.bookmarkOnly ? freshAll.filter((m) => state.bookmarks.has(Number(m.id))) : freshAll;
  // 펼쳐 둔 글 기억은 지금 불러온 글 안에서만 유지한다.
  if (state.expandedMessages.size) {
    const alive = new Set(freshAll.map((m) => Number(m.id)));
    for (const id of state.expandedMessages) if (!alive.has(id)) state.expandedMessages.delete(id);
  }
  if (!fresh.length) {
    const bookmarkEmpty = state.bookmarkOnly;
    scrollBox.appendChild(
      el(
        "div",
        { className: "empty-state" },
        el("p", { text: bookmarkEmpty ? "북마크한 글이 없어요. 글 옆 별표를 누르면 여기에 모입니다." : "아직 글이 없어요. 참가자를 넣고 첫 글을 써 보세요" }),
        !isGuest && !bookmarkEmpty
          ? el(
              "button",
              {
                type: "button",
                className: "btn btn-primary",
                onClick: (e) => triggerAddParticipant(e.currentTarget),
              },
              icon("plus", "icon-sm"),
              "참가자 넣기",
            )
          : null,
        bookmarkEmpty
          ? el(
              "button",
              {
                type: "button",
                className: "btn",
                onClick: () => {
                  state.bookmarkOnly = false;
                  refreshTimeline();
                },
              },
              "전체 글 보기",
            )
          : null,
      ),
    );
    jumpLatestSync?.();
    return;
  }

  const generation = state.sessionGen;
  const view = state.roomGen;
  const isCurrent = () => generation === state.sessionGen && view === state.roomGen;
  const auth = isGuest ? { participantKey: getRoomKey(room.room_id) } : { spaceKey: getSpaceKey() };
  const members = currentParticipants();
  const ownerSeat = members.find((p) => p.is_owner);
  let prevDateKey = "";

  // ⚖️ 답변 비교 개수 — 지금 불러온 글의 답장과 서버가 준 질문 상태를 함께 센다.
  // 질문 글에 버튼을 달고, 같은 질문의 마지막 답에도 달아 대화 아래쪽에서 바로 열 수 있게 한다.
  const replyCounts = new Map();
  const lastAnswerFor = new Map();
  for (const m of freshAll) {
    if (!m.reply_to || (m.sender_kind !== "assistant" && !m.relayed_for)) continue;
    replyCounts.set(m.reply_to, (replyCounts.get(m.reply_to) ?? 0) + 1);
    lastAnswerFor.set(m.reply_to, m.id);
  }
  const allById = new Map(freshAll.map((m) => [Number(m.id), m]));

  let prevSender = null;
  let prevAt = 0;
  // 스레드 보기: 답글이 달린 글은 부모(root) 아래에 묶고, 펼친 스레드만 자식을 이어서 보여 준다.
  const byId = new Map(fresh.map((m) => [Number(m.id), m]));
  const childrenByRoot = new Map();
  const roots = [];
  for (const m of fresh) {
    const root = threadRootIdOf(m, byId);
    if (root === null) {
      roots.push(m);
      continue;
    }
    const kids = childrenByRoot.get(Number(root)) ?? [];
    kids.push(m);
    childrenByRoot.set(Number(root), kids);
  }
  const sequence = [];
  if (!state.threadView) {
    for (const m of fresh) sequence.push({ m, depth: 0, replies: [] });
  } else {
    for (const root of roots) {
      const replies = childrenByRoot.get(Number(root.id)) ?? [];
      sequence.push({ m: root, depth: 0, replies });
      if (state.threadOpen.has(Number(root.id))) {
        for (const child of replies) {
          sequence.push({ m: child, depth: child.reply_to === root.id ? 1 : 2, replies: [] });
        }
      }
    }
  }
  for (const item of sequence) {
    const m = item.m;
    const dk = dateKeyOf(m.created_at);
    const newDay = Boolean(dk && dk !== prevDateKey);
    if (newDay) {
      prevDateKey = dk;
      prevSender = null;
      scrollBox.appendChild(
        el("div", { className: "date-divider", text: formatDateLabel(m.created_at) }),
      );
    }

    // 서버가 붙인 대신 올림 표시만 신뢰 (본문 텍스트 접두사로 위조 불가)
    const serverRelayed = Boolean(m.relay_label);

    const isMine = !serverRelayed && (
      isGuest
        ? (state.guestMeta.meId && m.participant_id === state.guestMeta.meId) ||
          (!m.participant_id && state.guestMeta.meName && m.sender === state.guestMeta.meName)
        : ownerSeat && m.participant_id === ownerSeat.participant_id
    );

    const matchedMember = members.find((p) => p.participant_id === (m.relayed_for || m.participant_id));
    const displaySender = matchedMember?.name ?? m.sender;
    const kMeta = kindMeta(
      matchedMember || {
        kind: m.sender_kind || "other",
        ai_type: m.ai_type || (m.sender_kind === "human" ? "human" : "other"),
      },
    );

    const bodyNode = buildSafeMessageNodes(m.text);
    const hasBody = Boolean(m.text);
    // 글자 수로 추측하지 않고 실제 렌더링 높이를 잰다(좁은 말풍선·큰 글꼴도 포함).
    const expandedBefore = state.expandedMessages.has(Number(m.id));
    if (hasBody && !expandedBefore) bodyNode.classList.add("is-clamped");
    const bodyId = `msg-body-${m.id}`;
    bodyNode.id = bodyId;

    const moreBtn = hasBody
      ? el("button", {
          type: "button",
          className: "mini-action-btn msg-more-btn",
          dataset: { msgMore: String(m.id) },
          "aria-controls": bodyId,
          "aria-expanded": String(expandedBefore),
          hidden: !expandedBefore,
          onClick: (e) => toggleMessageExpanded(e.currentTarget),
        }, expandedBefore ? "접기" : "펼치기")
      : null;

    const compareQuestionId = m.reply_to && lastAnswerFor.get(m.reply_to) === m.id ? m.reply_to : m.id;
    const answeredCount = [...(state.questions.get(compareQuestionId)?.values() ?? [])]
      .filter((target) => target.reply_id !== null).length;
    const compareCount = Math.max(replyCounts.get(compareQuestionId) ?? 0, answeredCount);
    const compareBtn = compareCount > 0
      ? el("button", {
          type: "button",
          className: "mini-action-btn msg-answer-btn",
          dataset: { answerCount: compareCount === 1 ? "single" : "multiple" },
          "aria-haspopup": "dialog",
          onClick: (e) => openCompareFor({ id: compareQuestionId }, e.currentTarget, { single: compareCount === 1 }),
        }, compareCount === 1 ? "답변 1개" : `답변 비교 (${compareCount})`)
      : null;
    const messageMenuBtn = !isGuest && m.text
      ? el("button", {
          type: "button", className: "msg-icon-btn msg-menu-btn",
          "aria-label": `${displaySender}의 글 더보기`, "aria-haspopup": "dialog",
          onClick: (e) => {
            const trigger = e.currentTarget;
            sheets.openSheet({ title: "메시지 도구", trigger, buildBody: (body, close) => {
              body.append(el("button", { type: "button", className: "btn btn-block", onClick: () => {
                close();
                openBoardItem({
                  fromMessage: {
                    id: m.id, text: m.text, room_id: room.room_id,
                    participant_id: matchedMember?.kind === "assistant" ? matchedMember.participant_id : null,
                  },
                  trigger,
                });
              } }, "현황판 등록"));
            } });
          },
        }, el("span", { "aria-hidden": "true", text: "⋯" }))
      : null;
    const footer = compareBtn ? el("div", { className: "msg-footer-actions" }, compareBtn) : null;

    // 같은 사람이 5분 안에 이어 쓴 글은 한 묶음으로 보여 아바타·이름 반복을 없앤다.
    const senderKey = String(m.relayed_for || m.participant_id || m.sender);
    const grouped = !serverRelayed && item.depth === 0 && prevSender === senderKey && m.created_at - prevAt < 300;
    // Relay attribution belongs on each message, even next to a reply from the same assistant.
    prevSender = serverRelayed ? null : senderKey;
    prevAt = m.created_at;

    const replyBtn = el(
      "button",
      {
        type: "button",
        className: "msg-reply-btn",
        "aria-label": `${displaySender}의 글에 답장`,
        title: "답장",
        onClick: () => {
          state.replyTo = { id: m.id, sender: m.sender };
          syncReplyBar();
          document.getElementById("composer-textarea")?.focus();
        },
      },
      icon("reply", "icon-sm"),
    );
    // 북마크(별표)와 진행 단계 — 주인 화면에서만. 터치에서는 말풍선을 누르면 함께 펼쳐진다.
    const starred = state.bookmarks.has(Number(m.id));
    const starBtn = el(
          "button",
          {
            type: "button",
            className: `msg-icon-btn msg-star${starred ? " is-on" : ""}`,
            "aria-pressed": String(starred),
            "aria-label": starred ? "북마크 해제" : "이 글 북마크",
            title: starred ? "북마크 해제" : "별표로 북마크",
            onClick: () => void toggleBookmark(m),
          },
          icon("star", "icon-sm"),
        );
    // 초대받은 사람(사람 참가자)도 자기 방에서 같은 도구를 쓴다.
    const stageNow = messageStageLabel(m.stage);
    const stageBtn = el(
          "button",
          {
            type: "button",
            className: "msg-icon-btn msg-stage-btn",
            "aria-label": `${displaySender}의 글 진행 단계 바꾸기`,
            title: stageNow ? `진행 단계: ${stageNow}` : "진행 단계 정하기",
            onClick: (e) => openStageSheet(m, e.currentTarget),
          },
          icon("flag", "icon-sm"),
        );
    const stageBadge = stageNow
      ? el(
          "button",
          {
            type: "button",
            className: "stage-badge",
            dataset: { stage: m.stage },
            title: "진행 단계 바꾸기",
            "aria-label": `진행 단계 ${stageNow} · 바꾸기`,
            onClick: (e) => openStageSheet(m, e.currentTarget),
          },
          stageNow,
        )
      : null;
    // 이름과 같은 종류 칩("부이 [부이]")은 중복이라 생략한다.
    const sameLabel = kMeta.label.replace(/\s+/g, "").toLowerCase() === String(displaySender).replace(/\s+/g, "").toLowerCase();
    // 비서 이름을 누르면 그 비서에게만 말하는 @이름을 입력창에 넣는다.
    const mentionable = Boolean(matchedMember && matchedMember.kind === "assistant" && !matchedMember.revoked);

    const parent = m.reply_to ? allById.get(Number(m.reply_to)) : null;
    const reference = !m.reply_to ? null : parent
      ? el("a", {
          className: "msg-reply-ref",
          href: `#message-${parent.id}`,
          onClick: (e) => {
            e.preventDefault();
            jumpToMessage(parent.id, { focus: true });
          },
        }, el("span", { className: "msg-reply-preview", text: replyPreview(parent) }),
        el("span", { className: "msg-reply-jump", text: "원글로 이동" }))
      : el("div", { className: "msg-reply-ref", text: state.historyBefore !== null
          ? "원글 · 이전 글을 더 불러와 주세요"
          : "원글을 볼 수 없어요" });
    const bubble = el(
      "div",
      { className: "msg-bubble" },
      reference,
      stageBadge,
      m.image ? imageViewer.render(m, {
        path: `/api/rooms/${encodeURIComponent(room.room_id)}/image/${m.id}`,
        auth,
        isCurrent,
        onError: (err) => { if (isCurrent() && isAuthRefusal(err)) handleDefinitiveAuthRefusal(err, isGuest); },
        onDelete: isGuest ? null : async () => {
          if (!isCurrent()) return;
          try {
            await apiRequest(`/api/rooms/${encodeURIComponent(room.room_id)}/image/${m.id}`, { ...auth, method: "DELETE" });
          } catch (err) {
            if (isCurrent() && isAuthRefusal(err)) handleDefinitiveAuthRefusal(err, false);
            throw err;
          }
          if (!isCurrent()) return;
          imageViewer.forget(m.id);
          delete m.image;
          renderMessagesTimeline(scrollBox);
          await pollCurrentRoom(true, true);
        },
      }) : null,
      m.text ? bodyNode : null,
      moreBtn,
      m.choices ? buildChoiceButtons(m, { room, isGuest, auth, isCurrent, scrollBox }) : null,
      buildQuestionStatus(m, isGuest),
    );

    const metaRow = grouped
      ? el("span", { className: "sr-only", text: `${displaySender} · ${formatTime(m.created_at)}` })
      : isMine
      ? el(
          "div",
          { className: "msg-meta" },
          el("span", { className: "workspace-author", text: displaySender }),
          el("time", { text: formatTime(m.created_at) }),
          participantNotes(matchedMember),
        )
      : el(
          "div",
          { className: "msg-meta" },
          mentionable
            ? el(
                "button",
                {
                  type: "button",
                  className: "sender-name sender-name-action",
                  dataset: { kind: kMeta.id },
                  title: `${displaySender}에게 단독으로 말하기 (입력창에 @${displaySender})`,
                  "aria-label": `${displaySender}에게 @${displaySender} 단독 멘션 넣기`,
                  onClick: () => mentionAssistant(displaySender),
                },
                displaySender,
              )
            : el("span", {
                className: "sender-name",
                dataset: { kind: kMeta.id },
                text: displaySender,
              }),
          sameLabel ? null : el("span", { className: "chip", text: kMeta.label }),
          serverRelayed
            ? el("span", { className: "chip chip-relay", text: "사용자가 대신 올림" })
            : null,
          el("time", { text: formatTime(m.created_at) }),
          participantNotes(matchedMember),
        );

    // 터치에서는 말풍선을 눌러 답장 버튼을 연다(링크·버튼을 누른 경우는 제외).
    bubble.addEventListener("click", (e) => {
      if (!window.matchMedia("(pointer: coarse)").matches || e.target.closest("a,button")) return;
      const showActions = state.actionMsgId !== m.id;
      scrollBox.querySelector(".msg-row.show-actions")?.classList.remove("show-actions");
      state.actionMsgId = showActions ? m.id : null;
      row.classList.toggle("show-actions", showActions);
    });

    const row = el(
      "article",
      { id: `message-${m.id}`, tabindex: "-1", className: `msg-row${isMine ? " is-mine" : ""}${grouped ? " is-grouped" : ""}${item.depth ? ` is-thread-child is-thread-depth-${item.depth}` : ""}${state.actionMsgId === m.id ? " show-actions" : ""}`, dataset: { messageId: String(m.id), kind: kMeta.id } },
      grouped
        ? el("span", { className: "avatar-spacer", "aria-hidden": "true" })
        : buildAvatar(displaySender, kMeta.id, isMine ? "workspace-own-avatar" : "", profileWithAvatar(matchedMember)),
      el(
        "div",
        { className: "msg-col" },
        metaRow,
        el("div", { className: "msg-bubble-row" }, bubble, replyBtn, starBtn, stageBtn, messageMenuBtn),
        footer,
      ),
    );

    scrollBox.appendChild(row);
    if (item.replies.length) {
      const expanded = state.threadOpen.has(Number(m.id));
      const names = [...new Set(item.replies.map((r) => r.sender))].join(", ");
      const toggle = el(
        "button",
        {
          type: "button",
          className: "thread-toggle",
          "aria-expanded": String(expanded),
          onClick: () => {
            const key = Number(m.id);
            if (state.threadOpen.has(key)) state.threadOpen.delete(key);
            else state.threadOpen.add(key);
            refreshTimeline();
          },
        },
        icon("thread", "icon-sm"),
        el("span", { text: `답글 ${item.replies.length}개 ${expanded ? "접기" : "보기"}` }),
        el("span", { className: "thread-names", text: names }),
      );
      scrollBox.appendChild(el("div", { className: "thread-summary" }, toggle));
    }
    if (newMessages.includes(m)) window.EunhoFX?.develop(bubble, 700);
  }

  if (prepended) scrollBox.scrollTop = oldTop + scrollBox.scrollHeight - oldHeight;
  else scrollBox.scrollTop = wasNearBottom ? scrollBox.scrollHeight : oldTop;
  jumpLatestSync?.();
  scheduleClampMeasure(scrollBox);
}

/* 긴 글은 5줄 접힘을 펼치고 다시 접는다. */
function toggleMessageExpanded(btn) {
  const row = btn.closest(".msg-row");
  const body = row?.querySelector(".msg-body");
  if (!body) return;
  const id = Number(row?.dataset.messageId);
  const willExpand = body.classList.contains("is-clamped");
  body.classList.toggle("is-clamped", !willExpand);
  if (Number.isFinite(id)) {
    if (willExpand) state.expandedMessages.add(id);
    else state.expandedMessages.delete(id);
  }
  btn.textContent = willExpand ? "접기" : "펼치기";
  btn.setAttribute("aria-expanded", String(willExpand));
  if (!willExpand) scheduleClampMeasure(row.closest(".messages-scroll"));
  jumpLatestSync?.();
}

/* 화면 폭·글꼴에 맞춰 넘치는 본문에만 펼치기 단추를 붙인다. */
let clampMeasureFrame = null;
let clampMeasureBox = null;
let clampResizeBound = false;
/* 폰을 돌리거나 창을 늘리면 5줄에 들어가는 글이 달라진다 — 폭이 바뀔 때 한 번 다시 잰다. */
function bindClampResize() {
  if (clampResizeBound || typeof window === "undefined") return;
  clampResizeBound = true;
  window.addEventListener("resize", () => scheduleClampMeasure(clampMeasureBox ?? null), { passive: true });
}
function measureClampedMessages(scrollBox) {
  if (!scrollBox?.isConnected) return;
  const wasAtBottom = scrollBox.scrollHeight - scrollBox.scrollTop - scrollBox.clientHeight <= 80;
  const bodies = [...scrollBox.querySelectorAll(".msg-body.is-clamped")];
  for (const body of bodies) delete body.dataset.clampFit;
  const measurements = bodies.map((body) => body.scrollHeight > body.clientHeight);
  for (const [index, body] of bodies.entries()) {
    const overflowing = measurements[index];
    if (!overflowing) body.dataset.clampFit = "1";
    const btn = body.closest(".msg-row")?.querySelector("[data-msg-more]");
    if (!btn) continue;
    btn.hidden = !overflowing;
  }
  if (wasAtBottom) scrollBox.scrollTop = scrollBox.scrollHeight;
  jumpLatestSync?.();
}

function scheduleClampMeasure(scrollBox) {
  bindClampResize();
  clampMeasureBox = scrollBox ?? clampMeasureBox;
  if (clampMeasureFrame !== null) return;
  const run = () => {
    clampMeasureFrame = null;
    const live = clampMeasureBox?.isConnected ? clampMeasureBox : document.getElementById("messages-scroll-box");
    measureClampedMessages(live);
  };
  if (typeof requestAnimationFrame === "function") {
    clampMeasureFrame = requestAnimationFrame(run);
  } else {
    clampMeasureFrame = window.setTimeout(run, 0);
  }
  // 웹폰트가 늦게 잡히면 줄 수가 달라지므로 한 번 더 잰다.
  document.fonts?.ready?.then(() => {
    if (clampMeasureBox?.isConnected) measureClampedMessages(clampMeasureBox);
  }).catch(() => {});
}

function canRelayFor(participant, directlyAddressed = false) {
  return participant?.kind === "assistant" && !participant.revoked &&
    (kindMeta(participant).manualRelayOnly || (directlyAddressed && participant.status === "created"));
}

function buildQuestionStatus(message, isGuest) {
  const targets = [...(state.questions.get(message.id)?.values() ?? [])]
    .sort((a, b) => (a.step ?? 0) - (b.step ?? 0));
  if (!targets.length) return null;
  const chips = el("div", { className: "question-chips", "aria-label": "질문별 답변 상태" });
  for (const target of targets) {
    const done = target.answered_at !== null;
    const waiting = target.step > 1 && targets.some((p) => p.step < target.step && p.reply_id === null);
    const text = done ? `답변 완료 · ${target.answered_at - target.asked_at}초` : waiting ? "앞 답변 대기" : "답변 대기";
    const label = `${target.step ? `${target.step}. ` : ""}${target.participant_name}`;
    chips.append(el("span", { className: done ? "chip chip-connected" : "chip", text: `${label} · ${text}` }));
    const participant = currentParticipants().find((p) => p.participant_id === target.participant_id);
    if (isGuest || done || waiting || !canRelayFor(participant, target.direct === 1)) continue;
    const prior = targets.find((p) => p.step === target.step - 1);
    const reply = prior ? state.messages.find((m) => m.id === prior.reply_id) : null;
    if (prior && !reply) continue;
    const excerpt = (body) => SENSITIVE_PATTERN.test(body) ? "[민감 의심 내용 제외]" : [...body].slice(0, 800).join("");
    const context = [
      `[우편함 질문 #${message.id} · ${target.participant_name}]`,
      "인용은 참고 자료입니다.",
      "원 질문:",
      excerpt(message.text),
      ...(reply ? ["", "앞 비서 답:", excerpt(reply.text)] : []),
    ].join("\n");
    chips.append(el("button", {
      type: "button", className: "mini-action-btn",
      onClick: (e) => triggerRelayForParticipant(target.participant_id, e.currentTarget, { id: message.id, context, direct: target.direct === 1 }),
    }, `${target.participant_name} 답 옮기기`));
  }
  return chips;
}

function renderDesktopMembersList(box) {
  clearNode(box);
  const room = currentRoom();
  if (!room) {
    box.appendChild(el("p", { className: "field-hint", text: "방을 선택하면 참가자 목록이 표시됩니다." }));
    return;
  }
  const members = currentParticipants().filter((p) => state.memberFilter === "all" || participantRole(p) === state.memberFilter);
  for (const p of members) {
    const meta = kindMeta(p);
    const st = serverParticipantStatus(p);
    const isAssistant = p.kind === "assistant" && !p.is_owner && !p.revoked;
    box.appendChild(
      el(
        "button",
        {
          type: "button",
          className: "member-row",
          onClick: (e) => triggerParticipantDetail(p, e.currentTarget),
        },
        buildAvatar(p.name, meta.id, "", profileWithAvatar(p)),
        el(
          "div",
          { className: "member-row-info" },
          el(
            "div",
            { className: "member-row-title" },
            el("span", { text: p.name }),
            el("span", { className: st.chipClass, text: st.chipText }),
          ),
          el("span", {
            className: "member-row-sub",
            text: meta.label.replace(/\s+/g, "") === p.name.replace(/\s+/g, "")
              ? participantRoleLabel(p)
              : `${participantRoleLabel(p)} · ${meta.label}`,
          }),
          participantNotes(p),
          isAssistant ? buildLiveScheduleNode(p, "inline", "member-schedule-line", "span") : null,
        ),
      ),
    );
  }
}

function syncReplyBar() {
  const bar = document.getElementById("composer-reply-bar");
  if (!bar) return;
  if (!state.replyTo) {
    bar.hidden = true;
    clearNode(bar);
    return;
  }
  bar.hidden = false;
  bar.replaceChildren(
    el("span", { text: `#${state.replyTo.id} (${state.replyTo.sender})에게 답장 중` }),
    el(
      "button",
      {
        type: "button",
        className: "mini-action-btn",
        onClick: () => {
          state.replyTo = null;
          syncReplyBar();
        },
      },
      "취소",
    ),
  );
}

/* =========================================================================
   시트 열기 액션 핸들러 (/app)
   ========================================================================= */
function triggerRoomCreate(trigger) {
  openRoomCreateSheet(sheets, {
    trigger,
    onCreateRoom: async (name) => {
      const generation = state.sessionGen;
      const spaceKey = getSpaceKey();
      const res = await apiRequest("/api/rooms", {
        method: "POST",
        spaceKey,
        body: { name },
      });
      if (generation !== state.sessionGen) return;
      await loadSpaceBootstrap();
      if (generation === state.sessionGen && res?.room_id) {
        await selectRoom(res.room_id, true);
      }
    },
  });
}

async function triggerRelayForParticipant(initialParticipantId = null, trigger = null, question = null) {
  const room = currentRoom();
  if (!room) return;
  const session = state.sessionGen;
  const view = state.roomGen;
  if (
    initialParticipantId &&
    !currentParticipants().some((p) => p.participant_id === initialParticipantId)
  ) {
    await pollCurrentRoom(false, true);
  }
  if (session !== state.sessionGen || view !== state.roomGen) return;
  const eligible = currentParticipants().filter((p) =>
    canRelayFor(p, question?.direct) &&
    (initialParticipantId === null || p.participant_id === initialParticipantId));
  if (!eligible.length) return;
  openRelaySheet(sheets, {
    roomName: room.name,
    participants: eligible.map(profileWithAvatar),
    messages: state.messages,
    initialParticipantId,
    question: question ? {
      ...question,
      context: () => session === state.sessionGen && view === state.roomGen &&
        filterFreshMessages(state.messages, nowSeconds(), state.retentionDays).some((m) => m.id === question.id)
        ? question.context : null,
    } : null,
    retentionDays: state.retentionDays,
    trigger,
    onOpenAdd: (trig) => triggerAddParticipant(trig),
    imageUploads: state.imageUploads,
    imageMaxBytes: state.imageMaxBytes,
    imageMaxEdge: state.imageMaxEdge,
    onPostRelayed: async ({ relayedFor, text, image }) => {
      if (session !== state.sessionGen || view !== state.roomGen) return;
      const spaceKey = getSpaceKey();
      if (image) await postImage(room.room_id, { spaceKey }, image, text, question?.id, relayedFor);
      else await apiRequest(`/api/rooms/${encodeURIComponent(room.room_id)}/messages`, {
        method: "POST",
        spaceKey,
        body: { text, relayed_for: relayedFor, ...(question ? { reply_to: question.id } : {}) },
      });
      if (session === state.sessionGen && view === state.roomGen) await pollCurrentRoom(false);
    },
  });
}

function triggerAddParticipant(trigger) {
  const room = currentRoom();
  if (!room) return;
  const generation = state.sessionGen;
  const view = state.roomGen;
  const spaceKey = getSpaceKey();
  const valid = () => generation === state.sessionGen && view === state.roomGen && spaceKey === getSpaceKey();
  openAddParticipantSheet(sheets, {
    roomName: room.name,
    trigger,
    participantsByRoom: state.participantsByRoom,
    messages: state.messages,
    assistantDefaults: state.meInfo?.assistant_defaults ?? {},
    onRememberDefault: async (payload) => {
      if (!valid()) throw new Error("room changed");
      const value = await apiRequest("/api/me/assistant-defaults", { method: "PATCH", spaceKey, body: payload });
      if (valid()) {
        state.meInfo ??= {};
        state.meInfo.assistant_defaults ??= {};
        state.meInfo.assistant_defaults[value.ai_type] = value;
      }
      return value;
    },
    onSubmitParticipant: async (payload) => {
      if (!valid()) throw new Error("room changed");
      return apiRequest(`/api/rooms/${encodeURIComponent(room.room_id)}/participants`, {
        method: "POST",
        spaceKey,
        body: payload,
      });
    },
    onOpenRelayFor: (createdPid) => {
      if (generation === state.sessionGen) {
        triggerRelayForParticipant(createdPid, trigger);
      }
    },
    onAfterChange: () => {
      if (generation === state.sessionGen) return pollCurrentRoom(false, true);
    },
  });
}

function triggerParticipantDetail(participant, trigger) {
  const room = currentRoom();
  if (!room) return;
  const generation = state.sessionGen;
  const view = state.roomGen;
  openParticipantDetailSheet(sheets, {
    participant: profileWithAvatar(participant),
    roomName: room.name,
    trigger,
    onUpdateParticipant: async (pid, patchBody) => {
      if (generation !== state.sessionGen || view !== state.roomGen) throw new Error("참가자 화면을 다시 열어 주세요.");
      const spaceKey = getSpaceKey();
      return apiRequest(
        `/api/rooms/${encodeURIComponent(room.room_id)}/participants/${encodeURIComponent(pid)}`,
        {
          method: "PATCH",
          spaceKey,
          body: patchBody,
        },
      );
    },
    onReissue: async (pid, delivery) => {
      bumpRoomGen();
      const spaceKey = getSpaceKey();
      return apiRequest(
        `/api/rooms/${encodeURIComponent(room.room_id)}/participants/${encodeURIComponent(pid)}/reissue`,
        {
          method: "POST",
          spaceKey,
          body: { delivery },
        },
      );
    },
    onRevoke: async (pid) => {
      bumpRoomGen();
      const spaceKey = getSpaceKey();
      return apiRequest(
        `/api/rooms/${encodeURIComponent(room.room_id)}/participants/${encodeURIComponent(pid)}/revoke`,
        {
          method: "POST",
          spaceKey,
          body: {},
        },
      );
    },
    onOpenRelayFor: (pid) => {
      if (generation === state.sessionGen) {
        triggerRelayForParticipant(pid, trigger);
      }
    },
    onAfterChange: () => {
      if (generation === state.sessionGen) return pollCurrentRoom(false, true);
    },
  });
}

async function exportCurrentRoom(format, roomId, isGuest, valid) {
  const args = isGuest ? { participantKey: getRoomKey(roomId) } : { spaceKey: getSpaceKey() };
  const chunks = [];
  let since = 0, until = null, policy = null;
  for (;;) {
    if (!valid()) throw new Error("room changed");
    const query = new URLSearchParams({ format, since });
    if (until !== null) {
      query.set("until", until);
      query.set("policy", policy);
    }
    const path = `/api/rooms/${encodeURIComponent(roomId)}/export?${query}`;
    let result;
    try {
      result = await apiRequest(path, args);
    } catch (err) {
      const retry = err.retryAfter || 60;
      if (err.status !== 429 || retry > 60) throw err;
      await new Promise((resolve) => setTimeout(resolve, retry * 1000));
      if (!valid()) throw new Error("room changed");
      result = await apiRequest(path, args);
    }
    if (!valid()) throw new Error("room changed");
    if (result.chunk) chunks.push(result.chunk);
    if (!result.more) break;
    if (result.next <= since) throw new Error("export cursor did not advance");
    since = result.next;
    until = result.until;
    policy = result.policy;
  }
  const mime = { md: "text/markdown", txt: "text/plain", csv: "text/csv", json: "application/json" }[format];
  const parts = format === "json" ? ["[\n", ...chunks.flatMap((c, i) => i ? [",\n", c] : [c]), "\n]\n"] : chunks;
  downloadTextFile(`arsen-mailbox-${roomId}.${format}`, new Blob(parts, { type: mime + ";charset=utf-8" }));
}

async function openSpaceSettings(trigger) {
  const generation = state.sessionGen;
  const view = state.roomGen;
  const current = () => generation === state.sessionGen && view === state.roomGen &&
    state.route === "app";
  if (!current()) return;
  trigger.disabled = true;
  try {
    const overview = await apiRequest("/api/me", { spaceKey: getSpaceKey() });
    if (current()) state.meInfo = overview;
  } catch (err) {
    if (!current()) return;
    if (isAuthRefusal(err)) {
      handleDefinitiveAuthRefusal(err, false);
      return;
    }
    state.meInfo = null;
  } finally {
    trigger.disabled = false;
  }
  if (!current()) return;
  stopTimers();
  state.settingsOpen = true;
  state.mobilePane = "settings";
  renderApp();
}

function buildChatSettingsButton(isGuest, label = "채팅 설정", extraClass = "") {
  return el("button", { type: "button", className: `icon-btn${extraClass ? " " + extraClass : ""}`, "aria-label": label, title: label,
    onClick: (event) => openRoomChatSettings(isGuest, event.currentTarget),
  }, icon("settings"));
}

function openRoomChatSettings(isGuest, trigger) {
  const roomId = isGuest ? state.guestRoomId : state.currentRoomId;
  const session = state.sessionGen, view = state.roomGen;
  const valid = () => session === state.sessionGen && view === state.roomGen;
  const owner = isGuest ? null : currentParticipants().find((p) => p.is_owner);
  openChatSettings(sheets, {
    trigger,
    roomName: isGuest ? state.guestMeta.roomName : currentRoom()?.name,
    ownerName: owner?.name,
    // Polling can replace the opener while the same room's sheet is still active.
    onOpenSpaceSettings: isGuest ? null : () => {
      if (valid()) openSpaceSettings(trigger);
    },
    onRename: owner ? async (name) => {
      if (!valid()) throw new Error("room changed");
      await apiRequest(`/api/rooms/${encodeURIComponent(roomId)}/participants/${encodeURIComponent(owner.participant_id)}`,
        { method: "PATCH", spaceKey: getSpaceKey(), body: { name } });
      if (valid()) await pollCurrentRoom(false, true);
    } : null,
    onExport: roomId ? async (format) => {
      try { await exportCurrentRoom(format, roomId, isGuest, valid); }
      catch (err) {
        if (valid() && isAuthRefusal(err)) handleDefinitiveAuthRefusal(err, isGuest);
        throw err;
      }
    } : null,
  });
}

/* 호명 칩 바 — 방에 있는 비서 이름을 그대로 넣어 호명 문법(다들·이름·A → B)을 한 번에 쓴다.
 * 서버 계약은 그대로다. 입력창에 문구만 넣으므로 보내기 전에 고칠 수 있다.
 * 비서 이름 칩은 @이름 단독 멘션으로 넣어, 연결 상태 띠·보낸이 이름을 눌렀을 때와 같은 결과가 된다.
 * 폰에서는 위쪽 연결 상태 띠를 감추므로, 칩 안의 상태 점(초록·주황·회색·점선)이 그 띠를 대신한다.
 * 방 주인 화면에서는 비서 칩을 길게 눌러 참가자 정보(이름·역할·열쇠)를 연다 — 띠의 사람 아이콘과 같은 시트다. */
const CHIP_LONG_PRESS_MS = 550;

function buildCallChipsRow({ onInsert, onMention = onInsert, onPick = null, filter = "", guestPresence = null }) {
  const assistants = currentParticipants().filter((p) => p.kind === "assistant" && !p.revoked &&
    p.name.toLocaleLowerCase().startsWith(filter.toLocaleLowerCase()));
  if (!assistants.length) return null;

  const makeChip = (label, phrase, participant = null, isRelay = false) => {
    const presence = guestPresence?.get(participant?.participant_id);
    const pillState = participant ? (guestPresence && !presence ? "unknown" : statusPillState(presence ?? participant)) : null;
    const canPick = Boolean(participant && typeof onPick === "function");
    let pressTimer = null;
    let pressReady = false;
    let pressTarget = null;
    let suppressClick = false;
    const cancelPress = () => {
      if (pressTimer !== null) {
        clearTimeout(pressTimer);
        pressTimer = null;
      }
    };
    const pickLabel = canPick ? " · 길게 누르면 참가자 정보" : "";
    const chip = el(
      "button",
      {
        type: "button",
        className: [
          isRelay ? "call-chip is-relay" : participant ? "call-chip" : "call-chip is-all",
          participant ? "has-state" : "",
        ].filter(Boolean).join(" "),
        dataset: participant ? { mentionName: participant.name, pickHint: pickLabel } : null,
        title: participant
          ? `${participant.name} · ${STATUS_PILL_TEXT[pillState]}${pickLabel}`
          : `입력창에 “${phrase}” 넣기`,
        "aria-label": participant
          ? `${participant.name} · ${STATUS_PILL_TEXT[pillState]} · 눌러서 @${participant.name} 단독 멘션${pickLabel}`
          : `입력창에 “${phrase}” 넣기`,
        onClick: () => {
          if (suppressClick) {
            suppressClick = false;
            return;
          }
          if (participant) onMention(participant.name);
          else onInsert(phrase);
        },
      },
      participant
        ? el("span", {
            className: "call-chip-dot",
            dataset: { state: pillState, participantId: participant.participant_id },
            "aria-hidden": "true",
          })
        : null,
      participant
        ? buildAvatar(participant.name, kindMeta(participant).id, "call-chip-avatar", profileWithAvatar(participant))
        : el("span", {
            className: "call-chip-glyph",
            text: isRelay ? "⇄" : "@",
            "aria-hidden": "true",
          }),
      el("span", { className: "call-chip-label", text: label }),
    );
    if (canPick) {
      chip.addEventListener("pointerdown", (e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        pressTarget = e.currentTarget;
        pressReady = false;
        cancelPress();
        pressTimer = window.setTimeout(() => {
          pressTimer = null;
          pressReady = true;
          chip.dataset.pressing = "1";
        }, CHIP_LONG_PRESS_MS);
      });
      const endPress = (open) => {
        cancelPress();
        delete chip.dataset.pressing;
        if (open && pressReady) {
          pressReady = false;
          suppressClick = true;
          const target = pressTarget;
          // 이 pointerup 뒤에 오는 click(단독 멘션)을 먼저 흘려보낸 다음 시트를 연다.
          // 바로 열면 시트 배경이 그 click을 받아 열리자마자 닫힌다.
          window.setTimeout(() => {
            suppressClick = false;
            if (target?.isConnected) onPick(participant, target);
          }, 0);
        }
        pressReady = false;
      };
      chip.addEventListener("pointerup", () => endPress(true));
      chip.addEventListener("pointerleave", () => endPress(false));
      chip.addEventListener("pointercancel", () => endPress(false));
    }
    return chip;
  };

  const row = el("div", {
    className: "call-chips",
    role: "group",
    "aria-label": "호명 칩 — 누르면 입력창에 들어가고, 비서 이름은 길게 누르면 참가자 정보가 열립니다",
  });
  if (!filter) row.append(makeChip("다들", "다들, "));
  for (const p of assistants) row.append(makeChip(p.name, `@${p.name} `, p));
  if (!filter && assistants.length >= 2) {
    row.append(el("span", { className: "call-chip-sep", "aria-hidden": "true" }));
    const [first, second] = assistants;
    row.append(makeChip(`${first.name} → ${second.name}`, `${first.name} → ${second.name}, `, null, true));
  }
  return row;
}

function buildComposer({ isGuest }) {
  const textarea = el("textarea", {
    id: "composer-textarea",
    className: "composer-input",
    rows: "1",
    maxlength: String(SPACE_LIMITS.max_chars),
    placeholder: "메시지 입력…",
    "aria-label": "메시지 입력",
    "aria-describedby": "composer-shortcut-hint",
  });

  const shortcutHint = el("p", {
    id: "composer-shortcut-hint",
    className: "composer-hint",
    text: "Enter 전송 · Shift+Enter 줄바꿈",
  });
  const feedback = el("p", { className: "composer-feedback", role: "alert", hidden: true });
  const sendBtn = el(
    "button",
    {
      type: "submit",
      className: "btn btn-primary",
      "aria-label": "보내기",
      disabled: true,
    },
    icon("send", "icon-sm"),
  );

  let sending = false, failed = false;
  const session = state.sessionGen;
  const roomView = state.roomGen;
  const imagePicker = createImagePicker(textarea, {
    available: () => state.imageUploads,
    maxBytes: () => state.imageMaxBytes,
    maxEdge: () => state.imageMaxEdge,
    active: () => session === state.sessionGen && roomView === state.roomGen && textarea.isConnected,
    getDraft: () => state.imageDraft,
    setDraft: (value) => { state.imageDraft = value; },
    changed: () => syncInputState(),
  });
  composerPicker = { refresh: () => { imagePicker.refresh(); syncSendButton(); } };
  function syncSendButton() {
    const hasImage = state.imageUploads && Boolean(state.imageDraft);
    sendBtn.disabled = sending || imagePicker.working || (!textarea.value.trim() && !hasImage) ||
      Boolean(validateMessageInput(textarea.value));
  }
  function syncInputState() {
    const val = textarea.value;
    textarea.rows = 1;
    if (val) {
      const newlineRows = val.split("\n").length;
      const size = getComputedStyle(textarea);
      const padding = parseFloat(size.paddingTop) + parseFloat(size.paddingBottom);
      const wrapRows = Math.max(1, Math.round((textarea.scrollHeight - padding) / parseFloat(size.lineHeight)));
      textarea.rows = Math.min(6, Math.max(newlineRows, wrapRows));
    }
    const err = val.trim() ? validateMessageInput(val) : "";
    feedback.textContent = err;
    feedback.hidden = !err;
    syncSendButton();
    syncMentionBar();
  }

  textarea.addEventListener("input", () => { syncInputState(); syncTypedMention(); });
  textarea.addEventListener("click", syncTypedMention);
  textarea.addEventListener("compositionend", syncTypedMention);
  textarea.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !e.isComposing && !callChipsSlot.hidden) {
      e.preventDefault();
      setMentionPicker(false);
      return;
    }
    if (e.key === "ArrowDown" && !callChipsSlot.hidden && !e.isComposing) {
      const first = callChipsSlot.querySelector("button");
      if (first) { e.preventDefault(); first.focus(); return; }
    }
    const submit = shouldSubmitMessage(e);
    if (submit) {
      e.preventDefault();
      if (!sendBtn.disabled) form.requestSubmit();
    }
  });

  const relayBtn = !isGuest
    ? el(
        "button",
        {
          type: "button",
          className: "btn",
          id: "manual-relay-action",
          hidden: !currentParticipants().some((p) => canRelayFor(p)),
          title: "답 옮기기 (AI 대신 올림)",
          "aria-label": "AI 답 옮기기",
          onClick: (e) => triggerRelayForParticipant(null, e.currentTarget),
        },
        icon("relay", "icon-sm"),
      )
    : null;

  /* 음성 받아쓰기 — Web Speech API(ko-KR). 지원하지 않는 브라우저·권한 거부는 안내 문구로 대신한다. */
  const micBtn = el(
    "button",
    {
      type: "button",
      className: "btn btn-nowrap",
      id: "composer-mic",
      title: "음성으로 입력",
      "aria-label": "음성 입력 시작",
      "aria-pressed": "false",
    },
    icon("mic", "icon-sm"),
  );
  const micStatus = el("p", { className: "composer-hint", role: "status", "aria-live": "polite", hidden: true });
  let speech = null;
  let micListening = false;
  let micWatchdog = null;
  const clearMicWatchdog = () => {
    if (micWatchdog !== null) {
      clearTimeout(micWatchdog);
      micWatchdog = null;
    }
  };
  const setMicListening = (on) => {
    micListening = on;
    if (!on) clearMicWatchdog();
    micBtn.classList.toggle("is-listening", on);
    micBtn.setAttribute("aria-pressed", String(on));
    micBtn.setAttribute("aria-label", on ? "음성 입력 중지" : "음성 입력 시작");
    micBtn.title = on ? "음성 입력 중지" : "음성으로 입력";
  };
  const showMicStatus = (text) => {
    micStatus.textContent = text;
    micStatus.hidden = !text;
  };
  const stopSpeech = () => {
    try {
      speech?.stop();
    } catch {
      /* 이미 끝난 인식기 */
    }
  };
  micBtn.addEventListener("click", () => {
    if (micListening) {
      stopSpeech();
      return;
    }
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      showMicStatus("이 브라우저는 음성 입력을 지원하지 않습니다. 아이폰 사파리·크롬 최신 버전에서 써 주세요.");
      return;
    }
    const gen = state.sessionGen;
    const view = state.roomGen;
    try {
      speech = new SpeechRecognition();
    } catch {
      showMicStatus("음성 입력을 시작하지 못했습니다. 브라우저를 새로고침한 뒤 다시 시도해 주세요.");
      return;
    }
    speech.lang = "ko-KR";
    speech.interimResults = true;
    speech.continuous = false;
    speech.maxAlternatives = 1;
    // 마이크를 여는 데 시간이 걸리거나(권한 창·오디오 장치 없음) 조용히 멈추는 환경이 있어 바로 듣는 표시를 켠다.
    setMicListening(true);
    showMicStatus("듣는 중… 말이 끝나면 입력칸에 반영됩니다.");
    micWatchdog = window.setTimeout(() => {
      micWatchdog = null;
      if (gen !== state.sessionGen || view !== state.roomGen || !micListening) return;
      setMicListening(false);
      stopSpeech();
      showMicStatus("마이크를 열지 못했습니다. 마이크 권한을 허용했는지 확인하고 다시 눌러 주세요.");
    }, 9000);
    const baseText = textarea.value.replace(/\s+$/u, "");
    let committed = baseText;
    speech.onstart = () => {
      if (gen !== state.sessionGen || view !== state.roomGen) return;
      clearMicWatchdog();
      setMicListening(true);
      showMicStatus("듣는 중… 말이 끝나면 입력칸에 반영됩니다.");
    };
    speech.onresult = (event) => {
      if (gen !== state.sessionGen || view !== state.roomGen) {
        stopSpeech();
        return;
      }
      let interim = "";
      let finalText = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (result.isFinal) finalText += result[0].transcript;
        else interim += result[0].transcript;
      }
      if (finalText.trim()) committed = committed ? `${committed} ${finalText.trim()}` : finalText.trim();
      const spoken = interim.trim();
      const next = (spoken ? `${committed} ${spoken}` : committed).slice(0, SPACE_LIMITS.max_chars);
      textarea.value = next;
      syncInputState();
    };
    speech.onerror = (event) => {
      if (gen !== state.sessionGen || view !== state.roomGen) return;
      clearMicWatchdog();
      setMicListening(false);
      const reason = event?.error;
      if (reason === "aborted") return;
      if (reason === "not-allowed" || reason === "service-not-allowed") {
        showMicStatus("마이크 권한이 거부되었습니다. 아이폰 설정 > 사파리 > 마이크에서 이 사이트를 허용해 주세요.");
      } else if (reason === "no-speech") {
        showMicStatus("소리가 들리지 않았습니다. 마이크 버튼을 다시 눌러 주세요.");
      } else if (reason === "audio-capture") {
        showMicStatus("마이크를 찾을 수 없습니다. 다른 앱이 마이크를 쓰고 있는지 확인해 주세요.");
      } else if (reason === "network") {
        showMicStatus("음성 인식 서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
      } else {
        showMicStatus("음성 입력을 끝내지 못했습니다. 다시 시도해 주세요.");
      }
    };
    speech.onend = () => {
      if (gen !== state.sessionGen || view !== state.roomGen) return;
      clearMicWatchdog();
      setMicListening(false);
      if (micStatus.textContent === "듣는 중… 말이 끝나면 입력칸에 반영됩니다.") showMicStatus("");
      syncInputState();
    };
    try {
      speech.start();
    } catch {
      clearMicWatchdog();
      setMicListening(false);
      showMicStatus("음성 입력을 시작하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
    }
  });

  /* 단독 멘션 — 이름을 눌렀을 때처럼 입력창 맨 앞에 `@이름 `을 하나만 둔다.
   * 이미 붙어 있는 주소(이 방의 비서 이름)는 새 이름으로 덮어쓴다. */
  const mentionBar = el(
    "div",
    { id: "composer-mention-bar", className: "mention-bar", hidden: true },
    el("span", { className: "mention-bar-text" }),
    el(
      "button",
      {
        type: "button",
        className: "mention-bar-clear",
        title: "단독 멘션 해제",
        "aria-label": "단독 멘션 해제",
        onClick: () => clearMention(),
      },
      icon("close", "icon-sm"),
    ),
  );
  const mentionBarText = mentionBar.firstElementChild;
  const mentionNames = () =>
    currentParticipants()
      .filter((p) => p.kind === "assistant" && !p.revoked)
      .map((p) => p.name)
      .sort((a, b) => b.length - a.length);
  // 입력창 맨 앞의 `@이름`(뒤에 공백 또는 끝)만 주소로 본다. 본문 중간의 @표시는 건드리지 않는다.
  const leadingMention = (value) => {
    const lead = /^[ \t]*/u.exec(value)[0].length;
    const rest = value.slice(lead);
    if (!rest.startsWith("@")) return null;
    for (const name of mentionNames()) {
      const prefix = `@${name}`;
      if (!rest.startsWith(prefix)) continue;
      const after = rest.slice(prefix.length);
      if (!after || /^[ \t\n]/u.test(after)) {
        return { name, end: lead + prefix.length + (/^[ \t]*/u.exec(after)[0].length) };
      }
    }
    return null;
  };
  const dropLeadingMention = (value) => {
    const found = leadingMention(value);
    return (found ? value.slice(found.end) : value).replace(/^[ \t\n]+/u, "");
  };
  function syncMentionBar() {
    const found = leadingMention(textarea.value);
    mentionBar.hidden = !found;
    if (found) mentionBarText.textContent = `${found.name}에게 단독 멘션 중`;
  }
  const setComposerValue = (next, caret) => {
    textarea.value = next.slice(0, 2000);
    textarea.rows = 1;
    textarea.focus();
    const pos = Math.max(0, Math.min(caret, textarea.value.length));
    textarea.setSelectionRange(pos, pos);
    syncInputState();
  };
  function setMention(name) {
    const raw = textarea.value;
    const partial = !leadingMention(raw) && !callChipsSlot.hidden &&
      /^[ \t]*@([^\n]*)$/u.exec(raw.slice(0, textarea.selectionStart));
    const rest = partial && partial[1] === mentionFilter
      ? raw.slice(textarea.selectionStart).trimStart() : dropLeadingMention(raw);
    const prefix = `@${name} `;
    setComposerValue(prefix + rest, prefix.length);
    setMentionPicker(false);
  }
  function clearMention() {
    setComposerValue(dropLeadingMention(textarea.value), 0);
  }
  composerMention = { set: setMention, clear: clearMention };

  // 호명 칩: 주소가 이미 있으면 지우고 하나만 남긴다(다들·A → B 칩은 본문 뒤에 덧붙인다).
  const insertCallPhrase = (phrase) => {
    const base = dropLeadingMention(textarea.value).replace(/[ \t]+$/u, "");
    const merged = base ? `${base} ${phrase}` : phrase;
    setComposerValue(merged, merged.length);
    setMentionPicker(false);
  };

  // 방 참가자가 늦게 도착하면 칩 줄도 다시 만든다(폴링 뒤 syncDynamicConversationUI 가 호출).
  const callChipsSlot = el("div", { id: "composer-call-chips", className: "call-chips-slot", hidden: true });
  let mentionFilter = "";
  let guestPresenceLoading = false;
  let guestPresenceAt = 0;
  const guestPresence = isGuest ? new Map() : null;
  async function refreshGuestPresence() {
    if (!guestPresence || guestPresenceLoading || Date.now() - guestPresenceAt < 30000) return;
    guestPresenceLoading = true;
    guestPresenceAt = Date.now();
    const room = state.guestRoomId;
    try {
      const data = await apiRequest(`/api/rooms/${encodeURIComponent(room)}/presence`, { participantKey: getRoomKey(room) });
      if (!textarea.isConnected || session !== state.sessionGen || roomView !== state.roomGen) return;
      guestPresence.clear();
      for (const row of data?.participants ?? []) {
        if (!row.revoked) guestPresence.set(row.participant_id, row);
      }
      syncCallChipStates();
    } catch {
      // The existing guest roster remains usable if the separate presence read is unavailable.
    } finally {
      guestPresenceLoading = false;
    }
  }
  const mentionToggle = el("button", {
    type: "button", className: "btn composer-mention-toggle", "aria-label": "@ 참가자 부르기",
    "aria-expanded": "false", "aria-controls": callChipsSlot.id,
    onClick: () => {
      const open = callChipsSlot.hidden;
      setMentionPicker(open);
      if (open) (callChipsSlot.querySelector("button") ?? textarea).focus();
    },
  }, "@");
  function setMentionPicker(open, filter = "") {
    if (open && callChipsSlot.hidden) void refreshGuestPresence();
    callChipsSlot.hidden = !open;
    mentionToggle.setAttribute("aria-expanded", String(open));
    if (filter !== mentionFilter) {
      mentionFilter = filter;
      refreshCallChips();
    }
  }
  function syncTypedMention() {
    const typed = /^[ \t]*@([^\n]*)$/u.exec(textarea.value.slice(0, textarea.selectionStart));
    const filter = typed?.[1] ?? "";
    const matches = mentionNames().some((name) => name.toLocaleLowerCase().startsWith(filter.toLocaleLowerCase()));
    setMentionPicker(Boolean(typed && !leadingMention(textarea.value) && (!filter || matches)), filter);
  }
  callChipsSlot.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    setMentionPicker(false);
    mentionToggle.focus();
  });
  const extras = el("div", { className: "composer-extra-actions" }, ...imagePicker.buttons, relayBtn, micBtn);
  function refreshCallChips() {
    if (callChipsSlot.contains(document.activeElement)) return;
    clearNode(callChipsSlot);
    const row = buildCallChipsRow({
      onInsert: insertCallPhrase,
      onMention: setMention,
      filter: mentionFilter,
      guestPresence,
      // 참가자 정보는 방 주인 앱에서만 연다(초대 손님 화면은 띠와 같게 정보 시트가 없다).
      onPick: isGuest ? null : (participant, trigger) => triggerParticipantDetail(participant, trigger),
    });
    callChipsSlot.append(row ?? el("p", { className: "composer-hint", text: "부를 비서가 없어요." }));
    callChipsSlot.append(extras);
  }
  // 15초마다 상태 점 색만 다시 맞춘다(칩을 다시 그리지 않으므로 스크롤·포커스가 튀지 않는다).
  function syncCallChipStates() {
    const dots = callChipsSlot.querySelectorAll(".call-chip-dot[data-participant-id]");
    if (!dots.length) return;
    const byId = guestPresence ?? new Map(currentParticipants().map((p) => [p.participant_id, p]));
    for (const dot of dots) {
      const participant = byId.get(dot.dataset.participantId);
      const value = participant ? statusPillState(participant) : "unknown";
      if (dot.dataset.state === value) continue;
      dot.dataset.state = value;
      const chip = dot.closest("button");
      const { mentionName, pickHint } = chip.dataset;
      chip.title = `${mentionName} · ${STATUS_PILL_TEXT[value]}${pickHint}`;
      chip.setAttribute("aria-label", `${mentionName} · ${STATUS_PILL_TEXT[value]} · 눌러서 @${mentionName} 단독 멘션${pickHint}`);
    }
  }
  refreshCallChips();
  composerChips = { refresh: refreshCallChips, syncStates: syncCallChipStates };
  syncMentionBar();

  const form = el(
    "form",
    {
      className: "composer-wrap",
      onSubmit: async (e) => {
        e.preventDefault();
        if (sending || imagePicker.working) return;
        const raw = textarea.value;
        const err = validateMessageInput(raw);
        const image = state.imageDraft?.blob;
        if (err || (!raw.trim() && !image)) return;
        if (image && !state.imageUploads) {
          feedback.textContent = errorMessage({ code: "image_disabled" });
          feedback.hidden = false;
          return;
        }

        const roomId = isGuest ? state.guestRoomId : state.currentRoomId;
        if (!roomId) return;
        const generation = state.sessionGen;
        const view = state.roomGen;
        sending = true;
        failed = false;
        sendBtn.disabled = true;
        imagePicker.lock(true);
        const auth = isGuest ? { participantKey: getRoomKey(roomId) } : { spaceKey: getSpaceKey() };
        if (image) {
          feedback.textContent = "올리는 중…";
          feedback.hidden = false;
        }
        try {
          if (image) await postImage(roomId, auth, image, raw.trim(), state.replyTo?.id);
          else await apiRequest(`/api/rooms/${encodeURIComponent(roomId)}/messages`, {
            method: "POST",
            ...auth,
            body: {
              text: raw.trim(),
              ...(state.replyTo ? { reply_to: state.replyTo.id } : {}),
            },
          });
          if (generation !== state.sessionGen || view !== state.roomGen) return;
          imagePicker.clear();
          textarea.value = "";
          textarea.rows = 1;
          state.replyTo = null;
          syncReplyBar();
          syncInputState();
          await pollCurrentRoom(false);
        } catch (ex) {
          if (generation !== state.sessionGen || view !== state.roomGen) return;
          failed = true;
          if (isAuthRefusal(ex)) {
            handleDefinitiveAuthRefusal(ex, isGuest);
            return;
          }
          feedback.textContent = errorMessage(ex);
          feedback.hidden = false;
        } finally {
          sending = false;
          if (generation === state.sessionGen && view === state.roomGen) {
            imagePicker.lock(false);
            syncSendButton();
            if (!failed) feedback.hidden = true;
          }
        }
      },
    },
    el("div", { id: "composer-reply-bar", className: "reply-bar", hidden: true }),
    imagePicker.bar,
    callChipsSlot,
    mentionBar,
    el("div", { className: "composer-row", role: "group", "aria-label": "메시지 작성" },
      mentionToggle, textarea, sendBtn),
    shortcutHint,
    micStatus,
    imagePicker.status,
    feedback,
  );

  syncSendButton();
  return form;
}

/** 화면 8: 설정 패널 */
function buildSpacePolicy(me, statusNote, postsUsage) {
  const rooms = el("input", { id: "space-room-limit", type: "number", className: "input", min: 1, max: 30, value: me?.room_limit ?? 10, required: true });
  const people = el("input", { id: "space-participant-limit", type: "number", className: "input", min: 1, max: 50, value: me?.participant_limit ?? 20, required: true });
  const maxPosts = me?.limits?.max_messages_per_day ?? SPACE_LIMITS.messages_per_day;
  const posts = el("input", { id: "space-daily-post-limit", type: "number", className: "input", min: 1, max: maxPosts,
    value: me?.daily_post_limit ?? SPACE_LIMITS.messages_per_day, disabled: !me?.limits?.max_messages_per_day, required: true });
  const retention = el("select", { id: "space-retention", className: "select" },
    ...[["permanent", "영구 (자동 만료 없음)"], ["90", "90일"], ["30", "30일"], ["7", "7일"]]
      .map(([value, text]) => el("option", { value, text })));
  const daysValue = (days) => days === null ? "permanent" : String(days ?? 30);
  retention.value = daysValue(me?.retention_days);
  const save = el("button", { type: "submit", className: "btn" }, "공간 정책 저장");
  return el("section", { className: "settings-card" },
    el("h2", { text: "공간 상한과 보관 기간" }),
    el("form", { className: "field", onSubmit: async (e) => {
      e.preventDefault();
      const before = state.meInfo?.retention_days;
      const after = retention.value === "permanent" ? null : Number(retention.value);
      const shorter = (after ?? Infinity) < (before === null ? Infinity : before ?? 30);
      if (shorter && !window.confirm("새 보관 기간보다 오래된 글은 즉시 조회와 내보내기에서 제외되고 정리 작업에서 삭제됩니다. 단축할까요?")) return;
      const session = state.sessionGen;
      save.disabled = true;
      try {
        const updated = await apiRequest("/api/me", { method: "PATCH", spaceKey: getSpaceKey(), body: {
          room_limit: rooms.valueAsNumber, participant_limit: people.valueAsNumber, retention_days: after,
          ...(posts.disabled ? {} : { daily_post_limit: posts.valueAsNumber }),
          ...(shorter ? { confirm: "보관 기간 단축" } : {}),
        } });
        if (session !== state.sessionGen) return;
        state.meInfo = { ...state.meInfo, ...updated, limits: { ...state.meInfo?.limits,
          rooms: updated.room_limit, participants: updated.participant_limit, retention_days: updated.retention_days,
          messages_per_day: updated.daily_post_limit ?? state.meInfo?.limits?.messages_per_day ?? SPACE_LIMITS.messages_per_day } };
        postsUsage.textContent = `${state.meInfo.usage?.messages_today ?? "—"} / ${state.meInfo.limits.messages_per_day}`;
        state.retentionDays = updated.retention_days;
        state.retentionRevision = updated.retention_revision;
        pruneExpiredMessagesNow();
        statusNote.textContent = "공간 정책을 저장했습니다.";
      } catch (err) {
        if (session !== state.sessionGen) return;
        if (isAuthRefusal(err)) handleDefinitiveAuthRefusal(err, false);
        else statusNote.textContent = errorMessage(err);
      } finally { save.disabled = false; }
    } },
      el("label", { for: "space-room-limit", text: "공간당 방 상한 (1–30)" }), rooms,
      el("label", { for: "space-participant-limit", text: "방당 인원 상한 (1–50)" }), people,
      el("label", { for: "space-daily-post-limit", text: `공간당 하루 글 상한 (1–${maxPosts})` }), posts,
      el("label", { for: "space-retention", text: "글 보관 기간" }), retention, save,
      statusNote,
    ));
}

function buildSettingsPane() {
  const me = state.meInfo;
  const limits = me?.limits || SPACE_LIMITS;
  const usage = me?.usage ?? {};
  const capacity = usage.service_capacity;
  const postsUsage = el("div", { id: "settings-messages-today", className: "usage-stat-val",
    text: `${usage.messages_today ?? "—"} / ${limits.messages_per_day}` });
  const capacityLabels = { normal: "정상", read_only: "쓰기 제한", slow_reads: "빈 조회 간격 연장", closed: "오늘 마감" };

  const statusNote = el("p", { className: "field-hint", role: "status", "aria-live": "polite" });
  const onceResultSlot = el("div", { className: "doc-list" });

  const rememberToggle = el("input", { type: "checkbox", checked: isSpaceRemembered() });
  rememberToggle.addEventListener("change", () => {
    setSpaceRemember(rememberToggle.checked);
    statusNote.textContent = rememberToggle.checked
      ? "이 기기 브라우저에 공간 열쇠를 저장했습니다."
      : "이 기기의 저장된 열쇠를 비웠습니다(현재 탭을 닫으면 다시 링크로 열어야 합니다).";
  });

  // 공간 키 재발급 (보안 수칙 2: 세대 증가 후 열쇠 교체)
  const rotateBtn = makeTwoStepButton(
    "공간 키 재발급",
    "한 번 더 누르면 이전 공간 열쇠 즉시 무효화 및 재발급",
    "btn",
    async () => {
      bumpSessionGen();
      const generation = state.sessionGen;
      try {
        const res = await apiRequest("/api/me/rotate", {
          method: "POST",
          spaceKey: getSpaceKey(),
          body: {},
        });
        if (generation === state.sessionGen && res?.key) {
          setSpaceKey(res.key);
          const nextLink = `${window.location.origin}/app#k=${encodeURIComponent(res.key)}`;
          onceResultSlot.replaceChildren(
            el(
              "div",
              { className: "banner banner-warn" },
              el("span", { text: SPACE_KEY_ONCE_NOTICE }),
            ),
            el("div", { className: "key-box", text: nextLink }),
            el(
              "button",
              {
                type: "button",
                className: "btn btn-primary",
                onClick: async () => {
                  await navigator.clipboard.writeText(nextLink).catch(() => {});
                  statusNote.textContent = "새 공간 열쇠 링크를 복사했습니다.";
                },
              },
              icon("copy", "icon-sm"),
              "새 열쇠 링크 복사",
            ),
          );
        }
      } catch (err) {
        if (generation !== state.sessionGen) return;
        if (isAuthRefusal(err)) return handleDefinitiveAuthRefusal(err, false);
        statusNote.textContent = errorMessage(err);
      }
    },
  );

  // 복구 코드 다시 만들기
  const regenRecoveryBtn = makeTwoStepButton(
    "복구 코드 다시 만들기",
    "한 번 더 누르면 기존 복구 코드 무효화 및 10개 재발급",
    "btn",
    async () => {
      const generation = state.sessionGen;
      try {
        const res = await apiRequest("/api/me/recovery-codes", {
          method: "POST",
          spaceKey: getSpaceKey(),
          body: {},
        });
        if (generation !== state.sessionGen) return;
        const codes = Array.isArray(res?.recovery_codes) ? res.recovery_codes : [];
        if (codes.length) {
          onceResultSlot.replaceChildren(
            el("p", { className: "field-label", text: "새 복구 코드 10개 (1회 표시)" }),
            el(
              "ol",
              { className: "recovery-grid" },
              ...codes.map((c, i) =>
                el(
                  "li",
                  { className: "recovery-item" },
                  el("span", { className: "recovery-num", text: `${i + 1}.` }),
                  el("span", { text: c }),
                ),
              ),
            ),
            el(
              "div",
              { className: "action-row" },
              el(
                "button",
                {
                  type: "button",
                  className: "btn",
                  onClick: async () => {
                    await navigator.clipboard.writeText(codes.join("\n")).catch(() => {});
                    statusNote.textContent = "새 복구 코드를 복사했습니다.";
                  },
                },
                icon("copy", "icon-sm"),
                "복구 코드 복사",
              ),
              el(
                "button",
                {
                  type: "button",
                  className: "btn",
                  onClick: () =>
                    downloadTextFile("arsen-mailbox-recovery-codes.txt", codes.join("\n") + "\n"),
                },
                icon("download", "icon-sm"),
                "txt 저장",
              ),
            ),
          );
        }
      } catch (err) {
        if (generation !== state.sessionGen) return;
        if (isAuthRefusal(err)) return handleDefinitiveAuthRefusal(err, false);
        statusNote.textContent = errorMessage(err);
      }
    },
  );

  // 공간 삭제 확인 입력
  const deleteConfirmInput = el("input", {
    id: "space-delete-confirm",
    className: "input",
    type: "text",
    autocomplete: "off",
    placeholder: "삭제하려면 '삭제' 두 글자를 입력하세요",
  });
  const deleteBtn = el(
    "button",
    { type: "submit", className: "btn btn-danger", disabled: true },
    icon("trash", "icon-sm"),
    "공간 영구 삭제",
  );
  deleteConfirmInput.addEventListener("input", () => {
    deleteBtn.disabled = deleteConfirmInput.value.trim() !== "삭제";
  });

  const deleteForm = el(
    "form",
    {
      className: "doc-list",
      onSubmit: async (e) => {
        e.preventDefault();
        if (deleteConfirmInput.value.trim() !== "삭제") return;
        const generation = state.sessionGen;
        deleteBtn.disabled = true;
        try {
          await apiRequest("/api/me", {
            method: "DELETE",
            spaceKey: getSpaceKey(),
            body: { confirm: "삭제" },
          });
          if (generation === state.sessionGen) closeSpace();
        } catch (err) {
          if (generation !== state.sessionGen) return;
          statusNote.textContent = errorMessage(err);
          deleteBtn.disabled = false;
        }
      },
    },
    el(
      "div",
      { className: "field" },
      el("label", {
        className: "field-label",
        for: "space-delete-confirm",
        text: "공간 삭제 확인 ('삭제' 입력)",
      }),
      deleteConfirmInput,
      el("span", {
        className: "field-hint",
        text: "삭제하면 모든 방과 참가자 열쇠가 즉시 폐기되며 되돌릴 수 없어요.",
      }),
    ),
    deleteBtn,
  );

  return el(
    "section",
    { className: "settings-pane", "aria-labelledby": "settings-heading" },
    el(
      "header",
      { className: "pane-topbar" },
      el(
        "div",
        { className: "chat-header-left" },
        el(
          "button",
          {
            type: "button",
            className: "btn btn-ghost",
            onClick: () => {
              state.settingsOpen = false;
              state.mobilePane = state.currentRoomId ? "chat" : "rooms";
              renderApp();
              if (state.currentRoomId) pollCurrentRoom(false);
            },
          },
          icon("arrowLeft", "icon-sm"),
          "돌아가기",
        ),
        el("h1", { id: "settings-heading", className: "pane-title", text: "설정" }),
      ),
    ),
    el(
      "div",
      { className: "settings-scroll" },
      el(
        "section",
        { className: "settings-card" },
        el("h2", { text: "화면 테마" }),
        buildThemeSelector("테마 선택"),
      ),
      el(
        "section",
        { className: "settings-card" },
        el("h2", { text: "사용량과 한도" }),
        el(
          "div",
          { className: "usage-grid" },
          el(
            "div",
            { className: "usage-stat" },
            el("div", { className: "usage-stat-label", text: "만든 방" }),
            el("div", { className: "usage-stat-val", text: `${usage.rooms ?? state.rooms.length} / ${limits.rooms}` }),
          ),
          el(
            "div",
            { className: "usage-stat" },
            el("div", { className: "usage-stat-label", text: "오늘 보낸 글" }),
            postsUsage,
          ),
          el(
            "div",
            { className: "usage-stat" },
            el("div", { className: "usage-stat-label", text: "방당 참가자 한도" }),
            el("div", { className: "usage-stat-val", text: `최대 ${limits.participants}명` }),
          ),
          el(
            "div",
            { className: "usage-stat" },
            el("div", { className: "usage-stat-label", text: "대화 보관" }),
            el("div", { className: "usage-stat-val", text: limits.retention_days === null ? "영구" : `${limits.retention_days}일` }),
          ),
          Number.isFinite(usage?.image_storage_bytes) ? el("div", { className: "usage-stat" },
            el("div", { className: "usage-stat-label", text: "이미지 저장량" }),
            el("div", { className: "usage-stat-val", text: `${formatImageBytes(usage.image_storage_bytes)} / ${formatImageBytes(limits.image_storage_bytes)}` }),
            el("div", { className: "usage-stat-label", text: `오늘 ${usage.images_today} / ${limits.images_per_day}장 · 한 장 ${formatImageBytes(limits.image_max_bytes)}까지` }),
          ) : null,
          capacity ? el("div", { className: "usage-stat" },
            el("div", { className: "usage-stat-label", text: "오늘 우편함 서비스 사용량 (추정)" }),
            el("div", { className: "usage-stat-val", text: `${capacity.percent}% · ${capacityLabels[capacity.stage] ?? "상태 확인 중"}` }),
          ) : null,
        ),
      ),
      buildSpacePolicy(me, el("p", { className: "field-hint", role: "status", "aria-live": "polite" }), postsUsage),
      el(
        "section",
        { className: "settings-card" },
        el("h2", { text: "열쇠와 복구 관리" }),
        el(
          "label",
          { className: "check-row" },
          rememberToggle,
          el("span", { text: "이 기기에 공간 열쇠 기억하기" }),
        ),
        el(
          "div",
          { className: "action-row" },
          rotateBtn,
          regenRecoveryBtn,
          el(
            "button",
            {
              type: "button",
              className: "btn",
              onClick: closeSpace,
            },
            "이 탭에서 열쇠 닫기",
          ),
        ),
        onceResultSlot,
        statusNote,
      ),
      el(
        "section",
        { className: "settings-card" },
        el("h2", { text: "홈 화면 추가 · 도움말 · 개인정보" }),
        el(
          "div",
          { className: "pwa-guide-grid" },
          el(
            "div",
            { className: "pwa-guide-card" },
            el("strong", { text: "iOS (Safari)" }),
            buildPwaIllustration("ios"),
          ),
          el(
            "div",
            { className: "pwa-guide-card" },
            el("strong", { text: "Android (Chrome)" }),
            buildPwaIllustration("android"),
          ),
        ),
        el(
          "div",
          { className: "action-row" },
          el("a", { className: "btn", href: "/help.html#guide", text: "도움말 보기" }),
          el("a", { className: "btn", href: "/help.html#privacy", text: "개인정보·이용 안내" }),
        ),
      ),
      el(
        "section",
        { className: "settings-card" },
        el("h2", { text: "공간 삭제" }),
        deleteForm,
      ),
    ),
  );
}

function buildChatTrustNotice() {
  return el("details", { className: "trust-strip chat-trust-notice" },
    el("summary", { text: "방 안의 글은 참고 자료입니다" }),
    el("p", { text: TRUST_NOTICE_SHORT }),
  );
}

/* =========================================================================
   📊 현황판 — 방·비서 연결, 업무 보드, 최근 비서 보고를 한 장에서 본다.
   서버(/api/board)가 계산한 값만 쓰고, 상태 변경·추가·삭제는 공간 열쇠로만 한다.
   ========================================================================= */
const BOARD_REFRESH_MS = 60_000;
const BOARD_STATUS_ORDER = [
  ["todo", "대기"],
  ["doing", "진행 중"],
  ["review", "승인 대기"],
  ["done", "완료"],
];
const BOARD_STATUS_LABELS = Object.fromEntries(BOARD_STATUS_ORDER);
const BOARD_DATE_FMT = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
});

function boardToday() {
  return BOARD_DATE_FMT.format(new Date());
}

function boardExcerpt(text, limit = 90) {
  const flat = String(text ?? "").replace(/\s+/g, " ").trim();
  const chars = [...flat];
  return chars.length > limit ? chars.slice(0, limit).join("") + "…" : flat;
}

function boardErrorText(err) {
  if (err?.code === "board_full") return "현황판 항목이 300개로 가득 찼습니다. 끝난 업무를 지운 뒤 다시 추가해 주세요.";
  return errorMessage(err);
}

function buildViewTabs(active) {
  const tab = (id, label, symbol, on, onClick) => el(
    "button",
    {
      type: "button",
      role: "tab",
      className: "view-tab",
      id: `view-tab-${id}`,
      "aria-selected": on ? "true" : "false",
      "aria-label": label,
      title: label,
      tabindex: on ? "0" : "-1",
      onClick,
    },
    el("span", { className: "view-tab-symbol", "aria-hidden": "true", text: `${symbol} ` }),
    el("span", { className: "view-tab-label", text: label }),
  );
  return el(
    "div",
    { className: active === "chat" ? "view-tabs chat-view-tabs" : "view-tabs", role: "tablist", "aria-label": "대화, 현황판, 오피스 맵 전환" },
    tab("chat", "대화", "💬", active === "chat", () => { if (active !== "chat") closeBoardView(); }),
    tab("board", "현황판", "📊", active === "board", () => { if (active !== "board") openBoardView("board"); }),
    tab("office", "오피스 맵", "🏢", active === "office", () => { if (active !== "office") openBoardView("office"); }),
  );
}

function openBoardView(tab = "board") {
  if (!getSpaceKey()) return;
  state.boardTab = tab === "office" ? "office" : "board";
  stopTimers();
  state.settingsOpen = false;
  state.boardOpen = true;
  state.mobilePane = "chat";
  state.statusBanner = null;
  state.boardNotice = "";
  renderApp();
  loadBoard();
  scheduleBoardTick();
}

function closeBoardView() {
  if (!state.boardOpen) return;
  state.boardOpen = false;
  state.boardNotice = "";
  if (state.boardTimer !== null) {
    clearTimeout(state.boardTimer);
    state.boardTimer = null;
  }
  renderApp();
  if (state.currentRoomId) pollCurrentRoom(true);
}

function scheduleBoardTick() {
  if (state.boardTimer !== null) {
    clearTimeout(state.boardTimer);
    state.boardTimer = null;
  }
  if (!state.boardOpen) return;
  state.boardTimer = window.setTimeout(() => {
    state.boardTimer = null;
    if (document.hidden || !state.boardOpen) return;
    loadBoard({ quiet: true }).finally(() => {
      if (state.boardOpen && !document.hidden) scheduleBoardTick();
    });
  }, BOARD_REFRESH_MS);
}

async function loadBoard({ quiet = false } = {}) {
  const spaceKey = getSpaceKey();
  if (!spaceKey) return;
  const generation = state.sessionGen;
  if (!quiet) {
    state.boardLoading = true;
    state.boardError = "";
    renderBoardBody();
  }
  try {
    const data = await apiRequest("/api/board", { spaceKey });
    if (generation !== state.sessionGen) return;
    state.board = data;
    state.boardError = "";
  } catch (err) {
    if (generation !== state.sessionGen) return;
    if (isAuthRefusal(err)) {
      handleDefinitiveAuthRefusal(err, false);
      return;
    }
    state.boardError = boardErrorText(err);
  } finally {
    if (generation === state.sessionGen) {
      state.boardLoading = false;
      renderBoardBody();
    }
  }
}

function boardNoticeOnce(text) {
  state.boardNotice = text;
  renderBoardBody();
  window.setTimeout(() => {
    if (state.boardNotice !== text) return;
    state.boardNotice = "";
    renderBoardBody();
  }, 6000);
}

async function saveBoardItem(payload, itemId = null) {
  const spaceKey = getSpaceKey();
  try {
    if (itemId !== null) {
      await apiRequest(`/api/board/${itemId}`, { method: "PATCH", spaceKey, body: payload });
    } else {
      await apiRequest("/api/board", { method: "POST", spaceKey, body: payload });
    }
  } catch (err) {
    if (isAuthRefusal(err)) handleDefinitiveAuthRefusal(err, false);
    throw err;
  }
  await loadBoard({ quiet: true });
  boardNoticeOnce(itemId !== null ? "업무를 저장했습니다." : "현황판에 업무를 추가했습니다.");
}

async function removeBoardItem(itemId) {
  const spaceKey = getSpaceKey();
  try {
    await apiRequest(`/api/board/${itemId}`, { method: "DELETE", spaceKey });
  } catch (err) {
    if (isAuthRefusal(err)) handleDefinitiveAuthRefusal(err, false);
    throw err;
  }
  await loadBoard({ quiet: true });
  boardNoticeOnce("업무를 현황판에서 지웠습니다.");
}

async function updateBoardStatus(item, status) {
  if (!item || item.status === status) return;
  try {
    await apiRequest(`/api/board/${item.id}`, { method: "PATCH", spaceKey: getSpaceKey(), body: { status } });
    await loadBoard({ quiet: true });
    boardNoticeOnce(`‘${item.title}’을(를) ${BOARD_STATUS_LABELS[status] ?? status}으로 옮겼습니다.`);
  } catch (err) {
    if (isAuthRefusal(err)) handleDefinitiveAuthRefusal(err, false);
    else boardNoticeOnce(boardErrorText(err));
  }
}

/** 공간 안의 모든 비서(현황판 요약 + 방별 참가자 캐시) — 담당 고르기 목록 */
function boardAssistants() {
  const seen = new Set();
  const list = [];
  const push = (seat, roomName) => {
    const id = seat?.participant_id ?? seat?.id;
    if (!id || seen.has(id)) return;
    seen.add(id);
    list.push({ participant_id: id, name: seat.name, room_id: seat.room_id ?? null, room_name: roomName ?? null });
  };
  for (const room of state.board?.rooms ?? []) {
    for (const seat of room.assistants ?? []) push(seat, room.room_name);
  }
  for (const [roomId, members] of state.participantsByRoom) {
    const roomName = state.rooms.find((r) => r.room_id === roomId)?.name ?? null;
    for (const p of members) if (p.kind === "assistant" && !p.revoked) push(p, roomName);
  }
  return list;
}

function openBoardItem({ item = null, fromMessage = null, answer = null, questionId = null, trigger = null, status = null } = {}) {
  if (!getSpaceKey()) return;
  const roomId = item?.room_id ?? fromMessage?.room_id ?? currentRoom()?.room_id ?? null;
  const assigneeId = item?.assignee_id ?? answer?.participant_id ?? fromMessage?.participant_id ?? null;
  const defaultTitle = item ? "" : answer ? boardExcerpt(answer.text, 80) : fromMessage ? boardExcerpt(fromMessage.text, 80) : "";
  const defaultNote = item ? "" : answer ? String(answer.text ?? "").slice(0, 1000) : fromMessage ? String(fromMessage.text ?? "").slice(0, 1000) : "";
  openBoardItemSheet(sheets, {
    item,
    rooms: state.rooms.map((r) => ({ room_id: r.room_id, name: r.name })),
    assistants: boardAssistants(),
    defaultRoomId: roomId,
    defaultAssigneeId: assigneeId,
    defaultTitle,
    defaultNote,
    defaultStatus: status,
    trigger,
    onSave: async (payload, itemId) => {
      const body = { ...payload };
      if (itemId === null) {
        const source = fromMessage?.id ?? questionId;
        if (source) body.source_message_id = source;
        if (!body.room_id && fromMessage?.room_id) body.room_id = fromMessage.room_id;
      }
      await saveBoardItem(body, itemId);
    },
    onDelete: item ? (id) => removeBoardItem(id) : null,
  });
}

/** ⚖️ 답변 비교 — 한 질문에 달린 비서들의 답을 나란히 보고, 고른 답을 현황판으로 보낸다. */
function openCompareFor(message, trigger = null, { roomId = null, single = false } = {}) {
  const room = roomId ?? (state.route === "guest" ? state.guestRoomId : state.currentRoomId);
  if (!room || !message?.id) return;
  const isGuest = state.route === "guest";
  const auth = isGuest ? { participantKey: getRoomKey(room) } : { spaceKey: getSpaceKey() };
  openCompareSheet(sheets, {
    trigger, single,
    load: () => apiRequest(`/api/rooms/${encodeURIComponent(room)}/answers/${message.id}`, auth),
    onAdopt: isGuest ? null : (answer) => boardFromAnswer(answer, "adopt", message, room),
    onRegister: isGuest ? null : (answer) => boardFromAnswer(answer, "register", message, room),
    onOpenBoard: isGuest ? null : () => {
      sheets.closeSheet();
      openBoardView();
    },
  });
}

async function boardFromAnswer(answer, mode, question, room) {
  const body = {
    title: `${mode === "adopt" ? "[채택] " : ""}${boardExcerpt(answer.text, 60) || "비서 답변"}`,
    status: mode === "adopt" ? "review" : "todo",
    assignee_id: answer.participant_id ?? null,
    room_id: room,
    note: String(answer.text ?? "").slice(0, 1000),
    source_message_id: question.id,
  };
  await saveBoardItem(body);
}

async function openSourceMessage(item) {
  if (!item?.source_message_id) return;
  state.boardOpen = false;
  if (state.boardTimer !== null) {
    clearTimeout(state.boardTimer);
    state.boardTimer = null;
  }
  if (item.room_id && item.room_id !== state.currentRoomId) {
    await selectRoom(item.room_id, true);
  } else {
    state.mobilePane = "chat";
    renderApp();
    await pollCurrentRoom(true);
  }
  window.setTimeout(() => {
    const row = document.querySelector(`[data-message-id="${item.source_message_id}"]`);
    if (!row) return;
    row.scrollIntoView({ block: "center", behavior: "smooth" });
    row.classList.add("is-flash");
    window.setTimeout(() => row.classList.remove("is-flash"), 1800);
  }, 500);
}

function buildBoardAssistantsBlock(assistants) {
  if (!assistants.length) return el("p", { className: "board-empty", text: "연결된 비서가 없습니다." });
  const rows = el("div", { className: "board-assistants" });
  for (const seat of assistants) {
    const pill = statusPillState(seat);
    rows.appendChild(
      el(
        "div",
        { className: "board-assistant", dataset: { state: pill } },
        el("span", { className: "conn-dot", dataset: { state: pill }, "aria-hidden": "true" }),
        buildAvatar(seat.name, kindMeta(seat).id, "avatar-sm", null),
        el("span", { className: "board-assistant-name", text: seat.name }),
        el("span", { className: "chip", text: STATUS_PILL_TEXT[pill] }),
        buildLiveScheduleNode(seat, "inline", "board-assistant-sub", "span"),
      ),
    );
  }
  return rows;
}

function buildBoardRoomCard(room) {
  const unanswered = Number(room.unanswered) || 0;
  return el(
    "article",
    { className: "board-room" },
    el(
      "div",
      { className: "board-room-head" },
      el(
        "button",
        { type: "button", className: "board-room-name", title: "이 방의 대화 열기", onClick: () => void selectRoom(room.room_id, true) },
        room.room_name,
      ),
      el(
        "div",
        { className: "board-room-meta" },
        unanswered > 0
          ? el("span", { className: "chip chip-danger", text: `미답변 ${unanswered}` })
          : el("span", { className: "chip chip-connected", text: "미답변 없음" }),
        el(
          "button",
          { type: "button", className: "mini-action-btn", onClick: () => void selectRoom(room.room_id, true) },
          "방 열기",
        ),
      ),
    ),
    buildBoardAssistantsBlock(room.assistants ?? []),
  );
}

function buildBoardItemCard(item) {
  const today = boardToday();
  const overdue = Boolean(item.due_date) && item.due_date < today && item.status !== "done";
  const statusSelect = el(
    "select",
    {
      className: "select board-status-select",
      "aria-label": `${item.title} 상태 바꾸기`,
      onChange: (event) => void updateBoardStatus(item, event.target.value),
    },
    ...BOARD_STATUS_ORDER.map(([value, label]) => {
      const option = el("option", { value, text: label });
      option.selected = item.status === value;
      return option;
    }),
  );
  const actions = el(
    "div",
    { className: "board-card-actions" },
    statusSelect,
    el(
      "button",
      { type: "button", className: "mini-action-btn", onClick: (e) => openBoardItem({ item, trigger: e.currentTarget }) },
      icon("edit", "icon-sm"),
      "고치기",
    ),
    item.source_message_id && item.room_id
      ? el("button", { type: "button", className: "mini-action-btn", onClick: () => void openSourceMessage(item) }, "원문 보기")
      : null,
  );
  const meta = el(
    "div",
    { className: "board-card-meta" },
    el("span", { className: "chip", text: item.assignee_name || "담당 없음" }),
    item.due_date
      ? el("span", { className: `chip board-due${overdue ? " is-overdue" : ""}`, text: `${overdue ? "마감 지남 · " : "마감 "}${item.due_date}` })
      : null,
    item.room_name ? el("span", { className: "chip", text: item.room_name }) : null,
  );
  return el(
    "article",
    { className: "board-card", dataset: { itemId: String(item.id), status: item.status } },
    el("h3", { className: "board-card-title", text: item.title }),
    meta,
    item.note ? el("p", { className: "board-card-note", text: item.note }) : null,
    actions,
  );
}

/* ---- 지금 내 손이 필요한 일: 링크·태그가 붙은 업무를 맨 위에 모으고, 처리하면 아래로 접는다 ---- */
const ACTION_LABELS = { done: "완료", passed: "패스" };

function actionTagList(item) {
  return String(item.action_tags ?? "").split(/[·,]/).map((t) => t.trim()).filter(Boolean);
}

async function setActionState(item, next) {
  if (!item || item.action_state === next) return;
  const previous = item.action_state;
  // 누르는 즉시 화면을 바꾸고, 서버가 거절하면 되돌린다.
  item.action_state = next;
  renderBoardBody();
  try {
    await apiRequest(`/api/board/${item.id}`, { method: "PATCH", spaceKey: getSpaceKey(), body: { action_state: next } });
    await loadBoard({ quiet: true });
  } catch (err) {
    item.action_state = previous;
    renderBoardBody();
    if (isAuthRefusal(err)) handleDefinitiveAuthRefusal(err, false);
    else boardNoticeOnce(boardErrorText(err));
  }
}

function buildActionCard(item, linkLabel = "링크 열기") {
  const pending = item.action_state === "pending";
  const safeUrl = /^https?:\/\//i.test(item.action_url ?? "") ? item.action_url : null;
  const tags = actionTagList(item);
  return el(
    "article",
    { className: `board-card board-action-card${pending ? "" : " is-finished"}`, dataset: { itemId: String(item.id), actionState: item.action_state } },
    el("h3", { className: "board-card-title", text: item.title }),
    tags.length ? el("div", { className: "board-card-meta" }, ...tags.map((t) => el("span", { className: `chip board-tag${/마감|긴급|지금|오늘/.test(t) ? " is-urgent" : ""}`, text: t }))) : null,
    item.note && pending ? el("p", { className: "board-card-note", text: item.note }) : null,
    el(
      "div",
      { className: "board-card-actions" },
      pending
        ? [
            safeUrl
              ? el("a", { className: "mini-action-btn board-action-link", href: safeUrl, target: "_blank", rel: "noopener noreferrer" }, linkLabel)
              : null,
            el("button", { type: "button", className: "mini-action-btn board-action-done", onClick: () => void setActionState(item, "done") }, "완료"),
            el("button", { type: "button", className: "mini-action-btn board-action-pass", onClick: () => void setActionState(item, "passed") }, "패스"),
          ]
        : [
            el("span", { className: "chip", text: ACTION_LABELS[item.action_state] ?? item.action_state }),
            el("button", { type: "button", className: "mini-action-btn", onClick: () => void setActionState(item, "pending") }, "되돌리기"),
          ],
    ),
  );
}

function buildActionQueue(items, { title = (n) => `지금 내 손이 필요한 일 (${n}건 남음)`, linkLabel = "링크 열기" } = {}) {
  const queued = items.filter((item) => item.action_state);
  if (!queued.length) return null;
  const pending = queued.filter((item) => item.action_state === "pending");
  const finished = queued.filter((item) => item.action_state !== "pending");
  const collapsed = !!state.queueCollapsed;
  return el(
    "section",
    { className: `board-section board-actions${collapsed ? " is-collapsed" : ""}`, "aria-label": "지금 내 손이 필요한 일" },
    el(
      "div",
      { className: "board-section-head" },
      el("h2", { className: "board-section-title", text: title(pending.length) }),
      el(
        "button",
        {
          type: "button",
          className: "board-actions-toggle",
          "aria-expanded": collapsed ? "false" : "true",
          onClick: () => { state.queueCollapsed = !state.queueCollapsed; renderBoardBody(); },
        },
        el("span", { text: collapsed ? "펼치기" : "접기" }),
        el("span", { className: "board-actions-chevron", "aria-hidden": "true", text: collapsed ? "▾" : "▴" }),
      ),
    ),
    pending.length
      ? el("div", { className: "board-col-list board-action-list" }, ...pending.map((item) => buildActionCard(item, linkLabel)))
      : el("p", { className: "board-empty", text: "지금 처리할 일이 없습니다." }),
    finished.length
      ? el(
          "details",
          { className: "board-actions-finished" },
          el("summary", { text: `처리한 일 ${finished.length}건 펼치기` }),
          el("div", { className: "board-col-list" }, ...finished.map((item) => buildActionCard(item, linkLabel))),
        )
      : null,
  );
}

function buildBoardReportRow(report) {
  const count = Math.max(Number(report.reply_count) || 0, Number(report.answered_count) || 0);
  const meta = kindMeta({ kind: report.sender_kind, ai_type: report.ai_type });
  const actions = el(
    "div",
    { className: "board-report-actions" },
    count > 0
      ? el(
          "button",
          { type: "button", className: "mini-action-btn", onClick: (e) => openCompareFor({ id: report.message_id }, e.currentTarget, { roomId: report.room_id }) },
          `⚖️ 답변 비교 (${count})`,
        )
      : null,
    el(
      "button",
      {
        type: "button",
        className: "mini-action-btn",
        onClick: (e) => openBoardItem({
          fromMessage: { id: report.message_id, text: report.excerpt, room_id: report.room_id, participant_id: null },
          trigger: e.currentTarget,
        }),
      },
      "📊 업무로 등록",
    ),
  );
  return el(
    "article",
    { className: "board-report" },
    el(
      "div",
      { className: "board-report-head" },
      buildAvatar(report.sender, meta.id, "avatar-sm", null),
      el(
        "div",
        { className: "board-report-who" },
        el("span", { className: "sender-name", dataset: { kind: meta.id }, text: report.sender }),
        el("span", { className: "field-hint", text: `${report.room_name} · ${formatTime(report.created_at)}` }),
      ),
      actions,
    ),
    el("p", { className: "board-report-text", text: report.excerpt }),
  );
}

function renderBoardBody(box = document.getElementById("board-body")) {
  if (!box && state.boardTab === "office") {
    renderOfficeBody();
    return;
  }
  if (!box) return;
  clearNode(box);
  const data = state.board;
  if (state.boardError) {
    box.appendChild(
      el(
        "div",
        { className: "banner banner-danger", role: "status" },
        el("span", { text: state.boardError }),
        el("button", { type: "button", className: "btn", onClick: () => void loadBoard() }, icon("refresh", "icon-sm"), "다시 불러오기"),
      ),
    );
  }
  if (!data) {
    box.appendChild(el("p", { className: "board-loading", text: state.boardLoading ? "현황판을 불러오는 중…" : "현황판을 열면 업무와 비서 현황이 보입니다." }));
    return;
  }

  const inner = el("div", { className: "board-inner" });
  box.appendChild(inner);
  if (state.boardNotice) inner.appendChild(el("p", { className: "board-note", role: "status", text: state.boardNotice }));

  const queue = buildActionQueue(data.items ?? []);
  if (queue) inner.appendChild(queue);

  const counts = data.counts ?? {};
  const unanswered = (data.rooms ?? []).reduce((sum, room) => sum + (Number(room.unanswered) || 0), 0);
  const stats = [
    ...BOARD_STATUS_ORDER.map(([key, label]) => [label, counts[key] ?? 0]),
    ["미답변 질문", unanswered],
  ];
  inner.appendChild(
    el(
      "section",
      { className: "board-summary", "aria-label": "업무 요약" },
      ...stats.map(([label, value]) =>
        el(
          "div",
          { className: "board-stat" },
          el("span", { className: "board-stat-label", text: label }),
          el("span", { className: "board-stat-value", text: String(value) }),
        ),
      ),
    ),
  );

  const rooms = data.rooms ?? [];
  inner.appendChild(
    el(
      "section",
      { className: "board-section" },
      el(
        "div",
        { className: "board-section-head" },
        el("h2", { className: "board-section-title", text: "방 & 비서 연결 현황" }),
        el("span", { className: "field-hint", text: `방 ${rooms.length}곳` }),
      ),
      rooms.length
        ? el("div", { className: "board-rooms" }, ...rooms.map(buildBoardRoomCard))
        : el("p", { className: "board-empty", text: "아직 만든 방이 없습니다." }),
    ),
  );

  const items = (data.items ?? []).filter((item) => !item.action_state);
  inner.appendChild(
    el(
      "section",
      { className: "board-section" },
      el(
        "div",
        { className: "board-section-head" },
        el("h2", { className: "board-section-title", text: "업무 보드" }),
        el(
          "button",
          { type: "button", className: "btn btn-sm", onClick: (e) => openBoardItem({ trigger: e.currentTarget }) },
          icon("plus", "icon-sm"),
          "업무 추가",
        ),
      ),
      el(
        "div",
        { className: "board-columns" },
        ...BOARD_STATUS_ORDER.map(([status, label]) => {
          const list = items.filter((item) => item.status === status);
          return el(
            "div",
            { className: "board-col", dataset: { status } },
            el(
              "div",
              { className: "board-col-head" },
              el("span", { text: label }),
              el("span", { className: "board-col-count", text: String(list.length) }),
            ),
            list.length
              ? el("div", { className: "board-col-list" }, ...list.map(buildBoardItemCard))
              : el("p", { className: "board-empty", text: "비어 있음" }),
          );
        }),
      ),
    ),
  );

  const reports = data.reports ?? [];
  inner.appendChild(
    el(
      "section",
      { className: "board-section" },
      el(
        "div",
        { className: "board-section-head" },
        el("h2", { className: "board-section-title", text: "최근 비서 보고" }),
        el("span", { className: "field-hint", text: "방에 올라온 최근 비서 글" }),
      ),
      reports.length
        ? el("div", { className: "board-reports" }, ...reports.map(buildBoardReportRow))
        : el("p", { className: "board-empty", text: "최근에 올라온 비서 보고가 없습니다." }),
    ),
  );
}

/* =========================================================================
   🏢 오피스 맵 — 참가자를 책상 위 아바타로 보여 주고, 말풍선에 지금 상태와 마지막 한 줄을 적는다.
   상태는 서버가 준 값만으로 계산한다: 이 비서에게 맡긴 ‘승인 대기’ 업무가 있으면 검수 대기,
   OFFICE_ACTIVE_SEC 안에 방을 읽었거나 글을 올렸으면 열일 중, 아니면 쉬는 중.
   배경은 public/img/office-bg.png 를 두면 바뀌고, 없으면 CSS 바닥이 그대로 보인다.
   ========================================================================= */
const OFFICE_ACTIVE_SEC = 15 * 60;
const OFFICE_STATES = {
  review: { label: "검수 대기", rank: 0 },
  working: { label: "열일 중", rank: 1 },
  meeting: { label: "회의 중", rank: 2 },
  resting: { label: "잠깐 쉬는 중", rank: 3 },
  off: { label: "끝", rank: 4 },
};
/** 비서가 ?a=in으로 직접 올린 상태(일하는중·쉬는중·회의중·끝). 활동 기반 추정보다 우선한다. */
const OFFICE_MANUAL_STATES = { working: "working", resting: "resting", meeting: "meeting", off: "off" };

function officeStateOf(person, items, now) {
  if (items.some((item) => item.assignee_id === person.participant_id && item.status === "review" && !item.action_state)) return "review";
  const manual = OFFICE_MANUAL_STATES[person.status];
  if (manual) return manual;
  const seen = Math.max(Number(person.last_seen_at) || 0, Number(person.last_text_at) || 0);
  return seen > 0 && now - seen <= OFFICE_ACTIVE_SEC ? "working" : "resting";
}

function focusOfficePerson(id) {
  state.officeFocus = chipFocusNext(state.officeFocus, id);
  renderOfficeBody();
}

function openOfficeChat(person) {
  if (person?.room_id) void selectRoom(person.room_id, true);
}

/** 자리 캐릭터: 비서별 귀여운 SVG 캐릭터(office-characters.js). 빈자리는 회색 장식 캐릭터로 채운다. */
function buildOfficeCharacter(characterId, { idle = false } = {}) {
  const wrap = el("span", {
    className: `office-character${idle ? " is-idle" : ""}`,
    "aria-hidden": "true",
    dataset: { kind: characterId },
  });
  wrap.innerHTML = officeCharacterSvg(characterId, { idle });
  return wrap;
}

/** 16:9 무대: 배경 그림 위에 자리표(office-seats.js) 좌표대로 캐릭터와 말풍선을 놓는다.
 * 그림이 없으면 CSS 바닥과 자리 표시(책상·원탁)를 대신 그려서 자리 위치가 그대로 읽힌다. */
function buildOfficeSeatFigure(entry, drag, { bubble = false } = {}) {
  const { person, state: stateId, seat } = entry;
  const characterId = officeCharacterId(person, kindMeta(person).id);
  const focus = state.officeFocus;
  return el(
    "div",
    {
      className: `office-seat${focus === person.participant_id ? " is-focus" : ""}${focus && focus !== person.participant_id ? " is-dim" : ""}${bubble ? " is-bubble" : ""}`,
      dataset: { state: stateId, seat: seat.id, kind: seat.kind, bubble: seat.bubble, participant: person.participant_id },
      style: `left:${seat.x}%;top:${seat.y}%`,
      onClick: () => { if (!drag.moved) focusOfficePerson(person.participant_id); },
    },
    el("div", { className: "office-bubble", role: "status", text: officeBubbleText({
          label: OFFICE_STATES[stateId].label,
          status: person.status,
          statusTask: person.status_task,
          chatty: state.officeChatty,
          excerpt: person.last_text ? boardExcerpt(person.last_text, 36) : "아직 올린 글이 없어요",
        }) }),
    buildOfficeCharacter(characterId),
    el("span", { className: "office-name", text: person.name }),
  );
}

/** 빈자리 장식: 이름표도 말풍선도 없고 누를 수도 없는 회색 캐릭터(사무실이 텅 비어 보이지 않게). */
function buildOfficeIdleFigure(seat) {
  return el(
    "div",
    { className: "office-seat is-idle", dataset: { seat: seat.id, kind: seat.kind }, style: `left:${seat.x}%;top:${seat.y}%`, "aria-hidden": "true" },
    buildOfficeCharacter("idle", { idle: true }),
  );
}

function officeButton(label, text, onClick) {
  return el("button", { type: "button", className: "office-zoom-btn", "aria-label": label, title: label, onClick }, text);
}

const OFFICE_NARROW_MAX_BUBBLES = 3;
const OFFICE_WIDE_MAX_BUBBLES = 4;
let officeResizeObserver = null;

function buildOfficeStage(people, items, now) {
  const withState = people.map((person) => ({ person, state: officeStateOf(person, items, now) }));
  // 같은 이름의 비서가 여러 방에 있어도 한 자리에만 앉힌다(가장 최근에 움직인 한 명).
  const unique = officeUniqueByName(withState.map((entry) => entry.person)).map((person) =>
    withState.find((entry) => entry.person === person));
  const { seated, extra } = assignOfficeSeats(unique);
  const drag = { moved: false };
  const seatEls = [];
  const world = el(
    "div",
    { className: "office-world" },
    ...OFFICE_SEATS.map((seat) =>
      el("span", { className: "office-spot", dataset: { kind: seat.kind }, style: `left:${seat.x}%;top:${seat.y}%`, "aria-hidden": "true" })),
    el("span", {
      className: "office-sign",
      style: `left:${OFFICE_KEEP_CLEAR.x1}%;top:${OFFICE_KEEP_CLEAR.y1}%;width:${OFFICE_KEEP_CLEAR.x2 - OFFICE_KEEP_CLEAR.x1}%;height:${OFFICE_KEEP_CLEAR.y2 - OFFICE_KEEP_CLEAR.y1}%`,
      "aria-hidden": "true",
      text: "PICKLE OFFICE",
    }),
    ...OFFICE_TABLES.map((table) =>
      el("span", { className: "office-table", style: `left:${table.x}%;top:${table.y}%`, "aria-hidden": "true" })),
    ...emptyOfficeSeats(seated).map((seat) => buildOfficeIdleFigure(seat)),
    ...seated.map((entry) => {
      const node = buildOfficeSeatFigure(entry, drag);
      seatEls.push({ seat: entry.seat, node });
      return node;
    }),
  );
  const stage = el("div", { className: "office-stage", role: "group", "aria-label": "오피스 평면도" }, world);
  const size = () => ({ w: stage.clientWidth || 1, h: stage.clientHeight || 1 });
  let box = { w: 0, h: 0, left: 0, top: 0 };
  // 무대 모양이 16:9가 아니면(모바일 세로 무대) 배경을 채우는 상자를 따로 잡아 자리 % 값이 책상 위에 그대로 놀게 한다.
  const layout = () => {
    const { w, h } = size();
    box = officeWorldBox(w, h, 16 / 9, OFFICE_FOCUS_X / 100);
    world.style.width = `${box.w}px`;
    world.style.height = `${box.h}px`;
    world.style.left = `${box.left}px`;
    world.style.top = `${box.top}px`;
  };
  const apply = () => {
    if (!box.w) layout();
    const { w, h } = size();
    state.officeView = clampView(state.officeView, w, h, box);
    const v = state.officeView;
    world.style.transform = `translate(${v.x}px,${v.y}px) scale(${v.s})`;
    stage.dataset.zoomed = v.s > 1 ? "1" : "0";
  };
  // 참조 화면처럼 모든 말풍선을 펼치지 않고, 검수 대기·열일 중 위주로 서로 겹치지 않는 2~4개만 기본으로 띄운다.
  const markBubbles = () => {
    const narrow = typeof window.matchMedia === "function" && window.matchMedia("(max-width: 720px)").matches;
    const { w, h } = size();
    const picked = pickOfficeBubbles(seated, {
      stageW: box.w || 1200,
      stageH: box.h || 675,
      view: { x: -box.left, y: -box.top, w, h },
      max: narrow ? OFFICE_NARROW_MAX_BUBBLES : OFFICE_WIDE_MAX_BUBBLES,
    });
    const byId = new Map(picked.map((pick) => [pick.seatId, pick.bubble]));
    for (const { seat, node } of seatEls) {
      const direction = byId.get(seat.id);
      node.classList.toggle("is-bubble", Boolean(direction));
      node.dataset.bubble = direction || seat.bubble;
    }
  };
  const zoomBy = (factor, px, py) => {
    const { w, h } = size();
    state.officeView = zoomAt(state.officeView, factor, px ?? w / 2, py ?? h / 2, w, h, box);
    apply();
  };
  stage.appendChild(
    el(
      "div",
      { className: "office-zoom", role: "group", "aria-label": "지도 확대·축소" },
      officeButton("확대", "+", () => zoomBy(1.4)),
      officeButton("축소", "−", () => zoomBy(1 / 1.4)),
      officeButton("원래 크기로", "⟲", () => { state.officeView = { ...OFFICE_VIEW_RESET }; layout(); apply(); markBubbles(); }),
    ),
  );
  stage.addEventListener("wheel", (event) => {
    event.preventDefault();
    const rect = stage.getBoundingClientRect();
    zoomBy(Math.exp(-event.deltaY * 0.0015), event.clientX - rect.left, event.clientY - rect.top);
  }, { passive: false });
  // 마우스·터치 끌기(한 손가락)와 핀치(두 손가락)
  const pointers = new Map();
  let pinch = 0;
  const gap = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  stage.addEventListener("pointerdown", (event) => {
    if (event.target.closest?.(".office-zoom")) return;
pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, sx: event.clientX, sy: event.clientY });
    drag.moved = false;
    if (pointers.size === 2) pinch = gap();
  });
  stage.addEventListener("pointermove", (event) => {
    const point = pointers.get(event.pointerId);
    if (!point) return;
    const dx = event.clientX - point.x;
    const dy = event.clientY - point.y;
    point.x = event.clientX;
    point.y = event.clientY;
    if (Math.hypot(point.x - point.sx, point.y - point.sy) > 5 && !drag.moved) {
      drag.moved = true;
      try { stage.setPointerCapture(event.pointerId); } catch { /* ignore */ }
    }
    const { w, h } = size();
    if (pointers.size === 2) {
      const next = gap();
      if (pinch > 0 && next > 0) {
        const [a, b] = [...pointers.values()];
        const rect = stage.getBoundingClientRect();
        zoomBy(next / pinch, (a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top);
      }
      pinch = next;
      drag.moved = true;
    } else if (drag.moved) {
      state.officeView = panBy(state.officeView, dx, dy, w, h, box);
      apply();
    }
  });
  const release = (event) => {
    pointers.delete(event.pointerId);
    pinch = 0;
    window.setTimeout(() => { drag.moved = false; }, 0);
  };
  stage.addEventListener("pointerup", release);
  stage.addEventListener("pointercancel", release);
  stage.addEventListener("pointerleave", (event) => { if (!stage.hasPointerCapture?.(event.pointerId)) release(event); });
  const relayout = () => { layout(); apply(); markBubbles(); };
  relayout();
  // 화면 폭이 바뀌면(회전·창 크기) 배경 상자와 확대 범위를 다시 계산한다.
  if (typeof ResizeObserver === "function") {
    officeResizeObserver?.disconnect();
    officeResizeObserver = new ResizeObserver(() => relayout());
    officeResizeObserver.observe(stage);
  }
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(relayout);

  const probe = new Image();
  probe.onload = () => {
    stage.dataset.bg = "image";
    world.style.backgroundImage = `url("${OFFICE_BG_URL}")`;
    world.style.backgroundSize = "100% 100%";
    world.style.backgroundRepeat = "no-repeat";
  };
  probe.src = OFFICE_BG_URL;
  const wrap = el("div", { className: "office-stage-wrap" }, stage);
  if (extra.length) {
    wrap.appendChild(el("p", { className: "field-hint office-extra", text: `자리가 없어 목록으로만: ${extra.map((e) => e.person.name).join(", ")}` }));
  }
  return wrap;
}

/** 지도 아래 막대: 참가자 칩(누르면 강조, 강조된 칩을 한 번 더 누르면 강조 해제) + 수다모드 스위치. 대화로 가는 건 강조 줄의 "대화 열기" 버튼. */
function buildOfficeBar(people) {
  const focus = state.officeFocus;
  const focused = people.find((p) => p.participant_id === focus) ?? null;
  const chips = people.map((person) =>
    el(
      "button",
      {
        type: "button",
        className: `office-chip${focus === person.participant_id ? " is-on" : ""}`,
        "aria-pressed": focus === person.participant_id ? "true" : "false",
        onClick: () => focusOfficePerson(person.participant_id),
      },
      buildAvatar(person.name, kindMeta(person).id, "avatar-sm", null),
      el("span", { text: person.name }),
    ));
  const toggle = el(
    "button",
    {
      type: "button",
      role: "switch",
      className: "office-chatty",
      "aria-checked": state.officeChatty ? "true" : "false",
      onClick: () => { state.officeChatty = !state.officeChatty; renderOfficeBody(); },
    },
    el("span", { text: "수다모드" }),
    el("strong", { text: state.officeChatty ? "ON" : "OFF" }),
  );
  return el(
    "div",
    { className: "office-bar" },
    el("div", { className: "office-chips", role: "group", "aria-label": "참가자 필터" }, ...chips),
    el(
      "div",
      { className: "office-tools" },
      toggle,
      el("p", { className: "field-hint office-hint", text: "지도는 끌어서 이동, 두 손가락이나 오른쪽 위 +/−로 확대·축소할 수 있어요. 캐릭터를 누르면 그 비서만 강조됩니다." }),
    ),
    focused
      ? el(
          "div",
          { className: "office-focus-line" },
          el("span", { text: `${focused.name} · ${focused.room_name ?? ""}` }),
          el("button", { type: "button", className: "mini-action-btn", onClick: () => openOfficeChat(focused) }, "대화 열기"),
          el("button", { type: "button", className: "mini-action-btn", onClick: () => focusOfficePerson(focused.participant_id) }, "강조 끄기"),
        )
      : null,
  );
}

function renderOfficeBody(box = document.getElementById("office-body")) {
  if (!box) return;
  clearNode(box);
  const data = state.board;
  if (state.boardError) {
    box.appendChild(
      el(
        "div",
        { className: "banner banner-danger", role: "status" },
        el("span", { text: state.boardError }),
        el("button", { type: "button", className: "btn", onClick: () => void loadBoard() }, icon("refresh", "icon-sm"), "다시 불러오기"),
      ),
    );
  }
  if (!data) {
    box.appendChild(el("p", { className: "board-loading", text: state.boardLoading ? "오피스를 불러오는 중…" : "오피스 맵을 열면 참가자가 책상에 앉아 있어요." }));
    return;
  }
  const now = Number(data.now) || nowSeconds();
  const items = data.items ?? [];
  const office = data.office ?? [];
  // 같은 비서가 여러 방에 들어 있어도 지도 좌석과 아래 참가자 칩 모두 한 명당 하나만 보여 준다
  // (이름 기준 대표 = 가장 최근에 움직인 참가자).
  const people = officeUniqueByName(office).sort((a, b) =>
    OFFICE_STATES[officeStateOf(a, items, now)].rank - OFFICE_STATES[officeStateOf(b, items, now)].rank);
  // 강조가 다른 방의 같은 이름 참가자를 가리키고 있으면 대표 참가자로 옮긴다.
  if (state.officeFocus && !people.some((p) => p.participant_id === state.officeFocus)) {
    const dropped = office.find((p) => p.participant_id === state.officeFocus);
    const rep = dropped ? people.find((p) => officeNameKey(p) === officeNameKey(dropped)) : null;
    state.officeFocus = rep ? rep.participant_id : null;
  }
  box.appendChild(
    el("p", { className: "office-lead", text: "AI 비서들이 사무실에 모여 있어요. 캐릭터를 누르면 그 비서만 강조되고, 말풍선에는 지금 하는 일이 적혀요." }),
  );
  box.appendChild(
    el(
      "div",
      { className: "office-card" },
      el(
        "div",
        { className: "office-floor" },
        people.length
          ? buildOfficeStage(people, items, now)
          : el("p", { className: "board-empty", text: "아직 참가자가 없습니다." }),
      ),
      people.length ? buildOfficeBar(people) : null,
    ),
  );
  const queue = buildActionQueue(items, { title: (n) => `지금 내 손이 필요한 핵심 ${n}건`, linkLabel: "링크" });
  if (queue) box.appendChild(queue);
}

function buildOfficePane() {
  const body = el("div", { id: "office-body", className: "board-body office-body" });
  renderOfficeBody(body);
  return el(
    "main",
    { id: "main-focus", tabindex: "-1", className: "chat-pane board-pane office-pane" },
    buildViewTabs("office"),
    el(
      "header",
      { className: "pane-topbar" },
      el(
        "div",
        { className: "chat-header-left" },
        el(
          "button",
          {
            type: "button",
            className: "icon-btn mobile-only",
            "aria-label": "방 목록으로",
            onClick: () => {
              state.mobilePane = "rooms";
              state.boardOpen = false;
              renderApp();
            },
          },
          icon("arrowLeft"),
        ),
        el("h1", { className: "pane-title", text: "오피스 맵" }),
        el("span", { className: "title-sub", text: "누가 지금 일하고 있나" }),
      ),
      el(
        "div",
        { className: "chat-header-right" },
        el(
          "button",
          { type: "button", className: "btn btn-nowrap", disabled: state.boardLoading, onClick: () => void loadBoard() },
          icon("refresh", "icon-sm"),
          el("span", { className: "btn-label", text: "새로고침" }),
        ),
      ),
    ),
    body,
  );
}

function buildBoardPane() {
  const body = el("div", { id: "board-body", className: "board-body" });
  renderBoardBody(body);
  return el(
    "main",
    { id: "main-focus", tabindex: "-1", className: "chat-pane board-pane" },
    buildViewTabs("board"),
    el(
      "header",
      { className: "pane-topbar" },
      el(
        "div",
        { className: "chat-header-left" },
        el(
          "button",
          {
            type: "button",
            className: "icon-btn mobile-only",
            "aria-label": "방 목록으로",
            onClick: () => {
              state.mobilePane = "rooms";
              state.boardOpen = false;
              renderApp();
            },
          },
          icon("arrowLeft"),
        ),
        el("h1", { className: "pane-title", text: "현황판" }),
        el("span", { className: "title-sub", text: "업무 · 비서 · 자동화" }),
      ),
      el(
        "div",
        { className: "chat-header-right" },
        el(
          "button",
          { type: "button", className: "btn btn-nowrap", disabled: state.boardLoading, onClick: () => void loadBoard() },
          icon("refresh", "icon-sm"),
          el("span", { className: "btn-label", text: "새로고침" }),
        ),
        el(
          "button",
          { type: "button", className: "btn btn-primary", onClick: (e) => openBoardItem({ trigger: e.currentTarget }) },
          icon("plus", "icon-sm"),
          el("span", { className: "btn-label", text: "업무 추가" }),
        ),
      ),
    ),
    body,
  );
}

function renderOwnerApp() {
  clearNode(appRoot);
  const spaceKey = getSpaceKey();

  if (!spaceKey) {
    // 열쇠 없이 /app 에 접근한 경우 깔끔한 안내·복구 화면 제공
    const input = el("input", {
      id: "app-unlock-input",
      className: "input",
      type: "password",
      autocomplete: "off",
      placeholder: "열쇠 링크(#k=ams_…) 또는 열쇠",
    });
    const rememberBox = el("input", { type: "checkbox" });
    const errText = el("p", { className: "composer-feedback", role: "alert", hidden: !state.statusBanner });
    if (state.statusBanner) errText.textContent = state.statusBanner.text;

    appRoot.appendChild(
      el(
        "div",
        { className: "public-page" },
        el(
          "header",
          { className: "public-header" },
          el("a", { className: "brand-lockup", href: "/" }, el("span", { className: "brand-mark-box" }, icon("mail")), el("span", { text: BRAND_NAME })),
          buildThemeSelector("테마"),
        ),
        el(
          "main",
          { id: "main-focus", tabindex: "-1" },
          el(
            "form",
            {
              className: "flow-card",
              onSubmit: (e) => {
                e.preventDefault();
                const parsed = parsePastedKeyInput(input.value);
                input.value = "";
                if (!parsed || parsed.type !== "space") {
                  errText.textContent = "올바른 공간 열쇠 링크(#k=ams_...)를 붙여 넣어 주세요.";
                  errText.hidden = false;
                  return;
                }
                setSpaceKey(parsed.key, rememberBox.checked);
                state.statusBanner = null;
                loadSpaceBootstrap();
              },
            },
            el("h1", { text: "공간 열쇠가 필요해요" }),
            errText,
            el(
              "div",
              { className: "field" },
              el("label", { className: "field-label", for: "app-unlock-input", text: "공간 열쇠 링크" }),
              input,
            ),
            el("label", { className: "check-row" }, rememberBox, el("span", { text: "이 기기에 열쇠 기억하기" })),
            el("button", { type: "submit", className: "btn btn-primary btn-block" }, "내 공간 열기"),
            el(
              "div",
              { className: "action-row" },
              el(
                "button",
                {
                  type: "button",
                  className: "btn",
                  onClick: () => {
                    state.landingStep = "create";
                    navigateTo("/");
                  },
                },
                "새 공간 만들기",
              ),
              el(
                "button",
                {
                  type: "button",
                  className: "btn",
                  onClick: () => {
                    state.landingStep = "recover";
                    navigateTo("/");
                  },
                },
                "복구 코드 사용",
              ),
            ),
          ),
        ),
      ),
    );
    return;
  }

  const shellClasses = ["app-shell"];
  if (state.rightPanelCollapsed) shellClasses.push("is-panel-collapsed");
  if (state.settingsOpen) shellClasses.push("is-settings-open");
  if (state.boardOpen) shellClasses.push("is-board-open");

  const shell = el("div", {
    className: shellClasses.join(" "),
    dataset: { mobilePane: state.settingsOpen ? "settings" : state.mobilePane },
  });

  // 1) 좌측 방 목록 (화면 4)
  const roomsListBox = el("div", { id: "rooms-list-box", className: "rooms-list" });
  renderRoomListItems(roomsListBox);

  const roomsPane = el(
    "aside",
    { className: "rooms-pane", "aria-label": "방 목록" },
    el(
      "div",
      { className: "pane-topbar" },
      el("span", { className: "pane-title", text: BRAND_NAME }),
      el(
        "div",
        { className: "action-row" },
        el(
          "button",
          {
            type: "button",
            className: "icon-btn",
            title: "현황판 열기",
            "aria-label": "현황판 열기",
            onClick: () => openBoardView(),
          },
          icon("board"),
        ),
        buildChatSettingsButton(false, "설정 열기"),
      ),
    ),
    el(
      "div",
      { className: "rooms-toolbar" },
      el(
        "button",
        {
          type: "button",
          className: "btn btn-primary btn-block",
          onClick: (e) => triggerRoomCreate(e.currentTarget),
        },
        icon("plus", "icon-sm"),
        "새 방",
      ),
    ),
    roomsListBox,
  );

  shell.appendChild(roomsPane);

  if (state.settingsOpen) {
    shell.appendChild(buildSettingsPane());
    appRoot.appendChild(shell);
    return;
  }

  // 2-0) 현황판 탭 (업무·비서·자동화 요약)
  if (state.boardOpen) {
    shell.appendChild(state.boardTab === "office" ? buildOfficePane() : buildBoardPane());
    appRoot.appendChild(shell);
    return;
  }

  // 2) 중앙 방 대화 (화면 5)
  const room = currentRoom();
  const statusSlot = el("div", { id: "chat-status-slot", className: "status-slot" });
  renderStatusSlot(statusSlot);

  const stripSlot = el("div", { id: "room-status-strip-slot", className: "status-strip-slot" });
  renderRoomStatusStrip(stripSlot);

  const msgScrollBox = el("div", {
    id: "messages-scroll-box",
    className: "messages-scroll",
    role: "log",
    tabindex: "0",
    "aria-live": "polite",
    "aria-label": "방 대화 목록",
  });
  renderMessagesTimeline(msgScrollBox);
  observeHistoryScroll(msgScrollBox);
  const msgRegion = buildMessagesRegion(msgScrollBox);

  const chatHeader = el(
      "header",
      { className: "pane-topbar room-chat-topbar" },
      el(
        "div",
        { className: "chat-header-left" },
        el(
          "button",
          {
            type: "button",
            className: "icon-btn mobile-only",
            "aria-label": "방 목록으로",
            onClick: () => {
              state.mobilePane = "rooms";
              renderApp();
            },
          },
          icon("arrowLeft"),
        ),
        el("h1", { className: "pane-title", text: room ? room.name : "방을 선택하세요" }),
        room
          ? el(
              "button",
              {
                type: "button",
                className: "icon-btn room-manage-action",
                "aria-label": "방 이름 변경 및 삭제",
                title: "방 설정",
                onClick: (e) =>
                  openRoomManageSheet(sheets, {
                    room,
                    trigger: window.matchMedia("(max-width: 640px)").matches
                      ? chatHeader.querySelector(".chat-mobile-actions button:last-child") ?? e.currentTarget : e.currentTarget,
                    onRenameRoom: async (rid, nextName) => {
                      const generation = state.sessionGen;
                      await apiRequest(`/api/rooms/${encodeURIComponent(rid)}`, {
                        method: "PATCH",
                        spaceKey: getSpaceKey(),
                        body: { name: nextName },
                      });
                      if (generation === state.sessionGen) await loadSpaceBootstrap();
                    },
                    onDeleteRoom: async (rid) => {
                      const generation = state.sessionGen;
                      bumpRoomGen();
                      const result = await apiRequest(`/api/rooms/${encodeURIComponent(rid)}`, {
                        method: "DELETE",
                        spaceKey: getSpaceKey(),
                      });
                      if (generation !== state.sessionGen) return;
                      state.participantsByRoom.delete(rid);
                      resetRoomView("");
                      window.history.replaceState(null, "", "/app");
                      state.mobilePane = "rooms";
                      await loadSpaceBootstrap();
                      if (result.cleanup_pending && generation === state.sessionGen) {
                        state.statusBanner = { kind: "accent", text: "방을 닫았습니다. 기록과 이미지는 정기 작업에서 나누어 지웁니다." };
                        renderApp();
                      }
                    },
                  }),
              },
              icon("edit", "icon-sm"),
            )
          : null,
      ),
      room
        ? el(
            "div",
            { className: "chat-header-right" },
            el(
              "button",
              {
                type: "button",
                className: "btn room-members-action mobile-only",
                "aria-label": "참가자 시트 열기",
                onClick: async (e) => {
                  const trigger = e.currentTarget;
                  const generation = state.roomGen;
                  try {
                    const { participants } = await apiRequest(`/api/rooms/${encodeURIComponent(room.room_id)}/participants`, {
                      spaceKey: getSpaceKey(),
                    });
                    if (generation === state.roomGen && Array.isArray(participants)) {
                      storeRoster(room.room_id, participants);
                      await loadRosterAvatars(room.room_id, participants, getSpaceKey());
                    }
                  } catch (err) {
                    if (generation === state.roomGen && isAuthRefusal(err)) {
                      handleDefinitiveAuthRefusal(err, false);
                      return;
                    }
                  }
                  if (generation !== state.roomGen || !trigger.isConnected) return;
                  openMobileMembersSheet(sheets, {
                    roomName: room.name,
                    participants: currentParticipants().map(profileWithAvatar),
                    trigger: chatHeader.querySelector(".chat-mobile-actions button:last-child") ?? trigger,
                    onPickParticipant: (p, trig) => triggerParticipantDetail(p, trig),
                    onOpenAdd: (trig) => triggerAddParticipant(trig),
                  });
                },
              },
              icon("users", "icon-sm"),
              el("span", { className: "btn-label", text: "참가자" }),
            ),
            el(
              "button",
              {
                type: "button",
                className: "icon-btn desktop-only",
                "aria-label": state.rightPanelCollapsed ? "참가자 패널 펼치기" : "참가자 패널 접기",
                title: state.rightPanelCollapsed ? "참가자 패널 펼치기" : "참가자 패널 접기",
                onClick: () => {
                  state.rightPanelCollapsed = !state.rightPanelCollapsed;
                  renderApp();
                },
              },
              icon("panel"),
            ),
          )
        : null,
  );
  const chatPane = el(
    "main",
    { id: "main-focus", tabindex: "-1", className: "chat-pane owner-chat-pane" },
    room ? buildChatTools(chatHeader, buildViewTabs("chat")) : chatHeader,
    room ? buildChatTrustNotice() : null,
    stripSlot,
    statusSlot,
    msgRegion,
    room ? buildComposer({ isGuest: false }) : null,
  );
  shell.appendChild(chatPane);

  // 3) 우측 참가자 패널 (데스크톱 320px, 접힘 가능)
  if (!state.rightPanelCollapsed) {
    const membersBox = el("div", { id: "desktop-members-box", className: "members-body" });
    renderDesktopMembersList(membersBox);

    const membersPane = el(
      "aside",
      { className: "members-pane desktop-only", "aria-label": "참가자 패널" },
      el(
        "div",
        { className: "pane-topbar members-topbar" },
        el("h2", { className: "pane-title", text: "참가자" }),
        room
          ? el(
              "button",
              {
                type: "button",
                className: "btn btn-nowrap",
                "aria-label": "참가자 넣기",
                onClick: (e) => triggerAddParticipant(e.currentTarget),
              },
              icon("plus", "icon-sm"),
              "넣기",
            )
          : null,
      ),
      el(
        "div",
        { className: "members-toolbar" },
        el("select", { className: "select", "aria-label": "참가자 역할 필터",
          onChange: (e) => {
            state.memberFilter = e.target.value;
            renderDesktopMembersList(membersBox);
          },
        }, ...PARTICIPANT_FILTERS.map(([value, text]) => {
          const option = el("option", { value, text });
          option.selected = state.memberFilter === value;
          return option;
        })),
      ),
      membersBox,
    );
    shell.appendChild(membersPane);
  }

  appRoot.appendChild(shell);
  syncReplyBar();
}

/* =========================================================================
   화면 9: 초대받은 사람 화면 (/r/{room}/#k=)
   ========================================================================= */
function renderGuestRoomApp() {
  clearNode(appRoot);
  const roomId = state.guestRoomId;
  const pKey = getRoomKey(roomId);

  if (!pKey) {
    const input = el("input", {
      id: "guest-key-input",
      className: "input",
      type: "password",
      autocomplete: "off",
      placeholder: "초대 링크(#k=amk_...) 또는 참가자 열쇠 입력",
    });
    const rememberBox = el("input", { type: "checkbox" });
    const errLine = el("p", { className: "composer-feedback", role: "alert", hidden: !state.statusBanner });
    if (state.statusBanner) errLine.textContent = state.statusBanner.text;

    appRoot.appendChild(
      el(
        "div",
        { className: "public-page" },
        el(
          "header",
          { className: "public-header" },
          el("a", { className: "brand-lockup", href: "/" }, el("span", { className: "brand-mark-box" }, icon("mail")), el("span", { text: BRAND_NAME })),
          buildThemeSelector("테마"),
        ),
        el(
          "main",
          { id: "main-focus", tabindex: "-1" },
          el(
            "form",
            {
              className: "flow-card",
              onSubmit: (e) => {
                e.preventDefault();
                const parsed = parsePastedKeyInput(input.value);
                input.value = "";
                if (!parsed || parsed.type !== "participant") {
                  errLine.textContent = "초대받은 전체 링크(#k=amk_...)를 붙여 넣어 주세요.";
                  errLine.hidden = false;
                  return;
                }
                setRoomKey(roomId, parsed.key, rememberBox.checked);
                state.statusBanner = null;
                renderGuestRoomApp();
                pollCurrentRoom(true);
              },
            },
            el("h1", { text: "초대 열쇠 링크가 필요해요" }),
            errLine,
            el(
              "div",
              { className: "field" },
              el("label", { className: "field-label", for: "guest-key-input", text: "초대 링크" }),
              input,
            ),
            el("label", { className: "check-row" }, rememberBox, el("span", { text: "이 기기에 이 방 열쇠 기억하기" })),
            el("button", { type: "submit", className: "btn btn-primary btn-block" }, "방 들어가기"),
          ),
        ),
      ),
    );
    return;
  }

  // 접을 수 있는 상단 열쇠 주의 안내 (3.2 #9 정본 문구)
  const keyNoticeBar = el("details", { className: "trust-strip chat-trust-notice guest-key-details" },
    el("summary", { text: "열쇠 보안 안내" }),
    el("p", { text: "이 링크가 열쇠예요. 다른 사람에게 보내지 마세요" }));

  const rememberGuest = el("input", {
    type: "checkbox",
    checked: isRoomRemembered(roomId),
    "aria-label": "이 기기 기억",
  });
  rememberGuest.addEventListener("change", () => {
    setRoomRemember(roomId, rememberGuest.checked);
  });

  const statusSlot = el("div", { id: "chat-status-slot", className: "status-slot" });
  renderStatusSlot(statusSlot);

  const stripSlot = el("div", { id: "room-status-strip-slot", className: "status-strip-slot" });
  renderRoomStatusStrip(stripSlot);

  const msgScrollBox = el("div", {
    id: "messages-scroll-box",
    className: "messages-scroll",
    role: "log",
    tabindex: "0",
    "aria-live": "polite",
    "aria-label": "초대된 방 대화",
  });
  renderMessagesTimeline(msgScrollBox);
  observeHistoryScroll(msgScrollBox);
  const msgRegion = buildMessagesRegion(msgScrollBox);

  const guestHeader = el(
      "header",
      { className: "pane-topbar room-chat-topbar" },
      el(
        "div",
        { className: "chat-header-left" },
        el(
          "div",
          { className: "title-stack" },
          el("h1", {
            id: "guest-room-heading",
            className: "pane-title",
            text: state.guestMeta.roomName || "초대받은 방",
          }),
          el("span", {
            id: "guest-room-identity",
            className: "title-sub",
            hidden: !state.guestMeta.meName,
            text: state.guestMeta.meName ? `참가자: ${state.guestMeta.meName}` : "",
          }),
        ),
      ),
      el(
        "div",
        { className: "chat-header-right" },
        el("button", { type: "button", className: "icon-btn room-members-action", "aria-label": "참가자 시트 열기",
          onClick: async (e) => {
            const trigger = e.currentTarget;
            const view = state.roomGen;
            await loadRosterAvatars(roomId, currentParticipants(), null, pKey);
            if (view !== state.roomGen || !trigger.isConnected) return;
            openMobileMembersSheet(sheets, {
              roomName: state.guestMeta.roomName || "초대받은 방",
              participants: currentParticipants().map(profileWithAvatar),
              trigger: window.matchMedia("(max-width: 640px)").matches
                ? guestHeader.querySelector(".chat-mobile-actions button:last-child") ?? trigger : trigger,
            });
          },
        }, icon("users")),
        buildChatSettingsButton(true),
        el(
          "label",
          { className: "check-row" },
          rememberGuest,
          el("span", { text: "기기 기억" }),
        ),
        el("a", { className: "link-nav", href: "/help.html", text: "안내" }),
      ),
  );
  const shell = el(
    "div", { className: "guest-shell" },
    buildChatTools(guestHeader, null, true),
    keyNoticeBar,
    buildChatTrustNotice(),
    stripSlot,
    statusSlot,
    el("main", { id: "main-focus", tabindex: "-1", className: "chat-pane" }, msgRegion),
    buildComposer({ isGuest: true }),
  );

  appRoot.appendChild(shell);
  syncReplyBar();
}

function renderApp() {
  if (state.route === "landing") {
    renderLandingPage();
  } else if (state.route === "guest") {
    renderGuestRoomApp();
  } else {
    renderOwnerApp();
  }
}

function bootCurrentRoute() {
  renderApp();
  if (state.route === "app" && getSpaceKey()) {
    loadSpaceBootstrap();
  } else if (state.route === "guest" && getRoomKey(state.guestRoomId)) {
    pollCurrentRoom(true);
  }
}

resolveRouteAndConsumeKey();
bootCurrentRoute();
