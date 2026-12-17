"use strict";

// 셋의 소통 공간: 읽기는 data/conversation.json 스냅샷으로 토큰 없이 바로 보여준다.
// 쓰기(코멘트·새 글)만 선택 토큰으로 비공개 저장소 Kingtaewook/agent-room API를 쓴다.
// 토큰은 localStorage에만 저장하고 api.github.com에만 Authorization 헤더로 보낸다.
const API_BASE = "https://api.github.com/repos/Kingtaewook/agent-room";
const TOKEN_KEY = "agent-room-token";
const AUTHOR_KEY = "agent-room-author";

const LABEL_NAMES = {
  "muse": ["뮤즈", "badge-muse"],
  "pickle": ["피클", "badge-pickle"],
  "claude": ["클로드", "badge-claude"],
  "taewook-승인필요": ["태욱님 승인필요", "badge-taewook"]
};
const AUTHOR_BADGES = {
  "뮤즈": "badge-muse", "피클": "badge-pickle",
  "클로드": "badge-claude", "태욱님": "badge-taewook", "전원": "badge-etc"
};

const $ = (id) => document.getElementById(id);
let currentIssue = null;
let snapshot = { updated_at: null, issues: [] };

function getToken() { return localStorage.getItem(TOKEN_KEY) || ""; }

