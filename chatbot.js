// ================================================================
//  WizKlub Chatbot — AI Frontend  (chatbot.js)
//  Context-aware · Session-persistent · Lead-scoring UI
// ================================================================

// In production, API is on the same server that serves the HTML.
// In dev, fall back to localhost:3000.
const API_BASE = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  ? 'http://localhost:3000'
  : window.location.origin;

// ── Session persistence (survives page refresh) ───────────────
let sessionId = sessionStorage.getItem('wk_sid') || newId();
sessionStorage.setItem('wk_sid', sessionId);

let isOpen = false;
let isBusy = false;
let leadData = {};
let leadScore = 0;
let leadCat = 'COOL 💧';
let chatStarted = false;
let scoreCardShown = false;
let demoCardShown = false;

function newId() {
  return 'wk-' + Date.now().toString(36) + Math.random().toString(36).slice(2);
}

// ── DOM helpers ──────────────────────────────────────────────
const $ = id => document.getElementById(id);
const $$ = sel => document.querySelector(sel);

// ── Open / Close ─────────────────────────────────────────────
function toggleChat() {
  isOpen = !isOpen;
  $('chatWindow').classList.toggle('open', isOpen);

  const badge = $('triggerBadge');
  if (badge) badge.style.display = isOpen ? 'none' : 'grid';

  if (isOpen && !chatStarted) {
    chatStarted = true;
    startConversation();
  }
  if (isOpen) {
    setTimeout(() => { const inp = $('userInput'); if (inp) inp.focus(); }, 400);
  }
}

// ── Start chat for a specific program or audience ─────────────
function startChat(context) {
  if (!isOpen) toggleChat();
  else if (!chatStarted) {
    chatStarted = true;
    startConversation(context);
  } else {
    const msgs = {
      robotics: "Tell me more about the Robotics & Coding program please",
      ypdp: "Tell me more about the YPDP Young Product Designer program",
      hots: "Tell me more about the HOTS Higher Order Thinking program",
      ai: "Tell me more about the AI Innovator program",
      parent: "I'm a parent looking for programs for my child",
      school: "I represent a school and want to explore partnerships",
    };
    if (msgs[context]) sendMessage(msgs[context]);
  }
}

// ── Reset conversation ────────────────────────────────────────
function resetChat() {
  sessionId = newId();
  sessionStorage.setItem('wk_sid', sessionId);
  leadData = {};
  leadScore = 0;
  leadCat = 'COOL 💧';
  chatStarted = true;
  scoreCardShown = false;
  demoCardShown = false;

  $('chatMessages').innerHTML = '';
  if ($('progressBar')) $('progressBar').style.width = '0%';
  clearQuickReplies();
  $('userInput').value = '';
  $('userInput').disabled = false;
  updateTrackerUI(0, 'COOL 💧', null);

  startConversation();
}

