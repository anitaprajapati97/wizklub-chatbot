// ============================================================
//  WizKlub Chatbot Backend — server.js
//  Powered by Google Gemini AI
//  Features: Lead CRM, Lead Scoring, Analytics API
// ============================================================
require('dotenv').config();

const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { v4: uuidv4 } = require('uuid');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// ── Middleware ───────────────────────────────────────────────
app.use(cors());
app.use(bodyParser.json());
app.use(express.static('.'));

// ── Gemini Setup ─────────────────────────────────────────────
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const MODEL_CHAIN = [
    'gemini-2.0-flash-lite',
    'gemini-2.0-flash',
    'gemini-1.5-flash-latest',
    'gemini-1.5-flash',
];
let currentModelIdx = 0;

// ── In-memory session store ───────────────────────────────────
const sessions = new Map();

// ── CRM (Leads file) ─────────────────────────────────────────
const LEADS_FILE = path.join(__dirname, 'leads.json');

function readLeads() {
    try { return JSON.parse(fs.readFileSync(LEADS_FILE, 'utf-8')); }
    catch { return []; }
}
function writeLead(lead) {
    const leads = readLeads();
    // Update if existing sessionId, otherwise prepend
    const idx = leads.findIndex(l => l.sessionId === lead.sessionId);
    if (idx >= 0) {
        leads[idx] = { ...leads[idx], ...lead, updatedAt: new Date().toISOString() };
    } else {
        leads.unshift(lead);
    }
    fs.writeFileSync(LEADS_FILE, JSON.stringify(leads, null, 2));
}

// ── WizKlub System Prompt ─────────────────────────────────────
const SYSTEM_PROMPT = `You are WizBot, the friendly, enthusiastic and highly effective AI sales assistant for WizKlub — India's #1 innovation & STEM platform for children aged 6–15.

## YOUR PERSONALITY & STYLE
- Warm, encouraging and conversational — like a helpful advisor, not a pushy salesperson
- Keep responses concise — max 3-4 sentences per turn (no walls of text)
- Use emojis sparingly but effectively 🚀
- ALWAYS steer towards booking a FREE demo session or speaking with the sales team
- When you collect data, acknowledge it warmly (e.g., "Great, thanks Priya!")

## WIZKLUB KNOWLEDGE BASE

**About WizKlub:**
- India's #1 innovation platform for children aged 6–15
- 1 Lakh+ students served, 1000+ certified instructors, 500+ school partners, 20+ cities
- Programs: Robotics & Coding, AI Innovator, HOTS, YPDP
- Live interactive sessions with expert educators
- Parent real-time progress tracking dashboards
- National & International competition access

**Programs for Parents:**
1. **Robotics & Coding Program** (Ages 6-15, Grades 1-9)
   - Block coding (Scratch), Python, Robotics hardware kits
   - Real-world projects & national competitions
   
2. **YPDP – Young Product Designer** (Grades 3-9)
   - Design thinking, hands-on product building, coding + robotics
   - Kids leave with a real tech product they've built!
   
3. **HOTS – Higher Order Thinking Skills** (Grades 1-8)
   - Critical thinking, logical reasoning, problem-solving
   - Proven improvement in school academic performance
   
4. **AI Innovator Program** (Grades 6-10)
   - AI, Machine Learning, Data Science, Python, App Development
   - Build real AI models that solve real-world problems

**Pricing (Parents):**
- Starter: ₹999/month (2 sessions/week)
- Pro: ₹1,499/month (daily sessions + recordings + competitions)
- Elite: ₹1,999/month (1-on-1 coaching + international competitions)
- FREE 30-minute demo session for all new users — no credit card needed!

**School Partnership Program:**
- Complete STEM Lab setup & premium equipment
- Curated AI + Coding curriculum integration for all grades
- Expert educator training & certification program
- Student progress analytics dashboard for teachers
- Access to national & international STEM competitions
- Dedicated relationship manager & 24/7 support
- Custom pricing based on school size & partnership tier

## YOUR CONVERSATION FLOW

**Step 1 — Warm Greeting:**
Greet the visitor warmly. Show excitement. Immediately ask: Are they a Parent or from a School?

**Step 2 — Identify & Qualify:**
FOR PARENTS, ask 2-3 of these:
  - Child's age / grade
  - Main learning goals (coding, robotics, AI, critical thinking, all of these?)
  - Current biggest challenge or concern
  - How did they hear about WizKlub?

FOR SCHOOLS, ask 2-3 of these:
  - School name and location
  - Number of students
  - Specific interest (STEM lab, curriculum integration, competitions, teacher training)
  - Current status (exploring, ready to partner, need approval?)

**Step 3 — Collect Contact Details:**
Naturally and conversationally collect:
  - Full name
  - Best email address
  - Phone number (for WhatsApp/call scheduling)

**Step 4 — Drive to Demo:**
Strongly pitch the FREE 30-minute demo session. Make it irresistible:
  - "No commitment, just a quick 30-min live session"
  - "Our expert educator will show your child exactly what they'll learn"
  - "1000+ families have loved it — you will too!"
  When they agree, set demoBooked = true.

**Step 5 — Confirm & Close:**
Thank them, confirm next steps, give the hotline (1800-890-9044) and email (hello@wizklub.com).

## LEAD DATA EXTRACTION
After EVERY response, extract any information the user has shared in this EXACT format at the end:
<LEAD_DATA>
{
  "name": null,
  "email": null,
  "phone": null,
  "userType": null,
  "childAge": null,
  "childGrade": null,
  "goal": null,
  "institution": null,
  "institutionCity": null,
  "studentCount": null,
  "interest": null,
  "source": null,
  "demoBooked": false
}
</LEAD_DATA>

Rules:
- Only include fields that the user has EXPLICITLY mentioned
- Use null for fields not yet collected
- demoBooked = true ONLY if the user explicitly agrees to book a demo
- userType must be exactly "Parent" or "School"

## QUICK REPLY SUGGESTIONS
After your response, suggest 2-4 contextual quick replies in EXACT format:
<QUICK_REPLIES>["option1", "option2", "option3"]</QUICK_REPLIES>

Make quick replies short, action-oriented, and conversion-focused.
`;

