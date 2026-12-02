# AI Browser Agent 🤖🌐

An autonomous agent that uses a large language model (Google Gemini) to operate a real Chromium browser and complete tasks written in plain language — e.g. *"find cheap Levi's jeans"*.

```bash
npm start -- "find cheap Levi's jeans"
```

## How it works

The agent runs an **observe → decide → act** loop:

1. **Observe** – Instead of sending raw HTML (which is mostly scripts and markup), the agent extracts a compact list of the page's *visible interactive elements* (links, buttons, inputs) and tags each with a stable selector.
2. **Decide** – The task, the current page, the element list and the agent's recent action history are sent to Gemini, which must reply with exactly one JSON action:
   ```json
   {"action": "type",   "selector": "[data-agent-id=\"agent-3\"]", "text": "levis jeans"}
   {"action": "click",  "selector": "[data-agent-id=\"agent-17\"]"}
   {"action": "finish", "message": "Found jeans starting at $29.99 on ..."}
   ```
3. **Act** – The action is executed with Playwright. Successes *and failures* are written to the history, so the model can avoid repeating a broken step.

The loop stops when the model returns `finish` or after `MAX_STEPS`.

### Design details

- **Memory** – the last 5 actions (with status) are fed back to the model to prevent loops.
- **Robust parsing** – model output is cleaned of Markdown fences; invalid JSON is recorded and the step is retried instead of crashing.
- **Human in the loop** – if a CAPTCHA appears, the agent pauses and waits for the user to solve it. It never tries to bypass bot protection.
- **Safe configuration** – the API key is read from the environment, never hard-coded.

## Tech stack

Node.js · Playwright · Google Gemini (`@google/generative-ai`)

## Setup

Requires Node.js 20.6+.

```bash
git clone https://github.com/noamlamed-cmyk/ai-browser-agent.git
cd ai-browser-agent
npm install
npx playwright install chromium
cp .env.example .env      # add your GEMINI_API_KEY
npm start -- "your task here"
```

| Variable | Default | Description |
|---|---|---|
| `GEMINI_API_KEY` | – | Google AI Studio API key (required) |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Model to use |
| `MAX_STEPS` | `8` | Maximum number of actions |
| `START_URL` | `https://www.google.com` | Page the agent starts from |

## Roadmap

- Read page text (not just interactive elements) to extract final answers
- Support scrolling and multi-tab navigation
- Screenshot-based (vision) mode for pages with poor accessibility markup
