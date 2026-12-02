// AI Browser Agent
// An LLM (Google Gemini) drives a real Chromium browser (Playwright) step by step
// to complete a task written in natural language.
//
// Usage:  node --env-file=.env agent.js "find cheap Levi's jeans"

const readline = require("readline");
const { chromium } = require("playwright");
const { GoogleGenerativeAI } = require("@google/generative-ai");

const MAX_STEPS = Number(process.env.MAX_STEPS || 8);
const MODEL_NAME = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const START_URL = process.env.START_URL || "https://www.google.com";

if (!process.env.GEMINI_API_KEY) {
    console.error("Missing GEMINI_API_KEY. Copy .env.example to .env and add your key.");
    process.exit(1);
}

const task = process.argv.slice(2).join(" ").trim();
if (!task) {
    console.error('Usage: node --env-file=.env agent.js "<task in natural language>"');
    process.exit(1);
}

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const model = genAI.getGenerativeModel({ model: MODEL_NAME });

function waitForEnter(message) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    return new Promise(resolve => rl.question(message, () => { rl.close(); resolve(); }));
}

// The model sometimes wraps its answer in ```json fences - strip them before parsing.
function parseModelJSON(text) {
    const clean = text.replace(/```json/gi, "").replace(/```/g, "").trim();
    return JSON.parse(clean);
}

// Build a compact, LLM-friendly view of the page: only visible interactive
// elements, each with a stable CSS selector the model can act on.
async function describePage(page) {
    return page.evaluate(() => {
        const items = [];
        const nodes = document.querySelectorAll(
            "a[href], button, input, textarea, select, [role='button'], [role='link']"
        );
        let i = 0;
        for (const el of nodes) {
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            const id = `agent-${i++}`;
            el.setAttribute("data-agent-id", id);
            const label = (el.innerText || el.value || el.getAttribute("aria-label") ||
                el.getAttribute("placeholder") || el.getAttribute("name") || "")
                .trim().replace(/\s+/g, " ").slice(0, 80);
            items.push(`[data-agent-id="${id}"] <${el.tagName.toLowerCase()}> ${label}`);
            if (items.length >= 80) break;
        }
        return { title: document.title, url: location.href, elements: items };
    });
}

function buildPrompt(view, history) {
    return `You are a browser automation agent.

Task: ${task}

Current page: ${view.title} (${view.url})

Interactive elements (selector, tag, label):
${view.elements.join("\n")}

Previous actions (most recent last):
${JSON.stringify(history.slice(-5), null, 2)}

Rules:
- Do NOT repeat an action that already failed or had no effect.
- Use only selectors from the list above.
- When the task is complete, use "finish" and summarize the result.

Respond with ONLY one JSON object, one of:
{"action": "type", "selector": "...", "text": "..."}
{"action": "click", "selector": "..."}
{"action": "finish", "message": "..."}`;
}

async function execute(page, action) {
    switch (action.action) {
        case "type":
            await page.fill(action.selector, action.text, { timeout: 5000 });
            await page.keyboard.press("Enter");
            await page.waitForLoadState("domcontentloaded");
            break;
        case "click":
            await page.click(action.selector, { timeout: 5000 });
            await page.waitForLoadState("domcontentloaded");
            break;
        default:
            throw new Error(`Unknown action: ${action.action}`);
    }
}

async function runAgent() {
    const browser = await chromium.launch({ headless: false });
    const page = await browser.newPage();
    const history = [];

    console.log(`Task: ${task}`);
    await page.goto(START_URL);

    try {
        for (let step = 1; step <= MAX_STEPS; step++) {
            console.log(`\n=== Step ${step}/${MAX_STEPS}`);

            // Human-in-the-loop: the agent never tries to solve CAPTCHAs itself.
            const html = (await page.content()).toLowerCase();
            if (html.includes("captcha") || html.includes("unusual traffic")) {
                await waitForEnter("CAPTCHA detected. Solve it in the browser, then press ENTER...");
                await page.waitForLoadState("domcontentloaded");
            }

            const view = await describePage(page);
            const result = await model.generateContent(buildPrompt(view, history));

            let action;
            try {
                action = parseModelJSON(result.response.text());
            } catch {
                console.log("Model returned invalid JSON, retrying this step.");
                history.push({ error: "invalid JSON response" });
                continue;
            }

            console.log("Action:", action);

            if (action.action === "finish") {
                console.log(`\nDone: ${action.message}`);
                break;
            }

            try {
                await execute(page, action);
                history.push({ ...action, status: "ok" });
            } catch (err) {
                console.log(`Action failed: ${err.message}`);
                history.push({ ...action, status: "failed", error: err.message.slice(0, 120) });
            }

            await page.waitForTimeout(1500);
        }
    } finally {
        await browser.close();
    }
}

runAgent().catch(err => {
    console.error(err);
    process.exit(1);
});