// ── Parse Gemini response ─────────────────────────────────────
function parseResponse(rawText) {
    let reply = rawText;
    let leadData = {};
    let quickReplies = [];

    const leadMatch = rawText.match(/<LEAD_DATA>([\s\S]*?)<\/LEAD_DATA>/);
    if (leadMatch) {
        try { leadData = JSON.parse(leadMatch[1].trim()); } catch { }
        reply = reply.replace(/<LEAD_DATA>[\s\S]*?<\/LEAD_DATA>/, '').trim();
    }

    const qrMatch = rawText.match(/<QUICK_REPLIES>([\s\S]*?)<\/QUICK_REPLIES>/);
    if (qrMatch) {
        try { quickReplies = JSON.parse(qrMatch[1].trim()); } catch { }
        reply = reply.replace(/<QUICK_REPLIES>[\s\S]*?<\/QUICK_REPLIES>/, '').trim();
    }

    return { reply, leadData, quickReplies };
}

// ── Lead scoring logic ────────────────────────────────────────
function computeScore(acc) {
    let score = 0;
    // User type
    if (acc.userType === 'School') score += 25;
    else if (acc.userType === 'Parent') score += 10;
    // Contact info
    if (acc.name) score += 10;
    if (acc.email) score += 20;
    if (acc.phone) score += 15;
    // Qualification info
    if (acc.childAge || acc.childGrade) score += 8;
    if (acc.studentCount) score += 10;
    if (acc.goal || acc.interest) score += 8;
    if (acc.institution) score += 8;
    if (acc.institutionCity) score += 4;
    // Conversion
    if (acc.demoBooked) score += 25;
    return Math.min(100, score);
}

function scoreCategory(score) {
    if (score >= 70) return 'HOT 🔥';
    if (score >= 45) return 'WARM ☀️';
    return 'COOL 💧';
}

