import { createHash } from "node:crypto";

function action(screen, query, choose) {
  const tokens = query.toLowerCase().trim().split(/\s+/);
  const choices = (screen.choices ?? []).filter(choice => {
    const text = screen.search === "both" ? `${choice.label} ${choice.detail ?? ""}` : choice.label;
    return tokens.every(token => text.toLowerCase().includes(token));
  });
  const selected = choices.find(choice => choice.id === choose);
  return { choices, selected, destination: selected?.next ?? screen.id };
}

export function checkAction(sample, check) {
  const screen = sample.screens.find(s => s.id === sample.start);
  if (!screen.search && check.query) throw new Error("The start screen has no search.");
  const { choices, selected, destination } = action(screen, check.query, check.choose);
  const visible = choices.map(c => c.id);
  if (!selected || check.selected !== selected.id || check.destination !== destination ||
      JSON.stringify(check.visible) !== JSON.stringify(visible))
    throw new Error(`Selection check failed. Visible ${visible.join(", ") || "none"}. Selected ${selected?.id ?? "none"} on ${destination}.`);
  return { visible, selected: selected.id, label: selected.label, detail: selected.detail, destination };
}

function openSample(action) {
  const sample = JSON.parse(document.querySelector("#data").textContent);
  const main = document.querySelector("main"), status = document.querySelector("[role=status]");
  function add(parent, tag, text) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    parent.append(el);
    return el;
  }
  function show(id, selected, focus) {
    const screen = sample.screens.find(s => s.id === id);
    main.replaceChildren();
    const heading = add(main, "h1", screen.title);
    heading.tabIndex = -1;
    if (screen.text) add(main, "p", screen.text);
    const search = screen.search && add(add(main, "label", "Search"), "input");
    if (search) {
      search.type = "search";
      search.autocomplete = "off";
      search.maxLength = 100;
      search.spellcheck = false;
      search.placeholder = "Filter choices";
      search.oninput = list;
    }
    const results = add(main, "div");
    function list() {
      const query = search ? search.value : "";
      const { choices } = action(screen, query);
      results.replaceChildren();
      if (!choices.length && search) add(results, "p", "No matches. Try another search.");
      for (const choice of choices) {
        const button = add(results, "button", choice.label);
        if (choice.detail) add(button, "span", choice.detail);
        button.setAttribute("aria-pressed", String(selected?.id === choice.id));
        button.onclick = () => {
          const result = action(screen, query, choice.id);
          if (result.destination !== id) return show(result.destination, result.selected, true);
          selected = result.selected;
          announce();
          for (const option of results.children) option.setAttribute("aria-pressed", String(option === button));
        };
      }
    }
    function announce() {
      status.textContent = selected ? `Selected · ${[selected.label, selected.detail].filter(Boolean).join(", ")}` : "Nothing selected";
    }
    announce();
    list();
    if (focus) heading.focus();
  }
  document.querySelector("header button").onclick = () => show(sample.start, null, true);
  show(sample.start);
}

const css = `
*{box-sizing:border-box}
body{margin:0;padding:clamp(16px,5vw,72px) 16px;background:#f2f4ee;color:#182e28;font:17px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}
article{max-width:36rem;margin:auto;background:#fff;border:1px solid #cfdad0;border-radius:24px;box-shadow:0 12px 48px #19302a0a}
header,main,footer{padding:clamp(18px,4vw,32px)}
header{display:flex;align-items:center;justify-content:space-between;color:#345447;font-size:.85rem;letter-spacing:.06em;padding-block:15px;border-bottom:1px solid #dae3da}
h1{margin:0 0 .5em;font-size:clamp(1.65rem,5vw,2.15rem);line-height:1.15;letter-spacing:-.025em}
p{color:#465c50;margin:.5em 0 1em}
label{display:block;font-size:.92rem;font-weight:600;margin:1.3em 0}
input,button{color:inherit;background:#fff;font:inherit;font-size:1rem;border:1px solid #9bafa3;border-radius:12px;padding:14px;min-height:44px}
input,main button{display:block;width:100%;margin-top:8px;text-align:left}
button{cursor:pointer;font-weight:600;overflow-wrap:anywhere}
header button{padding:8px 16px;border:0;background:#ecf4ef}
button span{display:block;font-weight:400;font-size:.94rem}
button:hover{background:#ecf4ef}
button[aria-pressed=true]{color:white;background:#155544}
:focus-visible{outline:3px solid #af5200;outline-offset:2px}
footer{border-top:1px solid #dae3da;color:#13503e;font-weight:600;padding-block:20px}
`;
const script = `(${openSample})(${action});`;
const hash = text => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

export function render(sample) {
  const data = JSON.stringify(sample).replaceAll("<", "\\u003c");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; script-src ${hash(script)}; style-src ${hash(css)}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Local sample</title><style>${css}</style></head>
<body><article><header>LOCAL SAMPLE<button>Reset</button></header>
<main></main><footer role="status"></footer></article>
<script id="data" type="application/json">${data}</script>
<script>${script}</script></body></html>`;
}