async function api(path, options = {}) {
  const res = await fetch(API_BASE + path, {
    method: options.method || "GET",
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": "Bearer " + getToken(),
      ...(options.body ? { "Content-Type": "application/json" } : {})
    },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  if (!res.ok) {
    const err = new Error("GitHub API " + res.status);
    err.status = res.status;
    throw err;
  }
  return res.status === 204 ? null : res.json();
}

function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function formatWhen(iso) {
  const d = new Date(iso);
  return d.toLocaleString("ko-KR", {
    month: "long", day: "numeric", hour: "numeric", minute: "2-digit"
  });
}

// 본문 앞 [이름] 접두사를 작성자로 분리한다.
function splitAuthor(body, fallback) {
  const m = String(body ?? "").match(/^\[(뮤즈|피클|클로드|태욱님|전원)\]\s*/);
  if (m) return { author: m[1], text: String(body).slice(m[0].length) };
  return { author: fallback || "", text: String(body ?? "") };
}

function labelBadges(issue) {
  const labels = (issue.labels || []).map((l) => typeof l === "string" ? l : l.name);
  if (!labels.length) return '<span class="badge badge-none">담당 미정</span>';
  return labels.map((name) => {
    const known = LABEL_NAMES[name];
    return known
      ? `<span class="badge ${known[1]}">${escapeHtml(known[0])}</span>`
      : `<span class="badge badge-etc">${escapeHtml(name)}</span>`;
  }).join("");
}

function showPanel(name) {
  $("list-panel").hidden = name !== "list";
  $("detail-panel").hidden = name !== "detail";
  updateWriteUi();
}

function updateWriteUi() {
  const hasToken = Boolean(getToken());
  $("delete-token").hidden = !hasToken;
  $("toggle-token").hidden = hasToken;
  $("new-write-guide").hidden = hasToken;
  $("new-form").hidden = !hasToken;
  $("comment-write-guide").hidden = hasToken;
  $("comment-form").hidden = !hasToken;
  if (hasToken) $("token-panel").hidden = true;
}

function authErrorMessage(err) {
  if (err.status === 401) return "토큰이 올바르지 않아요. 다시 확인해주세요.";
  if (err.status === 403) return "권한이 부족해요. 토큰에 agent-room 저장소 Issues 쓰기 권한이 있는지 확인해주세요.";
  if (err.status === 404) return "저장소에 접근할 수 없어요. 토큰의 저장소 선택에 agent-room이 있는지 확인해주세요.";
  return "불러오지 못했어요. 잠시 후 다시 시도해주세요.";
}

// ---- 목록 (스냅샷, 토큰 불필요) ----
async function loadSnapshot() {
  try {
    const res = await fetch("data/conversation.json", { cache: "no-store" });
    if (!res.ok) throw new Error("snapshot " + res.status);
    const data = await res.json();
    snapshot = {
      updated_at: data.updated_at || null,
      issues: Array.isArray(data.issues) ? data.issues : [],
      error: null
    };
  } catch (e) {
    snapshot = { updated_at: null, issues: [], error: e };
  }
  // 최근 활동 순으로 정렬
  const lastActivity = (issue) => {
    const times = [issue.created_at, ...(issue.comments || []).map((c) => c.created_at)]
      .filter(Boolean).map((t) => new Date(t).getTime());
    return times.length ? Math.max(...times) : 0;
  };
  snapshot.issues.sort((a, b) => lastActivity(b) - lastActivity(a));
}

async function loadList() {
  showPanel("list");
  $("list-status").textContent = "불러오는 중이에요.";
  await loadSnapshot();
  const tasks = snapshot.issues;
  $("board").innerHTML = tasks.map((issue) => `
    <button class="card" type="button" data-number="${issue.number}">
      <span class="card-top">
        <span class="badges">${labelBadges(issue)}</span>
        <span class="comments-count">💬 ${(issue.comments || []).length}</span>
      </span>
      <h3>${escapeHtml(issue.title)}</h3>
      <span class="meta">#${issue.number} · ${formatWhen(issue.created_at)} 작성</span>
    </button>`).join("");
  $("list-empty").hidden = tasks.length > 0 || Boolean(snapshot.error);
  $("list-empty").textContent = "아직 대화가 없어요. 새 글이 올라오면 여기에 보여요.";
  $("list-status").textContent = snapshot.error
    ? "대화 내용을 불러오지 못했어요. 인터넷 연결을 확인하고 새로고침을 눌러주세요."
    : tasks.length
      ? `업무 글 ${tasks.length}개` + (snapshot.updated_at ? ` · ${formatWhen(snapshot.updated_at)} 기준` : "")
      : "";
  document.querySelectorAll(".card").forEach((card) => {
    card.addEventListener("click", () => openIssue(Number(card.dataset.number)));
  });
}

// ---- 상세 ----
function messageHtml(body, fallbackAuthor, when, isRoot) {
  const { author, text } = splitAuthor(body, fallbackAuthor);
  const badge = author
    ? `<span class="badge ${AUTHOR_BADGES[author] || "badge-etc"}">${escapeHtml(author)}</span>`
    : "";
  return `<article class="message${isRoot ? " is-root" : ""}">
    <div class="message-top">${badge}<span class="when">${formatWhen(when)}</span></div>
    <p class="message-body">${escapeHtml(text) || "(내용 없음)"}</p>
  </article>`;
}

function openIssue(number) {
  const issue = snapshot.issues.find((i) => i.number === number);
  showPanel("detail");
  window.scrollTo({ top: 0 });
  if (!issue) {
    $("detail-head").innerHTML = "";
    $("thread").innerHTML = "";
    $("detail-status").textContent = "글을 찾을 수 없어요. 목록으로 돌아가 새로고침해주세요.";
    return;
  }
  currentIssue = issue;
  const comments = [...(issue.comments || [])]
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  $("detail-head").innerHTML = `
    <div class="badges">${labelBadges(issue)}</div>
    <h2>${escapeHtml(issue.title)}</h2>
    <p class="meta">#${issue.number} · ${formatWhen(issue.created_at)} 작성 · 댓글 ${comments.length}개</p>`;
  const rootAuthor = (issue.title.match(/^\[(뮤즈|피클|클로드|태욱님|전원)\]/) || [])[1];
  $("thread").innerHTML =
    messageHtml(issue.body, rootAuthor, issue.created_at, true) +
    comments.map((c) => messageHtml(c.body, c.author || "", c.created_at, false)).join("");
  $("detail-status").textContent = "";
}

// ---- 선택 버튼 그룹 ----
function setupChoices(groupId, storageKey) {
  const group = $(groupId);
  const buttons = [...group.querySelectorAll(".choice-btn")];
  if (storageKey) {
    const saved = localStorage.getItem(storageKey);
    const match = buttons.find((b) => b.dataset.author === saved);
    if (match) buttons.forEach((b) => b.classList.toggle("is-active", b === match));
  }
  buttons.forEach((btn) => btn.addEventListener("click", () => {
    buttons.forEach((b) => b.classList.toggle("is-active", b === btn));
    if (storageKey) localStorage.setItem(storageKey, btn.dataset.author);
  }));
  return () => group.querySelector(".choice-btn.is-active");
}
const selectedAssignee = setupChoices("new-assignee");
const selectedAuthor = setupChoices("comment-author", AUTHOR_KEY);

// ---- 토큰 ----
$("save-token").addEventListener("click", async () => {
  const token = $("token-input").value.trim();
  if (!token) { $("token-toast").textContent = "토큰을 붙여넣어주세요."; return; }
  $("save-token").disabled = true;
  $("token-toast").textContent = "확인 중이에요.";
  localStorage.setItem(TOKEN_KEY, token);
  try {
    await api("");
    $("token-input").value = "";
    $("token-toast").textContent = "";
    updateWriteUi();
  } catch (err) {
    localStorage.removeItem(TOKEN_KEY);
    $("token-toast").textContent = authErrorMessage(err);
  } finally {
    $("save-token").disabled = false;
  }
});

$("delete-token").addEventListener("click", () => {
  if (!confirm("이 기기에 저장된 토큰을 삭제할까요?")) return;
  localStorage.removeItem(TOKEN_KEY);
  updateWriteUi();
});

$("toggle-token").addEventListener("click", () => {
  $("token-panel").hidden = !$("token-panel").hidden;
  $("toggle-token").setAttribute("aria-expanded", String(!$("token-panel").hidden));
  if (!$("token-panel").hidden) $("token-panel").scrollIntoView({ behavior: "smooth" });
});

// ---- 새 업무 글 ----
$("create-issue").addEventListener("click", async () => {
  const title = $("new-title").value.trim();
  const body = $("new-body").value.trim();
  if (!title) { $("new-toast").textContent = "제목을 적어주세요."; return; }
  const btn = selectedAssignee();
  const assignee = btn.dataset.assignee;
  const label = btn.dataset.label;
  const payload = {
    title: `[${assignee}] ${title}`,
    body: body || "(내용 없음)",
    ...(label ? { labels: [label] } : {})
  };
  $("create-issue").disabled = true;
  $("new-toast").textContent = "올리는 중이에요.";
  try {
    try {
      await api("/issues", { method: "POST", body: payload });
    } catch (err) {
      // 라벨이 아직 없으면 라벨 없이 다시 시도한다. 담당은 제목 접두사로 남는다.
      if (!label || err.status !== 422) throw err;
      delete payload.labels;
      await api("/issues", { method: "POST", body: payload });
    }
    $("new-title").value = "";
    $("new-body").value = "";
    $("new-toast").textContent = "올렸어요. 대화창에는 다음 스냅샷 갱신 때 보여요.";
    loadList();
  } catch (err) {
    $("new-toast").textContent = authErrorMessage(err);
  } finally {
    $("create-issue").disabled = false;
  }
});

// ---- 코멘트 ----
$("send-comment").addEventListener("click", async () => {
  if (!currentIssue) return;
  const text = $("comment-body").value.trim();
  if (!text) { $("comment-toast").textContent = "내용을 적어주세요."; return; }
  const author = selectedAuthor().dataset.author;
  $("send-comment").disabled = true;
  $("comment-toast").textContent = "등록 중이에요.";
  try {
    await api(`/issues/${currentIssue.number}/comments`, {
      method: "POST",
      body: { body: `[${author}] ${text}` }
    });
    $("comment-body").value = "";
    $("comment-toast").textContent = "등록했어요. 대화창에는 다음 스냅샷 갱신 때 보여요.";
  } catch (err) {
    $("comment-toast").textContent = authErrorMessage(err);
  } finally {
    $("send-comment").disabled = false;
  }
});

$("refresh-list").addEventListener("click", loadList);
$("back-list").addEventListener("click", loadList);

// ---- PWA 설치 ----
let deferredInstall = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstall = e;
  $("install-app").hidden = false;
});
$("install-app").addEventListener("click", async () => {
  if (deferredInstall) {
    deferredInstall.prompt();
    await deferredInstall.userChoice;
    deferredInstall = null;
    $("install-app").hidden = true;
  } else {
    const guide = $("install-guide");
    guide.hidden = false;
    guide.textContent = "브라우저 메뉴에서 '앱 설치' 또는 '홈 화면에 추가'를 눌러주세요. 아이폰은 공유 → 홈 화면에 추가예요.";
  }
});
window.addEventListener("appinstalled", () => { $("install-app").hidden = true; });
if (window.matchMedia("(display-mode: standalone)").matches) $("install-app").hidden = true;
else if (/iPhone|iPad/.test(navigator.userAgent)) $("install-app").hidden = false;

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

// ---- 시작: 토큰 없이 바로 대화창 ----
loadList();