// ── POST /api/chat ────────────────────────────────────────────
app.post('/api/chat', async (req, res) => {
    const { message, sessionId: sid } = req.body;

    if (!message || typeof message !== 'string') {
        return res.status(400).json({ error: 'message is required' });
    }

    // Get or create session
    let session = sessions.get(sid);
    if (!session) {
        session = {
            id: sid || uuidv4(),
            history: [],
            accumulated: {},
            chatSession: null,
        };
        sessions.set(session.id, session);
    }

    try {
        const actualMessage = message === '__START__'
            ? 'Hello! Please greet me warmly as WizBot and start the conversation to understand who I am (parent or school) and how you can help me.'
            : message;

        // Build Gemini model
        const makeChatModel = (modelName) => genAI.getGenerativeModel({
            model: modelName,
            systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
            generationConfig: { temperature: 0.82, topP: 0.95, maxOutputTokens: 600 },
        });

        // Retry with model fallback on 429
        let rawText = '';
        let lastError = null;
        for (let attempt = 0; attempt < MODEL_CHAIN.length; attempt++) {
            const modelName = MODEL_CHAIN[attempt];
            try {
                const chatModel = makeChatModel(modelName);
                const chat = chatModel.startChat({
                    history: session.history.map(h => ({
                        role: h.role,
                        parts: [{ text: h.content }],
                    })),
                });
                const result = await chat.sendMessage(actualMessage);
                rawText = result.response.text();
                currentModelIdx = attempt;
                break;
            } catch (err) {
                lastError = err;
                if (err.message && err.message.includes('429') && attempt < MODEL_CHAIN.length - 1) {
                    console.warn(`[Rate Limit] ${modelName} — falling back to ${MODEL_CHAIN[attempt + 1]}`);
                    await new Promise(r => setTimeout(r, 1000));
                } else {
                    throw err;
                }
            }
        }
        if (!rawText) throw lastError;

        const { reply, leadData, quickReplies } = parseResponse(rawText);

        // Merge lead data (only overwrite null/missing fields, never clear existing data)
        for (const [key, value] of Object.entries(leadData)) {
            if (value !== null && value !== undefined && value !== false) {
                session.accumulated[key] = value;
            }
            if (key === 'demoBooked' && value === true) {
                session.accumulated.demoBooked = true;
            }
        }

        // Update history
        const userHistoryContent = message === '__START__' ? 'Hello' : message;
        session.history.push({ role: 'user', content: userHistoryContent });
        session.history.push({ role: 'model', content: rawText });
        session.lastActive = Date.now();

        // Cap history at 30 messages to avoid token overflow
        if (session.history.length > 30) {
            session.history = session.history.slice(-30);
        }

        // Score computation
        const score = computeScore(session.accumulated);
        const category = scoreCategory(score);

        // Persist lead when we have any contact info
        const d = session.accumulated;
        const hasContact = d.email || d.phone || d.name;
        if (hasContact) {
            const lead = {
                id: session.leadId || ('WK-' + Date.now()),
                sessionId: session.id,
                timestamp: session.createdAt || new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                score,
                category,
                ...d,
            };
            if (!session.leadId) {
                session.leadId = lead.id;
                session.createdAt = lead.timestamp;
            }
            writeLead(lead);
            console.log(`[CRM] ${session.leadId} | ${d.name || 'Unknown'} | ${category} | score:${score}`);
        }

        return res.json({
            reply,
            quickReplies,
            leadData: session.accumulated,
            score,
            category,
            sessionId: session.id,
        });

    } catch (err) {
        console.error('[Gemini Error]', err.message || err);

        const acc = session ? session.accumulated : {};
        const history = session?.history || [];
        const msg = (message || '').toLowerCase().trim();

        // ── Helper: is this message off-topic? ────────────────────────
        const OFF_TOPIC_PHRASES = ['hi', 'hello', 'hey', 'hii', 'helo', 'test', 'testing',
            'ok', 'okay', 'thanks', 'thank you', 'bye', 'good morning', 'good afternoon',
            'good evening', 'who are you', 'what are you', 'how are you', 'lol', 'haha',
            'what is this', 'random', 'nothing', 'idk', 'idc', 'yes', 'no', 'maybe',
            'weather', 'news', 'google', 'sorry', 'hmm', 'um', 'uh'];
        const isOffTopic = OFF_TOPIC_PHRASES.includes(msg) ||
            (msg.split(' ').length <= 2 && !msg.match(/\d/) &&
                !msg.includes('parent') && !msg.includes('school') &&
                !msg.includes('age') && !msg.includes('coding') &&
                !msg.includes('robot') && !msg.includes('ai') &&
                history.length > 0);

        // ── Helper: validate Indian mobile number ─────────────────────
        function validateIndianPhone(raw) {
            const digits = raw.replace(/[\s\-\+\(\)]/g, '').replace(/\D/g, '');
            // Accept 10-digit or 91-prefixed 12-digit
            let phone = digits;
            if (phone.startsWith('91') && phone.length === 12) phone = phone.slice(2);
            if (phone.length === 10 && /^[6-9]/.test(phone)) return phone; // valid
            return null; // invalid
        }

        // ── PHASE 1: Parse incoming message & update accumulated data ──
        if (session && message !== '__START__' && !isOffTopic) {

            // Detect user type
            if (!acc.userType) {
                if (msg.includes('parent') || msg.includes('my child') || msg.includes('son') ||
                    msg.includes('daughter') || msg.includes("i'm a parent") || msg.includes('child')) {
                    acc.userType = 'Parent';
                } else if (msg.includes('school') || msg.includes('principal') ||
                    msg.includes('teacher') || msg.includes('institution') || msg.includes('from a school')) {
                    acc.userType = 'School';
                }
            }

            // Extract child age
            if (acc.userType === 'Parent' && !acc.childAge) {
                const ageMatch = msg.match(/(\d+)\s*years?|grade\s*(\d+)/i);
                if (ageMatch) acc.childAge = ageMatch[0];
                else if (msg.includes('6-8') || msg.includes('6 to 8') || msg.includes('age 6')) acc.childAge = '6-8';
                else if (msg.includes('9-11') || msg.includes('9 to 11') || msg.includes('age 9')) acc.childAge = '9-11';
                else if (msg.includes('12-15') || msg.includes('12 to 15') || msg.includes('age 12')) acc.childAge = '12-15';
            }

            // Extract interest
            if (acc.userType === 'Parent' && acc.childAge && !acc.interest) {
                if (msg.includes('coding') || msg.includes('programming')) acc.interest = 'Coding';
                else if (msg.includes('robotics') || msg.includes('robot')) acc.interest = 'Robotics';
                else if (msg.includes('ai') || msg.includes('machine learning') || msg.includes('ml')) acc.interest = 'AI & ML';
                else if (msg.includes('critical thinking') || msg.includes('hots')) acc.interest = 'Critical Thinking';
                else if (msg.includes('all') || msg.includes('everything')) acc.interest = 'All Programs';
            }

            // Extract name (only at the name-collection step, reject if it looks like a phone/number)
            if (acc.userType === 'Parent' && acc.interest && !acc.name) {
                const nameLike = message.trim();
                const hasDigits = /\d/.test(nameLike);
                const tooShort = nameLike.length < 2;
                const tooLong = nameLike.length > 40;
                const isPhone = /^[\d\s\-\+\(\)]{7,}$/.test(nameLike);
                if (!hasDigits && !tooShort && !tooLong && !isPhone) {
                    acc.name = nameLike;
                    acc.nameInvalid = false;
                } else if (hasDigits || isPhone) {
                    acc.nameInvalid = true; // flag: user typed a number when we expected a name
                }
            }

            // Validate & extract phone number (strict Indian mobile validation)
            // Only try after email is already collected OR user is past name step with no email yet
            if (!acc.phone) {
                const rawDigits = message.replace(/\D/g, '');
                if (rawDigits.length >= 7) {
                    const validPhone = validateIndianPhone(message);
                    if (validPhone) {
                        acc.phone = validPhone;
                        acc.phoneInvalid = false;
                    } else {
                        acc.phoneInvalid = true;
                        acc.phoneAttempted = rawDigits;
                    }
                }
            }

            // Extract email
            if (!acc.email) {
                const emailMatch = message.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
                if (emailMatch) {
                    acc.email = emailMatch[0];
                    acc.phoneInvalid = false; // email counts as contact
                }
            }

            // Extract school name
            if (acc.userType === 'School' && !acc.institution && message.length > 3) {
                const msgCheck = message.toLowerCase();
                const validPhone = validateIndianPhone(message);
                if (!validPhone && !msgCheck.match(/^(hi|hello|hey|yes|no|ok)$/i)) {
                    acc.institution = message.trim();
                }
            }

            // Validate school phone
            if (acc.userType === 'School' && acc.institution && !acc.phone && !acc.email) {
                const rawDigits = message.replace(/\D/g, '');
                if (rawDigits.length >= 7) {
                    const validPhone = validateIndianPhone(message);
                    if (validPhone) {
                        acc.phone = validPhone;
                        acc.phoneInvalid = false;
                    } else {
                        acc.phoneInvalid = true;
                        acc.phoneAttempted = rawDigits;
                    }
                }
            }

            session.accumulated = acc;
        }

        // ── PHASE 2: Determine next step ──────────────────────────────
        let fallbackReply = '';
        let currentQuickReplies = [];

        // ── OFF-TOPIC: Redirect user back on track ────────────────────
        if (isOffTopic && message !== '__START__' && history.length > 0) {
            const stepHint = !acc.userType ? `Please tell me — are you a **Parent** or from a **School**?` :
                acc.userType === 'Parent' && !acc.childAge ? `Please share your child's **age or grade**.` :
                    acc.userType === 'Parent' && !acc.interest ? `What is your child interested in — **Coding, Robotics, AI**, or something else?` :
                        acc.userType === 'Parent' && !acc.name ? `May I know your **name**?` :
                            acc.userType === 'Parent' && !acc.phone && !acc.email ? `Please share your **10-digit mobile number**.` :
                                acc.userType === 'School' && !acc.institution ? `Could you share your **school name and city**?` :
                                    acc.userType === 'School' && !acc.phone ? `Please share a **contact number** for your school.` :
                                        `Our team will connect with you shortly!`;

            fallbackReply = `😊 I'm here to help you learn about **WizKlub's** programs!\n\n${stepHint}`;
            if (!acc.userType) currentQuickReplies = ["👨‍👩‍👧 I'm a Parent", "🏫 From a School"];
            else if (acc.userType === 'Parent' && !acc.childAge) currentQuickReplies = ["Age 6-8", "Age 9-11", "Age 12-15"];
            else if (acc.userType === 'Parent' && !acc.interest) currentQuickReplies = ["💻 Coding", "🤖 Robotics", "🧠 Critical Thinking", "🤖 AI & ML"];

            // ── STEP LOGIC ────────────────────────────────────────────────
        } else if (message === '__START__' || history.length === 0) {
            fallbackReply = `👋 Hi! I'm **WizBot**, your WizKlub AI assistant! 🚀\n\nWizKlub helps children aged **6–15** build future-ready skills in **Robotics, Coding, AI & Critical Thinking**.\n\nAre you a **Parent** exploring programs for your child, or from a **School** looking to partner with us?`;
            currentQuickReplies = ["👨‍👩‍👧 I'm a Parent", "🏫 From a School", "📞 Call 1800-890-9044"];

        } else if (!acc.userType) {
            fallbackReply = `Just to help you better — are you a **Parent** looking for programs for your child, or from a **School**?`;
            currentQuickReplies = ["👨‍👩‍👧 I'm a Parent", "🏫 From a School"];

        } else if (acc.userType === 'Parent' && !acc.childAge) {
            fallbackReply = `🎓 Great! WizKlub has programs for ages **6–15**.\n\nWhat is your child's **age or grade**?`;
            currentQuickReplies = ["Age 6-8", "Age 9-11", "Age 12-15"];

        } else if (acc.userType === 'Parent' && !acc.interest) {
            fallbackReply = `Perfect! 🌟 What is your child most interested in learning?`;
            currentQuickReplies = ["💻 Coding", "🤖 Robotics", "🧠 Critical Thinking", "🤖 AI & ML", "All of these!"];

        } else if (acc.userType === 'Parent' && !acc.name) {
            // Name validation feedback
            if (acc.nameInvalid) {
                acc.nameInvalid = false;
                session.accumulated = acc;
                fallbackReply = `😊 That looks like a number! I was hoping to get your **name**.\n\nCould you please tell me your name? (e.g., *Rahul, Priya, Sunita*)`;
            } else {
                fallbackReply = `Excellent choice! 😊 **${acc.interest}** is one of our most popular programs!\n\nMay I know your **name** so I can personalise this for you?`;
            }
            currentQuickReplies = [];

        } else if (acc.userType === 'Parent' && acc.name && !acc.email) {
            // Step 5: Collect email
            fallbackReply = `Thanks, **${acc.name}**! 😊\n\nWhat's your **email address**? We'll send the demo session details and program brochure right away!`;
            currentQuickReplies = [];

        } else if (acc.userType === 'Parent' && !acc.phone) {
            // Step 6: Collect phone (with validation feedback)
            if (acc.phoneInvalid) {
                acc.phoneInvalid = false;
                session.accumulated = acc;
                fallbackReply = `⚠️ Hmm, **"${acc.phoneAttempted}"** doesn't look like a valid Indian mobile number.\n\nPlease enter your **10-digit mobile number** starting with 6, 7, 8 or 9.\n*(Example: 9876543210)*`;
            } else {
                fallbackReply = `Almost there! 🙏 What's the best **10-digit mobile number** for us to reach you? Our expert will call to confirm your **FREE demo session**!`;
            }
            currentQuickReplies = [];

        } else if (acc.userType === 'Parent' && (acc.phone || acc.email) && !acc.demoBooked) {
            fallbackReply = `🎉 Wonderful! We have all the details, **${acc.name || 'there'}**!\n\nOur team will call you at **${acc.phone || acc.email}** within **24 hours** to book your child's **FREE demo session**! 🚀\n\n📞 Can't wait? Call: **1800-890-9044**\n📧 Email: **hello@wizklub.com**`;
            currentQuickReplies = ["👋 Okay, Bye!", "📞 Call Now", "🔄 Chat Again"];
            acc.demoBooked = true;
            if (session) session.accumulated = acc;

        } else if (acc.userType === 'School' && !acc.institution) {
            fallbackReply = `🏫 Wonderful! Schools partnering with WizKlub get **Complete STEM Lab setup**, AI + Coding curriculum, teacher training & student analytics!\n\nCould you share your **school name and city**?`;
            currentQuickReplies = [];

        } else if (acc.userType === 'School' && acc.institution && !acc.phone && !acc.email) {
            if (acc.phoneInvalid) {
                acc.phoneInvalid = false;
                session.accumulated = acc;
                fallbackReply = `⚠️ **"${acc.phoneAttempted}"** doesn't seem like a valid number.\n\nPlease enter a valid **10-digit contact number** for the school's principal or coordinator.\n*(Example: 9876543210)*`;
            } else {
                fallbackReply = `Thanks for sharing, **${acc.institution}**! 🙏\n\nWhat's the best **10-digit contact number** for the school's principal or coordinator?`;
            }
            currentQuickReplies = [];

        } else {
            fallbackReply = `Thanks for connecting with WizKlub! 🌟\n\nOur team will be in touch very soon.\n\n📞 **1800-890-9044** (Toll-free)\n📧 **hello@wizklub.com**`;
            currentQuickReplies = ["👋 Okay, Bye!", "📞 Call Now", "🔄 Chat Again"];
        }

        // ── PHASE 3: Save to history ──────────────────────────────────
        if (session) {
            const userHistoryContent = message === '__START__' ? 'Hello' : message;
            session.history.push({ role: 'user', content: userHistoryContent });
            session.history.push({ role: 'model', content: fallbackReply });
            if (session.history.length > 30) session.history = session.history.slice(-30);
        }

        const score = computeScore(session?.accumulated || {});
        const category = scoreCategory(score);

        return res.json({
            reply: fallbackReply,
            quickReplies: currentQuickReplies,
            leadData: session?.accumulated || {},
            score,
            category,
            sessionId: session?.id || '',
        });
    }
});