// ── Markdown renderer ─────────────────────────────────────────
function md(text) {
  return text
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    .replace(/`(.*?)`/g, '<code style="background:#F3F4F6;padding:.1em .35em;border-radius:4px;font-size:.85em">$1</code>')
    .replace(/\n/g, '<br/>');
}
function esc(t) {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ── Render a message ──────────────────────────────────────────
function addMsg(html, role = 'bot') {
  const wrap = $('chatMessages');
  const div = document.createElement('div');
  div.className = `msg ${role}`;

  if (role === 'bot') {
    div.innerHTML = `
      <div class="msg-avatar">🤖</div>
      <div><div class="msg-bubble">${md(html)}</div></div>`;
  } else {
    div.innerHTML = `<div class="msg-bubble">${esc(html)}</div>`;
  }

  wrap.appendChild(div);
  // First message → show from the TOP; subsequent → scroll to bottom
  if (wrap.children.length === 1) {
    wrap.scrollTop = 0;
  } else {
    wrap.scrollTop = wrap.scrollHeight;
  }
  return div;
}

// ── Typing indicator ──────────────────────────────────────────
function showTyping() {
  $('typingIndicator').classList.add('visible');
  const w = $('chatMessages');
  // Only scroll down if there are already messages — don't displace the top on first load
  if (w.children.length > 0) scrollBottom();
}
function hideTyping() { $('typingIndicator').classList.remove('visible'); }
function scrollBottom() { const w = $('chatMessages'); w.scrollTop = w.scrollHeight; }

// ── Quick replies ─────────────────────────────────────────────
function renderQuickReplies(replies = []) {
  const qr = $('quickReplies');
  qr.innerHTML = '';

  if (!replies || replies.length === 0) {
    qr.style.display = 'none';
    return;
  }
  qr.style.display = 'flex';

  replies.slice(0, 5).forEach(r => {
    const btn = document.createElement('button');
    btn.className = 'qr-btn';
    btn.textContent = r;
    btn.onclick = () => sendMessage(r);
    qr.appendChild(btn);
  });
}
function clearQuickReplies() {
  const qr = $('quickReplies');
  qr.innerHTML = '';
  qr.style.display = 'none';
}

// ── Progress bar ──────────────────────────────────────────────
function setProgress(pct) {
  const bar = $('progressBar');
  if (bar) bar.style.width = Math.min(98, pct) + '%';
}

// ── Lead Tracker mini-panel ───────────────────────────────────
function updateTrackerUI(score, category, userType) {
  const ltType = $('ltType');
  const ltScore = $('ltScore');
  const ltCat = $('ltCategory');
  if (ltType) {
    ltType.textContent = userType
      ? (userType === 'Parent' ? '👨‍👩‍👧 Parent' : '🏫 School')
      : '👤 –';
  }
  if (ltScore) ltScore.textContent = `⭐ ${score} pts`;
  if (ltCat) {
    const catEmoji = category && category.includes('HOT') ? '🔥' : category && category.includes('WARM') ? '☀️' : '💧';
    const catName = category ? category.replace(/[🔥☀️💧]/g, '').trim() : 'Cool';
    ltCat.textContent = `${catEmoji} ${catName}`;
  }
}

// ── Lead Score card ───────────────────────────────────────────
function showScoreCard(score, category) {
  if (scoreCardShown) return;
  scoreCardShown = true;
  const color = score >= 70 ? '#FF6B15' : score >= 45 ? '#F59E0B' : '#6B7280';
  const div = document.createElement('div');
  div.className = 'msg bot';
  div.innerHTML = `
    <div class="msg-avatar">🤖</div>
    <div>
      <div class="lead-score-card">
        <div class="lead-score-title">Your Lead Engagement Score</div>
        <div class="lead-score-value" style="color:${color}">${score}</div>
        <div class="lead-score-label" style="color:${color}">${category}</div>
        <div class="lead-score-bar-wrap">
          <div class="lead-score-bar" style="width:${score}%"></div>
        </div>
        <div style="font-size:.7rem;color:#9CA3AF;margin-top:.3rem">Based on your interest & information shared</div>
      </div>
    </div>`;
  $('chatMessages').appendChild(div);
  scrollBottom();
}

// ── Demo booked celebration card ──────────────────────────────
function showDemoBookedCard() {
  if (demoCardShown) return;
  demoCardShown = true;
  const div = document.createElement('div');
  div.className = 'msg bot';
  div.innerHTML = `
    <div class="msg-avatar">🤖</div>
    <div>
      <div class="demo-booked-card">
        <div class="demo-icon">🎉</div>
        <h4>Demo Session Booked!</h4>
        <p>Our team will reach you within 24 hours to confirm your slot. Check your email & phone for confirmation.</p>
      </div>
    </div>`;
  $('chatMessages').appendChild(div);
  scrollBottom();
}

// ── API call ──────────────────────────────────────────────────
async function callAPI(message) {
  const res = await fetch(`${API_BASE}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, sessionId }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// ── Offline greeting fallback ─────────────────────────────────
function offlineGreeting() {
  return `👋 Hi! I'm **WizBot**, your WizKlub assistant!\n\nWizKlub helps children aged **6–15** build future-ready skills in **Robotics, Coding, AI & Critical Thinking**.\n\nWe serve **1 Lakh+ students** across **20+ cities** in India! 🚀\n\nAre you a **Parent** exploring programs for your child, or a **School** looking to partner?`;
}

// ── Start conversation ────────────────────────────────────────
async function startConversation(context) {
  showTyping();
  try {
    let trigger = '__START__';
    if (context === 'parent') trigger = "Hello! I'm a parent looking for STEM programs for my child. Please greet me and help me find the best program.";
    else if (context === 'school') trigger = "Hello! I represent a school and I'm interested in exploring a WizKlub partnership. Please greet me and tell me about it.";
    else if (context === 'robotics') trigger = "Hello! Please greet me warmly and tell me about the Robotics & Coding program at WizKlub.";
    else if (context === 'ypdp') trigger = "Hello! Please greet me warmly and tell me about the YPDP Young Product Designer program at WizKlub.";
    else if (context === 'hots') trigger = "Hello! Please greet me warmly and tell me about the HOTS Higher Order Thinking program at WizKlub.";
    else if (context === 'ai') trigger = "Hello! Please greet me warmly and tell me about the AI Innovator program at WizKlub.";

    const data = await callAPI(trigger);
    hideTyping();
    addMsg(data.reply);
    // Always show first message from the very top
    $('chatMessages').scrollTop = 0;
    renderQuickReplies(data.quickReplies);
    updateState(data);

  } catch {
    hideTyping();
    addMsg(offlineGreeting());
    // Always show first message from the very top
    $('chatMessages').scrollTop = 0;
    renderQuickReplies(["👨‍👩‍👧 I'm a Parent", "🏫 From a School", "📚 About programs", "💰 Pricing info"]);
  }
}

// ── Send message ──────────────────────────────────────────────
async function sendMessage(text) {
  const input = $('userInput');
  const msg = (text || input.value).trim();
  if (!msg || isBusy) return;

  // ── Special action buttons (handled locally, no API call) ────
  if (msg === '📞 Call Now' || msg === '📞 Call 1800-890-9044') {
    clearQuickReplies();
    addMsg(msg, 'user');
    addMsg(`📞 Connecting you to **WizKlub**...\n\nTapping the call button will open your phone dialer.\n☎️ **1800-890-9044** (Toll-free)`);
    setTimeout(() => { window.open('tel:18008909044', '_self'); }, 600);
    input.value = '';
    return;
  }

  if (msg === '👋 Okay, Bye!' || msg === '👋 Goodbye!' || msg === '✅ Great, thanks!') {
    clearQuickReplies();
    addMsg(msg, 'user');
    addMsg(`👋 **Goodbye! It was great chatting with you!**\n\nThank you for your interest in WizKlub. Our team will reach out to you soon! 🚀\n\n_You can reopen this chat anytime to start a new conversation._`);
    input.value = '';
    // Auto-close the chat window after 2.5 seconds
    setTimeout(() => { if (isOpen) toggleChat(); }, 2500);
    return;
  }

  if (msg === '🔄 Chat Again' || msg === '🔄 Start Over') {
    clearQuickReplies();
    input.value = '';
    resetChat();
    return;
  }

  input.value = '';
  clearQuickReplies();
  addMsg(msg, 'user');

  isBusy = true;
  input.disabled = true;
  showTyping();

  try {
    const data = await callAPI(msg);
    hideTyping();
    addMsg(data.reply);
    renderQuickReplies(data.quickReplies);
    updateState(data);

    const newScore = data.score || 0;

    // Show demo booked card
    if (data.leadData && data.leadData.demoBooked && !demoCardShown) {
      setTimeout(() => showDemoBookedCard(), 600);
    }

    // Show score card once when score crosses 40
    if (newScore >= 40 && !scoreCardShown && newScore > leadScore) {
      setTimeout(() => showScoreCard(newScore, data.category), 700);
    }

    // Update score card if it was already shown and score changed significantly
    leadScore = newScore;
    leadCat = data.category || leadCat;

  } catch (err) {
    hideTyping();
    console.error('[Chat Error]', err);
    addMsg(`⚠️ Connection issue — make sure the WizKlub server is running.\n\nOr reach us directly:\n📞 **1800-890-9044**\n📧 **hello@wizklub.com**`);
    renderQuickReplies(['🔄 Try again', '📞 Call Now']);
  } finally {
    isBusy = false;
    input.disabled = false;
    input.focus();
  }
}

// ── Update local state from API response ──────────────────────
function updateState(data) {
  if (data.leadData) {
    for (const [k, v] of Object.entries(data.leadData)) {
      if (v !== null && v !== undefined) leadData[k] = v;
    }
  }
  if (data.score !== undefined) setProgress(data.score);
  updateTrackerUI(data.score || 0, data.category || 'COOL 💧', leadData.userType);
}

// ── Enter key handler ─────────────────────────────────────────
function handleKey(e) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
}

// ── Server health check ────────────────────────────────────────
async function checkHealth() {
  const dot = $('statusDot');
  const text = $('statusText');
  try {
    const r = await fetch(`${API_BASE}/api/health`, { signal: AbortSignal.timeout(4000) });
    const data = await r.json();
    if (data.status === 'ok' && data.gemini === 'configured') {
      if (dot) dot.style.background = '#4ADE80';
      if (text) text.textContent = 'Online · Gemini AI Active';
    } else {
      if (dot) dot.style.background = '#F59E0B';
      if (text) text.textContent = data.gemini === 'configured' ? 'Online' : 'AI key needed';
    }
  } catch {
    if (dot) { dot.style.background = '#EF4444'; }
    if (text) { text.textContent = 'Server offline — check server'; }
  }
}

// ── Restore session from server ───────────────────────────────
async function restoreSession() {
  const sid = sessionStorage.getItem('wk_sid');
  if (!sid) return;

  try {
    const res = await fetch(`${API_BASE}/api/session/${sid}`);
    if (!res.ok) return;

    const data = await res.json();
    if (data.history && data.history.length > 0) {
      chatStarted = true;
      $('chatMessages').innerHTML = '';

      data.history.forEach(h => {
        // Skip system prompt if returned? (Gemini doesn't return system prompt in history usually)
        addMsg(md(h.content), h.role === 'model' ? 'bot' : 'user');
      });

      leadData = data.leadData || {};
      const score = data.score || 0;
      updateTrackerUI(score, data.category || 'COOL 💧', leadData.userType);

      // Scroll to bottom
      const wrap = $('chatMessages');
      wrap.scrollTop = wrap.scrollHeight;
    }
  } catch (e) {
    console.error('Session restore failed', e);
  }
}

// ── Init ──────────────────────────────────────────────────────
window.addEventListener('DOMContentLoaded', () => {
  checkHealth();
  restoreSession();
  // Chat only opens on user click — no auto-open
});