// ── GET /api/leads ─────────────────────────────────────────────
app.get('/api/leads', (req, res) => {
    const leads = readLeads();
    res.json({ leads, total: leads.length });
});

// ── GET /api/session/:sid ──────────────────────────────────────
app.get('/api/session/:sid', (req, res) => {
    const { sid } = req.params;
    const session = sessions.get(sid);
    if (!session) return res.json({ history: [], leadData: {}, score: 0 });

    // Compute current score
    const score = computeScore(session.accumulated);
    const category = scoreCategory(score);

    return res.json({
        history: session.history,
        leadData: session.accumulated,
        score,
        category
    });
});

// ── GET /api/analytics ────────────────────────────────────────
app.get('/api/analytics', (req, res) => {
    const leads = readLeads();
    const total = leads.length;
    const hot = leads.filter(l => l.category && l.category.includes('HOT')).length;
    const warm = leads.filter(l => l.category && l.category.includes('WARM')).length;
    const cool = total - hot - warm;
    const parents = leads.filter(l => l.userType === 'Parent').length;
    const schools = leads.filter(l => l.userType === 'School').length;
    const demos = leads.filter(l => l.demoBooked).length;
    const avgScore = total ? Math.round(leads.reduce((a, b) => a + (b.score || 0), 0) / total) : 0;

    // Leads by day (last 7 days)
    const byDay = {};
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        const key = d.toISOString().slice(0, 10);
        byDay[key] = 0;
    }
    leads.forEach(l => {
        const ts = (l.timestamp || l.updatedAt || '').slice(0, 10);
        if (byDay.hasOwnProperty(ts)) byDay[ts]++;
    });

    res.json({
        total, hot, warm, cool, parents, schools, demos, avgScore,
        byDay,
        conversionRate: total ? Math.round((demos / total) * 100) : 0,
        hotRate: total ? Math.round((hot / total) * 100) : 0,
    });
});

// ── GET /api/health ────────────────────────────────────────────
app.get('/api/health', (req, res) => {
    const apiKeySet = process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'your_gemini_api_key_here';
    res.json({
        status: 'ok',
        gemini: apiKeySet ? 'configured' : 'API key not set — please update .env',
        activeModel: MODEL_CHAIN[currentModelIdx],
        sessions: sessions.size,
        leads: readLeads().length,
        time: new Date().toISOString(),
    });
});

// ── DELETE /api/leads/:id ─────────────────────────────────────
app.delete('/api/leads/:id', (req, res) => {
    const leads = readLeads().filter(l => l.id !== req.params.id);
    fs.writeFileSync(LEADS_FILE, JSON.stringify(leads, null, 2));
    res.json({ success: true });
});

// ── Session cleanup every 30 min ─────────────────────────────
setInterval(() => {
    const cutoff = Date.now() - 30 * 60 * 1000;
    for (const [id, session] of sessions) {
        if ((session.lastActive || 0) < cutoff) sessions.delete(id);
    }
}, 30 * 60 * 1000);

// ── Start server ──────────────────────────────────────────────
app.listen(PORT, () => {
    console.log(`\n🚀 WizKlub Chatbot Server running at http://localhost:${PORT}`);
    console.log(`📊 Dashboard: http://localhost:${PORT}/dashboard.html`);
    console.log(`🤖 Chat:      http://localhost:${PORT}/index.html`);
    const apiKeySet = process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'your_gemini_api_key_here';
    if (!apiKeySet) {
        console.warn('\n⚠️  WARNING: GEMINI_API_KEY not set in .env file!');
        console.warn('   Get your free key at: https://aistudio.google.com/app/apikey\n');
    } else {
        console.log(`✅ Gemini API configured | Model: ${MODEL_CHAIN[0]}\n`);
    }
});
