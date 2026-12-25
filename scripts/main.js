import { BahtConverter } from "./converter.js";

const MODULE_ID = "cpr-baht-display";

const ENGLISH_PRICE_TERMS = /^(?:price|market price|cost|purchase price)\s*:?$/i;
const MONEY_VALUE = /^(?:€\$\s*)?(-?\d[\d,]*(?:\.\d+)?)\s*(?:eb|€\$)?$/i;
const PRICE_INLINE = /^(?:price|market price|cost)\s*:\s*(?:€\$\s*)?(-?\d[\d,]*(?:\.\d+)?)\s*(?:eb)?$/i;
const SKIP_SELECTOR = "[data-cpr-baht-injected], textarea, select, option, button, [contenteditable], .prosemirror, .editor-content, .journal-entry-content, .editor.prosemirror";
const WINDOW_SELECTOR = ".window-app, .app, .application, .cpr-sheet, .cyberpunk-red-core";

function isItemSheetBahtEnabled() {
  try {
    return Boolean(game.settings.get(MODULE_ID, "showBahtInItemSheet"));
  } catch (_e) {
    return true;
  }
}

function normalizeHex(val, fallback) {
  const s = (val || "").trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s)) return s;
  if (s.toLowerCase() === "transparent") return "transparent";
  return fallback;
}

function applyThemeVariables() {
  const root = document.documentElement;
  const preset = game.settings.get(MODULE_ID, "themePreset");
  const customText = normalizeHex(game.settings.get(MODULE_ID, "customTextColor"), "#ffd166");
  const customBg = normalizeHex(game.settings.get(MODULE_ID, "customBgColor"), "#14141c");
  const customBorder = normalizeHex(game.settings.get(MODULE_ID, "customBorderColor"), "#ffd166");

  if (preset === "sheet") {
    root.style.setProperty("--baht-color", "var(--cpr-text-normal, inherit)");
    root.style.setProperty("--baht-bg", "transparent");
    root.style.setProperty("--baht-border", "transparent");
  } else if (preset === "sheet-subtle") {
    root.style.setProperty("--baht-color", "var(--cpr-text-normal, inherit)");
    root.style.setProperty("--baht-bg", "rgba(0, 0, 0, 0.08)");
    root.style.setProperty("--baht-border", "var(--cpr-border-color, rgba(180, 0, 0, 0.35))");
  } else if (preset === "custom") {
    root.style.setProperty("--baht-color", customText);
    root.style.setProperty("--baht-bg", customBg);
    root.style.setProperty("--baht-border", customBorder);
  } else {
    root.style.setProperty("--baht-color", "#ffd166");
    root.style.setProperty("--baht-bg", "#14141c");
    root.style.setProperty("--baht-border", "#ffd166");
  }
}

function removeExistingItemSheetBadges(root) {
  if (!root) return;
  root.querySelectorAll("[data-cpr-baht-injected], .cpr-baht-item-row, .cpr-baht-item-dt, .cpr-baht-item-dd, .cpr-baht-item-inline, .cpr-baht-euro-suffix").forEach((el) => el.remove());
}

function cleanText(text) {
  return String(text ?? "").replace(/\s+/g, " ").trim();
}

function amountToNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || !value.trim()) return null;
  const cleaned = value.trim().replace(/,/g, "");
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function leafTextNodes(root, regex, limit = 1500) {
  const result = [];
  const doc = root?.ownerDocument;
  if (!doc?.createTreeWalker) return result;
  const walker = doc.createTreeWalker(root, globalThis.NodeFilter?.SHOW_TEXT ?? 4);
  let node;
  let seen = 0;
  while ((node = walker.nextNode()) && ++seen <= limit) {
    const parent = node.parentElement;
    if (!parent || parent.closest(SKIP_SELECTOR)) continue;
    const label = cleanText(node.nodeValue);
    if (label && regex.test(label)) result.push({ node, parent, label });
  }
  return result;
}

function getLocalValue(entry) {
  const parent = entry.parent;
  const near = [parent.nextElementSibling, parent.parentElement?.nextElementSibling];
  for (const element of near) {
    if (!element || element.closest(SKIP_SELECTOR)) continue;
    const inputEl = element.matches?.("input") ? element : element.querySelector?.("input");
    if (inputEl) {
      const n = amountToNumber(inputEl.value);
      if (n !== null) return n;
    }
    const match = cleanText(element.textContent).match(MONEY_VALUE);
    if (match) return amountToNumber(match[1]);
  }
  const inParent = cleanText(parent.textContent).match(PRICE_INLINE);
  if (inParent) return amountToNumber(inParent[1]);
  return null;
}

function priceLineAnchor(element) {
  if (!(element instanceof HTMLElement)) return null;
  let candidate = element;
  for (let i = 0; i < 4 && candidate.parentElement; i++) {
    const parent = candidate.parentElement;
    const text = cleanText(parent.textContent);
    if (/\bcategory\s*:/i.test(text) || text.length > 145 || parent.matches("table, tbody, form, .window-content")) break;
    if (/\b(?:price|market price|cost)\s*:/i.test(text)) candidate = parent;
    else break;
  }
  return candidate;
}

function extractItemPriceFromDocument(item) {
  if (!item?.system) return null;
  const p = item.system.price;
  if (typeof p === "number" && Number.isFinite(p)) return p;
  if (p && typeof p === "object") {
    for (const key of ["market", "cost", "value", "amount", "base"]) {
      const n = amountToNumber(p[key]);
      if (n !== null) return n;
    }
  }
  return null;
}

function createBadge(ebValue, { applyModifier = false, extraClass = "", includeSymbol = true } = {}) {
  const badge = document.createElement("span");
  badge.classList.add("cpr-baht-tag");
  if (extraClass) badge.classList.add(extraClass);
  const formatted = BahtConverter.formatBadge(ebValue, { applyModifier });
  badge.textContent = includeSymbol ? formatted : formatted.replace(/\s*฿$/, "");
  return badge;
}

function isPriceInputElement(el) {
  if (!(el instanceof HTMLInputElement)) return false;
  const type = (el.type || "").toLowerCase();
  if (["checkbox", "radio", "hidden", "button", "submit", "reset", "file", "color", "range"].includes(type)) {
    return false;
  }
  const attrs = [
    el.getAttribute("name") || "",
    el.getAttribute("data-field") || "",
    el.getAttribute("data-dtype") || "",
    el.id || "",
    el.className || ""
  ].join(" ");
  return /price/i.test(attrs);
}

function findPriceInputs(root) {
  const candidates = [...root.querySelectorAll("input")];
  return candidates.filter((inp) => isPriceInputElement(inp));
}

function isCompendiumWindow(root) {
  if (!(root instanceof HTMLElement)) return false;
  const text = root.textContent || "";
  if (/\bImport\b/.test(text) && root.querySelector('[class*="import"], button')) return true;
  if (root.closest(".compendium, [data-pack], .pack-sheet") || root.matches(".compendium, [data-pack], .pack-sheet")) {
    return true;
  }
  const headerText = root.querySelector(".window-header")?.textContent || "";
  return /Import/i.test(headerText);
}

function formatCompendiumBadgeText(ebAmount) {
  const baht = BahtConverter.ebToBaht(ebAmount, { applyModifier: true });
  const mode = game.settings.get(MODULE_ID, "displayMode");
  if (mode === "baht-plain") return `${baht.toLocaleString("th-TH")} ฿`;
  if (mode === "inline") return `${Number(ebAmount || 0).toLocaleString("en-US")} eb / ${baht.toLocaleString("th-TH")} ฿`;
  if (mode === "eb-paren") return `${Number(ebAmount || 0).toLocaleString("en-US")} eb (${baht.toLocaleString("th-TH")} ฿)`;
  return `≈ ${baht.toLocaleString("th-TH")} ฿`;
}

function insertBahtAfterAnchor(anchor, key, ebAmount, { compactNumberOnly = false } = {}) {
  if (!(anchor instanceof HTMLElement) || anchor.closest("[data-cpr-baht-injected]")) return false;
  const parent = anchor.parentElement;
  if (!parent) return false;

  const badgeText = compactNumberOnly
    ? formatCompendiumBadgeText(ebAmount)
    : BahtConverter.formatBadge(ebAmount, { applyModifier: true });

  if (anchor.tagName === "TR") {
    const existingTr = parent.querySelector(`tr[data-cpr-baht-injected="${key}"]`);
    if (existingTr) {
      const td1 = existingTr.children[0];
      const badgeEl = existingTr.querySelector(".cpr-baht-tag");
      if (td1) td1.textContent = compactNumberOnly ? "" : "฿:";
      if (badgeEl) badgeEl.textContent = badgeText;
      return true;
    }
    const newTr = anchor.ownerDocument.createElement("tr");
    newTr.classList.add("cpr-baht-item-row");
    newTr.setAttribute("data-cpr-baht-injected", key);
    const td1 = anchor.ownerDocument.createElement("td");
    td1.textContent = compactNumberOnly ? "" : "฿:";
    const td2 = anchor.ownerDocument.createElement("td");
    td2.style.textAlign = "right";
    const badge = createBadge(ebAmount, { applyModifier: true, extraClass: "cpr-baht-item-val" });
    badge.textContent = badgeText;
    td2.appendChild(badge);
    newTr.appendChild(td1);
    newTr.appendChild(td2);
    anchor.insertAdjacentElement("afterend", newTr);
    return true;
  }

  const existingDiv = parent.querySelector(`:scope > [data-cpr-baht-injected="${key}"]`);
  if (existingDiv) {
    const lbl = existingDiv.querySelector(".cpr-baht-item-label");
    const badgeEl = existingDiv.querySelector(".cpr-baht-tag");
    if (lbl) lbl.textContent = compactNumberOnly ? "" : "฿:";
    if (badgeEl) badgeEl.textContent = badgeText;
    return true;
  }

  const bahtRow = anchor.ownerDocument.createElement(anchor.tagName === "LI" ? "li" : "div");
  bahtRow.classList.add("cpr-baht-item-row");
  bahtRow.setAttribute("data-cpr-baht-injected", key);
  if (!compactNumberOnly) {
    const label = anchor.ownerDocument.createElement("span");
    label.classList.add("cpr-baht-item-label");
    label.textContent = "฿:";
    bahtRow.appendChild(label);
  }
  const val = createBadge(ebAmount, { applyModifier: true, extraClass: "cpr-baht-item-val" });
  val.textContent = badgeText;
  bahtRow.appendChild(val);
  anchor.insertAdjacentElement("afterend", bahtRow);
  return true;
}

function updateInputInlineBaht(input, ebAmount, { isCompendium = false } = {}) {
  if (!(input instanceof HTMLInputElement)) return;
  const doc = input.ownerDocument;
  const parent = input.parentElement;

  parent?.querySelectorAll('[data-cpr-baht-injected="settings-euro-suffix"]').forEach((el) => el.remove());

  let badge = input.nextElementSibling;
  if (!badge || !badge.matches?.('[data-cpr-baht-injected="settings-price-inline"]')) {
    parent?.querySelectorAll('[data-cpr-baht-injected="settings-price-inline"]').forEach((el) => el.remove());
    badge = doc.createElement("span");
    badge.classList.add("cpr-baht-tag", "cpr-baht-item-inline");
    badge.setAttribute("data-cpr-baht-injected", "settings-price-inline");
    input.insertAdjacentElement("afterend", badge);
  }
  const nextText = isCompendium
    ? formatCompendiumBadgeText(ebAmount)
    : BahtConverter.formatBadge(ebAmount, { applyModifier: true });
  if (badge.textContent !== nextText) badge.textContent = nextText;
}


function injectItemHeaderPriceValueBaht(root, item = null) {
  try {
    if (!(root instanceof HTMLElement)) return;
    const enabled = typeof isItemSheetBahtEnabled === "function" ? isItemSheetBahtEnabled() : true;
    const rate = Number(game?.settings?.get?.("cpr-baht-display", "bahtPerEb")) || 10;
    const docPrice = typeof extractItemPriceFromDocument === "function" ? extractItemPriceFromDocument(item) : null;

    const targets = [...root.querySelectorAll(".item-header-price-value")].filter(
      (el) => !el.closest?.(".window-header,header.window-header,.sheet.actor,.cpr.actor,.ledger,.eurobucks-ledger,.settings,input,select,textarea,button")
    );

    for (const el of targets) {
      const existing = el.querySelector?.('[data-cpr-baht-injected="item-header-price-value"]');
      if (!enabled) {
        existing?.remove();
        continue;
      }

      const rawText = (el.textContent || "").replace(/\s+/g, " ").trim();
      const match = rawText.match(/(-?\d[\d,]*(?:\.\d+)?)\s*EB/i);
      const eb = match ? Number(match[1].replace(/,/g, "")) : docPrice;
      if (!Number.isFinite(eb)) continue;

      const baht = Math.round(eb * rate);
      const label = `฿${baht.toLocaleString("en-US")}`;

      if (existing) {
        if (existing.textContent !== label) existing.textContent = label;
        continue;
      }

      const badge = document.createElement("span");
      badge.className = "cpr-baht-tag cpr-baht-item-header-price-value-badge";
      badge.setAttribute("data-cpr-baht-injected", "item-header-price-value");
      badge.textContent = label;
      el.append(" ", badge);
    }
  } catch (err) {
    console.warn("cpr-baht-display | price-value sync skipped:", err);
  }
}

function injectItemSheetBaht(root, item = null) {
  injectItemHeaderPriceValueBaht(root, item);
  if (!(root instanceof HTMLElement)) return;
  if (!isItemSheetBahtEnabled()) {
    removeExistingItemSheetBadges(root);
    return;
  }

  const docPrice = extractItemPriceFromDocument(item);
  const compactNumberOnly = isCompendiumWindow(root);

  const priceInputs = findPriceInputs(root);
  const handledInputRows = new Set();

  for (const input of priceInputs) {
    const currentAmount = amountToNumber(input.value) ?? docPrice ?? 0;
    updateInputInlineBaht(input, currentAmount, { isCompendium: compactNumberOnly });

    if (!input.dataset.cprBahtInputBound) {
      input.dataset.cprBahtInputBound = "1";
      input.addEventListener("input", () => {
        const val = amountToNumber(input.value) ?? 0;
        updateInputInlineBaht(input, val, { isCompendium: compactNumberOnly });
      });
    }

    const row = input.closest("tr, li, .form-group, .item-stat, .price-field");
    if (row) handledInputRows.add(row);
  }

  root.querySelectorAll('[data-cpr-baht-injected^="item-price-line-"]').forEach((el) => {
    const prevRow = el.previousElementSibling;
    const hasInputInPrev = prevRow?.querySelector?.("input") || handledInputRows.has(prevRow);
    if (hasInputInPrev) {
      el.remove();
    }
  });

  const entries = [
    ...leafTextNodes(root, PRICE_INLINE, 1500),
    ...leafTextNodes(root, ENGLISH_PRICE_TERMS, 1500)
  ];

  const seenAnchors = new Set();
  let idx = 0;

  for (const entry of entries) {
    const inlineMatch = entry.label.match(PRICE_INLINE) ?? cleanText(entry.parent.textContent).match(PRICE_INLINE);
    const localVal = getLocalValue(entry);
    const amount = inlineMatch ? amountToNumber(inlineMatch[1]) : (localVal ?? docPrice);
    if (amount === null) continue;

    let anchor = priceLineAnchor(entry.parent);
    if (!anchor) continue;

    const containerWithInput = anchor.matches?.("tr, li, .form-group, .item-stat, .price-field")
      ? anchor
      : anchor.closest?.("tr, li, .form-group, .item-stat, .price-field");
    if (
      (containerWithInput && (handledInputRows.has(containerWithInput) || findPriceInputs(containerWithInput).length > 0)) ||
      findPriceInputs(anchor).length > 0
    ) {
      continue;
    }

    if (ENGLISH_PRICE_TERMS.test(entry.label)) {
      const following = entry.parent.nextElementSibling;
      if (following && MONEY_VALUE.test(cleanText(following.textContent)) && following.parentElement === anchor?.parentElement) {
        anchor = following;
      }
    }

    if (seenAnchors.has(anchor)) continue;
    seenAnchors.add(anchor);

    idx += 1;
    insertBahtAfterAnchor(anchor, `item-price-line-${idx}`, amount, { compactNumberOnly });
  }
}

/**
 * 1. หน้าต่าง Character Sheet
 */
function injectActorSheetBaht(root, actor = null) {
  if (!(root instanceof HTMLElement)) return;
  const ebWealth = Number(actor?.system?.wealth?.value ?? 0);
  const layoutMode = game.settings.get(MODULE_ID, "characterLayout");

  if (layoutMode === "replace-search") {
    const searchInput = root.querySelector('input[placeholder*="Search skills"], input[placeholder*="Search"]');
    if (searchInput && !root.querySelector(".cpr-baht-search-slot")) {
      const searchContainer = searchInput.parentElement;
      if (searchContainer) {
        searchContainer.innerHTML = "";
        searchContainer.classList.add("cpr-baht-search-slot");
        const badge = createBadge(ebWealth, { extraClass: "cpr-baht-search-value" });
        searchContainer.appendChild(badge);
      }
    }
    return;
  }

  const nodes = root.querySelectorAll("div, span, a, label");
  let ebNode = null;
  for (const el of nodes) {
    if (el.children.length === 0 && /^[\d,]+\s*eb$/i.test((el.textContent || "").trim())) {
      ebNode = el;
      break;
    }
  }
  if (!ebNode) return;

  const parentBox = ebNode.parentElement?.parentElement || ebNode.parentElement;
  if (!parentBox || parentBox.querySelector(".cpr-baht-char-clean")) return;

  let labelNode = null;
  for (const el of parentBox.querySelectorAll("div, span, label, h1, h2, h3, strong")) {
    if (el.children.length === 0 && /^Eurobucks$/i.test((el.textContent || "").trim())) {
      labelNode = el;
      break;
    }
  }

  if (labelNode) {
    labelNode.textContent = BahtConverter.formatEb(ebWealth);
    labelNode.classList.add("cpr-baht-eb-replaced-label");
    ebNode.textContent = BahtConverter.formatBadge(ebWealth);
    ebNode.classList.add("cpr-baht-tag", "cpr-baht-char-clean");
  }
}

/**
 * 2. หน้าต่าง Eurobucks Ledger:
 *    - ลดขนาดคำว่า "Eurobucks" ให้เล็กลงเพื่อไม่ให้หลุดกรอบ
 *    - ย้ายป้ายค่าเงินบาทมาอยู่บรรทัดเดียวกันกับยอดเงิน eb เพียงป้ายเดียว
 */
function injectLedgerBaht(root, actor = null) {
  if (!(root instanceof HTMLElement)) return;

  // ล้าง badge และตัวห่อเก่าของ Ledger ให้เกลี้ยงก่อนเสมอ
  root.querySelectorAll('[data-cpr-baht-injected="ledger-baht-badge"], .cpr-baht-ledger-inline, .cpr-baht-ledger-right-badge').forEach((el) => el.remove());

  root.querySelectorAll(".cpr-baht-ledger-eb-row").forEach((wrap) => {
    while (wrap.firstChild) {
      const child = wrap.firstChild;
      if (child.matches?.(".cpr-baht-ledger-inline, .cpr-baht-ledger-right-badge, [data-cpr-baht-injected]")) {
        child.remove();
      } else {
        wrap.parentNode?.insertBefore(child, wrap);
      }
    }
    wrap.remove();
  });

  // ลดขนาดหัวข้อ "Eurobucks" เพื่อไม่ให้หลุดกรอบ
  const headingCandidates = [...root.querySelectorAll("div, span, h1, h2, h3, h4, label, p")];
  for (const h of headingCandidates) {
    if (h.closest("[data-cpr-baht-injected]")) continue;
    if (h.children.length === 0 && /^Eurobucks$/i.test((h.textContent || "").trim())) {
      h.classList.add("cpr-baht-ledger-title-compact");
    }
  }

  // หาข้อความยอด eb หลักในหน้าต่าง Ledger แล้ววาง badge ไว้บรรทัดเดียวกันข้างยอด eb เพียงอันเดียว
  for (const el of headingCandidates) {
    if (el.closest("[data-cpr-baht-injected]")) continue;
    const text = (el.textContent || "").trim();
    if (/^[\d,]+\s*eb$/i.test(text) && el.children.length === 0) {
      const valFromText = (actor?.system?.wealth?.value !== undefined && actor?.system?.wealth?.value !== null)
        ? Number(actor.system.wealth.value) || 0
        : (Number(text.replace(/[^\d]/g, "")) || 0);

      const container = el.parentElement;
      if (container) {
        container.classList.add("cpr-baht-ledger-box-fix");
      }

      // ลบป้ายซ้ำที่อาจอยู่ต่อท้ายในระดับพี่น้องออกก่อน
      let next = el.nextElementSibling;
      while (next) {
        const after = next.nextElementSibling;
        if (next.matches?.(".cpr-baht-tag, .cpr-baht-ledger-inline, [data-cpr-baht-injected]")) {
          next.remove();
        }
        next = after;
      }

      // ห่อยอด eb กับป้ายค่าเงินบาทให้อยู่บรรทัดเดียวกัน (row)
      const rowWrap = document.createElement("div");
      rowWrap.classList.add("cpr-baht-ledger-eb-row");
      rowWrap.setAttribute("data-cpr-baht-injected", "ledger-eb-row");
      el.parentNode.insertBefore(rowWrap, el);
      rowWrap.appendChild(el);
      el.classList.add("cpr-baht-ledger-eb-value");

      const badge = createBadge(valFromText, { extraClass: "cpr-baht-ledger-inline" });
      badge.setAttribute("data-cpr-baht-injected", "ledger-baht-badge");
      rowWrap.appendChild(badge);
      return;
    }
  }
}

function resolveRootElement(html) {
  if (!html) return null;
  if (html instanceof HTMLElement) return html;
  if (Array.isArray(html) && html[0] instanceof HTMLElement) return html[0];
  if (html[0] instanceof HTMLElement) return html[0];
  return null;
}

function findItemFromAppOrWindow(winEl, app) {
  if (app?.item) return app.item;
  if (app?.object?.documentName === "Item") return app.object;
  if (app?.actor?.items && app?.options?.itemId) {
    return app.actor.items.get(app.options.itemId) || null;
  }

  const itemIdAttr = winEl?.dataset?.itemId || winEl?.querySelector("[data-item-id]")?.dataset?.itemId;
  if (itemIdAttr && ui.windows) {
    for (const w of Object.values(ui.windows)) {
      if (w?.actor?.items?.get(itemIdAttr)) {
        return w.actor.items.get(itemIdAttr);
      }
    }
  }

  const appId = winEl?.dataset?.appid || winEl?.id?.replace(/^app-/, "");
  if (appId && ui.windows?.[appId]) {
    const w = ui.windows[appId];
    if (w.item) return w.item;
    if (w.object?.documentName === "Item") return w.object;
    if (w.actor?.items && w.options?.itemId) {
      return w.actor.items.get(w.options.itemId) || null;
    }
  }
  return null;
}

function isLedgerWindow(winEl, app = null) {
  if (!(winEl instanceof HTMLElement)) return false;
  const title = app?.title || app?.options?.title || winEl.querySelector(".window-header")?.textContent || "";
  return /Eurobucks Ledger|Ledger/i.test(title) || winEl.classList?.contains("cpr-ledger");
}

const appMap = new WeakMap();
const pendingWindows = new Set();
let rafScheduled = false;

function scheduleWindowScan(el) {
  if (!(el instanceof HTMLElement)) return;
  const winEl = el.closest(WINDOW_SELECTOR) ?? (el.matches(WINDOW_SELECTOR) ? el : null);
  if (!winEl) return;
  pendingWindows.add(winEl);
  if (rafScheduled) return;
  rafScheduled = true;
  requestAnimationFrame(() => {
    rafScheduled = false;
    const list = [...pendingWindows];
    pendingWindows.clear();
    for (const wEl of list) {
      if (!wEl.isConnected) continue;
      const app = appMap.get(wEl) ?? null;
      if (isLedgerWindow(wEl, app)) {
        injectLedgerBaht(wEl, app?.actor ?? app?.object);
        continue;
      }
      const item = findItemFromAppOrWindow(wEl, app);
      injectItemSheetBaht(wEl, item);
      if (app?.actor && !app?.item) {
        injectActorSheetBaht(wEl, app.actor);
      }
    }
  });
}

function scanAll() {
  if (ui.windows) {
    for (const app of Object.values(ui.windows)) {
      const root = app?.element ? resolveRootElement(app.element) : null;
      if (!root) continue;
      const winEl = root.closest(WINDOW_SELECTOR) ?? root;
      appMap.set(winEl, app);
      if (isLedgerWindow(winEl, app)) {
        injectLedgerBaht(winEl, app?.actor ?? app?.object);
        continue;
      }
      if (app.actor && !app.item) {
        injectActorSheetBaht(winEl, app.actor);
      }
      if (app.item || app.object?.documentName === "Item" || app.constructor?.name === "CPRItemSheet") {
        injectItemSheetBaht(winEl, app.item ?? app.object);
      }
    }
  }

  for (const winEl of document.querySelectorAll(WINDOW_SELECTOR)) {
    if (isLedgerWindow(winEl, appMap.get(winEl) ?? null)) {
      injectLedgerBaht(winEl, appMap.get(winEl)?.actor ?? appMap.get(winEl)?.object);
      continue;
    }
    if (/Price:/i.test(winEl.textContent || "")) {
      injectItemSheetBaht(winEl, findItemFromAppOrWindow(winEl, appMap.get(winEl) ?? null));
    }
  }
}

function installDomObserver() {
  if (!document.body || document.body.dataset.cprBahtObserver === "1") return;
  document.body.dataset.cprBahtObserver = "1";
  const observer = new MutationObserver((records) => {
    for (const rec of records) {
      const targetEl = rec.target?.nodeType === 3 ? rec.target.parentElement : rec.target;
      if (!(targetEl instanceof HTMLElement)) continue;
      if (targetEl.closest("[data-cpr-baht-injected]")) continue;
      scheduleWindowScan(targetEl);
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true });
}

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, "ebToBahtRate", {
    name: "อัตราแลกเปลี่ยน (1 eb = ? ฿)",
    hint: "ค่าเริ่มต้นของเซตติ้งคือ 10 (1 eb = 10 ฿)",
    scope: "world",
    config: true,
    type: Number,
    default: 10,
    onChange: () => {
      document.querySelectorAll("[data-cpr-baht-injected]").forEach((el) => el.remove());
      scanAll();
    }
  });

  game.settings.register(MODULE_ID, "priceModifierPercent", {
    name: "ตัวปรับราคาตลาด / การต่อรอง (%)",
    hint: "ใช้สำหรับปรับราคาเพิ่มเติมชั่วคราว เช่น +10% หรือ +20%",
    scope: "world",
    config: true,
    type: Number,
    default: 0,
    onChange: () => {
      document.querySelectorAll("[data-cpr-baht-injected]").forEach((el) => el.remove());
      scanAll();
    }
  });

  game.settings.register(MODULE_ID, "showBahtInItemSheet", {
    name: "แสดงค่าเงินบาทในหน้า Item Sheet",
    hint: "เปิดหรือปิดการแสดงบรรทัดค่าเงินบาท (฿) ในหน้าต่างไอเทม (ทั้งจาก Character Sheet และ Compendium)",
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
    onChange: (enabled) => {
      if (!enabled) {
        removeExistingItemSheetBadges(document);
      } else {
        scanAll();
      }
    }
  });

  game.settings.register(MODULE_ID, "displayMode", {
    name: "รูปแบบข้อความเงินบาท",
    scope: "client",
    config: true,
    type: String,
    choices: {
      "baht-only": "≈ 1,000 ฿",
      "baht-plain": "1,000 ฿ (สั้น กระชับ)",
      "eb-paren": "100 eb (1,000 ฿)",
      "inline": "100 eb / 1,000 ฿"
    },
    default: "baht-only",
    onChange: () => {
      document.querySelectorAll("[data-cpr-baht-injected]").forEach((el) => el.remove());
      scanAll();
    }
  });

  game.settings.register(MODULE_ID, "characterLayout", {
    name: "การจัดวางช่อง Eurobucks บน Character Sheet",
    hint: "เลือกวิธีแสดงค่าเงินบาทเพื่อไม่ให้ล้นกรอบด้านซ้าย",
    scope: "client",
    config: true,
    type: String,
    choices: {
      "replace-label": "แทนคำว่า Eurobucks ด้วยยอด eb และโชว์ ฿ แทนที่เดิม (แนะนำ)",
      "replace-search": "เปลี่ยนช่อง Search skills, gear, etc. เป็นการโชว์ค่าเงินบาทแทน"
    },
    default: "replace-label"
  });

  game.settings.register(MODULE_ID, "themePreset", {
    name: "ธีมสีของป้ายเงินบาท",
    hint: "เลือกให้กลืนไปกับ Character Sheet หรือใช้สีที่กำหนดเอง",
    scope: "client",
    config: true,
    type: String,
    choices: {
      "sheet": "ตามธีม Character Sheet (พื้นหลังโปร่งใส ไม่มีกรอบ)",
      "sheet-subtle": "ตามธีม Character Sheet (มีกรอบบางๆ)",
      "cyber-gold": "Cyber Gold (พื้นเข้ม ตัวอักษรทอง)",
      "custom": "กำหนดสีเอง (ใช้รหัสสี #Hex ด้านล่าง)"
    },
    default: "sheet",
    onChange: () => applyThemeVariables()
  });

  game.settings.register(MODULE_ID, "customTextColor", {
    name: "[กำหนดสีเอง] สีตัวอักษร (#Hex)",
    hint: "เช่น #ffd166, #ffffff, #ff0000 (ใช้เมื่อเลือกธีม Custom)",
    scope: "client",
    config: true,
    type: String,
    default: "#ffd166",
    onChange: () => applyThemeVariables()
  });

  game.settings.register(MODULE_ID, "customBgColor", {
    name: "[กำหนดสีเอง] สีพื้นหลัง (#Hex)",
    hint: "เช่น #14141c, #000000 หรือ #00000000 (โปร่งใส)",
    scope: "client",
    config: true,
    type: String,
    default: "#14141c",
    onChange: () => applyThemeVariables()
  });

  game.settings.register(MODULE_ID, "customBorderColor", {
    name: "[กำหนดสีเอง] สีเส้นขอบ (#Hex)",
    hint: "เช่น #ffd166, #ff0000 หรือ #00000000 (โปร่งใส)",
    scope: "client",
    config: true,
    type: String,
    default: "#ffd166",
    onChange: () => applyThemeVariables()
  });
});

Hooks.once("ready", () => {
  applyThemeVariables();
  installDomObserver();
  scanAll();
});

const actorHandler = (app, html) => {
  const root = resolveRootElement(html);
  if (!root) return;
  const winEl = root.closest(WINDOW_SELECTOR) ?? root;
  appMap.set(winEl, app);
  if (isLedgerWindow(winEl, app)) {
    injectLedgerBaht(winEl, app?.actor ?? app?.object);
    return;
  }
  injectActorSheetBaht(winEl, app.actor);
  scheduleWindowScan(winEl);
};
Hooks.on("renderActorSheet", actorHandler);
Hooks.on("renderCPRActorSheet", actorHandler);

const itemHandler = (app, html) => {
  const root = resolveRootElement(html);
  if (!root) return;
  const winEl = root.closest(WINDOW_SELECTOR) ?? root;
  appMap.set(winEl, app);
  const item = findItemFromAppOrWindow(winEl, app);
  injectItemSheetBaht(winEl, item);
  scheduleWindowScan(winEl);
};
Hooks.on("renderItemSheet", itemHandler);
Hooks.on("renderCPRItemSheet", itemHandler);

const ledgerHookHandler = (app, html) => {
  const root = resolveRootElement(html);
  if (!root) return;
  const winEl = root.closest(WINDOW_SELECTOR) ?? root;
  appMap.set(winEl, app);
  if (isLedgerWindow(winEl, app)) {
    injectLedgerBaht(winEl, app?.actor ?? app?.object);
  }
};
Hooks.on("renderApplication", ledgerHookHandler);
Hooks.on("renderFormApplication", ledgerHookHandler);

Hooks.on("renderApplicationV2", (app, element) => {
  try {
    const root = typeof resolveRootElement === "function"
      ? resolveRootElement(element)
      : (element instanceof HTMLElement ? element : element?.[0]);
    const item = typeof findItemFromAppOrWindow === "function"
      ? findItemFromAppOrWindow(app, root)
      : (app?.document ?? app?.item ?? null);
    if (root instanceof HTMLElement) {
      injectItemHeaderPriceValueBaht(root, item);
      if (typeof injectItemSheetBaht === "function") injectItemSheetBaht(root, item);
    }
  } catch (err) {
    console.warn("cpr-baht-display | renderApplicationV2 skipped:", err);
  }
});


function syncAllItemHeaderPriceValueBaht(root = document.body, item = null) {
  try {
    if (!(root instanceof HTMLElement)) return;
    if (typeof injectItemHeaderPriceValueBaht === "function") {
      injectItemHeaderPriceValueBaht(root, item);
    }
  } catch (err) {
    console.warn("cpr-baht-display | syncAllItemHeaderPriceValueBaht skipped:", err);
  }
}

Hooks.once("ready", () => {
  try {
    syncAllItemHeaderPriceValueBaht(document.body);
    let timer = null;
    const obs = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          if (node.matches?.(".item-header-price-value") || node.querySelector?.(".item-header-price-value")) {
            clearTimeout(timer);
            timer = setTimeout(() => syncAllItemHeaderPriceValueBaht(document.body), 40);
            return;
          }
        }
      }
    });
    if (document.body) {
      obs.observe(document.body, { childList: true, subtree: true });
    }
  } catch (err) {
    console.warn("cpr-baht-display | price-value observer skipped:", err);
  }
});


function collectPriceValueTargets(root) {
  const results = [];
  const visited = new Set();
  const skipAncestors = ".window-header, header.window-header, input, select, textarea, button";

  function walk(node) {
    if (!node || visited.has(node)) return;
    visited.add(node);

    if (node instanceof Element) {
      if (node.matches?.(".item-header-price-value") && !node.closest?.(skipAncestors)) {
        results.push(node);
      }
      if (node.shadowRoot) {
        walk(node.shadowRoot);
      }
    }

    const children = node.children || node.childNodes || [];
    for (const child of children) {
      if (child instanceof Element || child instanceof ShadowRoot) {
        walk(child);
      }
    }
  }

  walk(root);
  return results;
}

function forceHeaderPriceValueBahtEverywhere(root = document.body, item = null) {
  try {
    if (!root) return;
    const enabled = typeof isItemSheetBahtEnabled === "function" ? isItemSheetBahtEnabled() : true;
    const rate = Number(game?.settings?.get?.("cpr-baht-display", "bahtPerEb")) || 10;
    const docPrice = typeof extractItemPriceFromDocument === "function" ? extractItemPriceFromDocument(item) : null;

    const targets = collectPriceValueTargets(root);
    for (const el of targets) {
      const parent = el.parentElement;
      const sibling = el.nextElementSibling?.matches?.('[data-cpr-baht-injected="header-price-value-v24"]')
        ? el.nextElementSibling
        : null;
      const inside = el.querySelector?.('[data-cpr-baht-injected="header-price-value-v24"]');

      if (!enabled) {
        sibling?.remove();
        inside?.remove();
        continue;
      }

      const rawText = (el.textContent || "").replace(/\s+/g, " ").trim();
      const match = rawText.match(/(-?\d[\d,]*(?:\.\d+)?)\s*EB/i);
      const eb = match ? Number(match[1].replace(/,/g, "")) : docPrice;
      if (!Number.isFinite(eb)) continue;

      const baht = Math.round(eb * rate);
      const label = `≈ ${baht.toLocaleString("en-US")} ฿`;

      // Prefer placing right after .item-header-price-value inside .item-header-body .item-header-price
      if (parent?.matches?.(".item-header-price")) {
        inside?.remove();
        if (sibling) {
          if (sibling.textContent !== label) sibling.textContent = label;
          continue;
        }
        const badge = document.createElement("span");
        badge.className = "cpr-baht-tag cpr-baht-header-price-v24";
        badge.setAttribute("data-cpr-baht-injected", "header-price-value-v24");
        badge.textContent = label;
        el.insertAdjacentElement("afterend", badge);
      } else {
        sibling?.remove();
        if (inside) {
          if (inside.textContent !== label) inside.textContent = label;
          continue;
        }
        const badge = document.createElement("span");
        badge.className = "cpr-baht-tag cpr-baht-header-price-v24";
        badge.setAttribute("data-cpr-baht-injected", "header-price-value-v24");
        badge.textContent = label;
        el.append(" ", badge);
      }
    }
  } catch (err) {
    console.warn("cpr-baht-display | v24 header price-value sync skipped:", err);
  }
}

Hooks.once("ready", () => {
  try {
    forceHeaderPriceValueBahtEverywhere(document.body);
    const interval = setInterval(() => {
      try {
        forceHeaderPriceValueBahtEverywhere(document.body);
      } catch {}
    }, 500);
    setTimeout(() => clearInterval(interval), 15000);
  } catch {}
});


function injectEmbeddedItemHeaderBaht(root = document.body) {
  try {
    if (!root) return;
    const enabled = typeof isItemSheetBahtEnabled === "function" ? isItemSheetBahtEnabled() : true;
    const rate = Number(game?.settings?.get?.("cpr-baht-display", "bahtPerEb")) || 10;

    const candidates = typeof collectPriceValueTargets === "function"
      ? collectPriceValueTargets(root)
      : [...root.querySelectorAll(".item-header-price-value")];

    // Also include .item-header-body .item-header-price when .item-header-price-value is nested or text-only
    const headerPrices = [...root.querySelectorAll(".item-header-body .item-header-price")];
    for (const hp of headerPrices) {
      const pv = hp.querySelector?.(".item-header-price-value") || hp;
      if (!candidates.includes(pv)) candidates.push(pv);
    }

    for (const el of candidates) {
      if (!(el instanceof Element)) continue;
      if (el.closest?.(".window-header, header.window-header, input, select, textarea, button")) continue;

      const existing = el.parentElement?.querySelector?.('[data-cpr-baht-injected="embedded-header-v25"]')
        || el.querySelector?.('[data-cpr-baht-injected="embedded-header-v25"]');

      if (!enabled) {
        existing?.remove();
        continue;
      }

      const raw = (el.textContent || "").replace(/\s+/g, " ").trim();
      const match = raw.match(/(-?\d[\d,]*(?:\.\d+)?)\s*EB/i);
      if (!match) continue;

      const eb = Number(match[1].replace(/,/g, ""));
      if (!Number.isFinite(eb)) continue;

      const label = `≈ ${Math.round(eb * rate).toLocaleString("en-US")} ฿`;
      if (existing) {
        if (existing.textContent !== label) existing.textContent = label;
        continue;
      }

      const badge = document.createElement("span");
      badge.className = "cpr-baht-tag cpr-baht-embedded-header-v25";
      badge.setAttribute("data-cpr-baht-injected", "embedded-header-v25");
      badge.textContent = label;

      const host = el.matches?.(".item-header-price-value") ? el : (el.querySelector?.(".item-header-price-value") || el);
      host.append(" ", badge);
    }
  } catch (err) {
    console.warn("cpr-baht-display | v25 embedded header skipped:", err);
  }
}

Hooks.on("renderItemSheet", (app, html) => {
  const root = html instanceof HTMLElement ? html : html?.[0];
  setTimeout(() => injectEmbeddedItemHeaderBaht(root || document.body), 20);
});

Hooks.on("renderCPRItemSheet", (app, html) => {
  const root = html instanceof HTMLElement ? html : html?.[0];
  setTimeout(() => injectEmbeddedItemHeaderBaht(root || document.body), 20);
});

Hooks.on("renderApplicationV2", (app, element) => {
  const root = element instanceof HTMLElement ? element : element?.[0];
  setTimeout(() => injectEmbeddedItemHeaderBaht(root || document.body), 20);
});

Hooks.once("ready", () => {
  injectEmbeddedItemHeaderBaht(document.body);
  const timer = setInterval(() => {
    try { injectEmbeddedItemHeaderBaht(document.body); } catch {}
  }, 400);
  setTimeout(() => clearInterval(timer), 20000);
});


function injectExactItemHeaderPriceBaht(root = document.body) {
  try {
    if (!root) return;
    const enabled = typeof isItemSheetBahtEnabled === "function" ? isItemSheetBahtEnabled() : true;
    const rate = Number(game?.settings?.get?.("cpr-baht-display", "bahtPerEb")) || 10;

    const containers = [...root.querySelectorAll(".item-header-price")].filter(
      (el) => !el.closest?.(".window-header, header.window-header, input, select, textarea, button")
    );

    for (const container of containers) {
      const valEl = container.querySelector(".item-header-price-value");
      const catEl = container.querySelector(".item-header-price-category");
      const existing = container.querySelector('[data-cpr-baht-injected="exact-header-price-v26"]');

      if (!enabled) {
        existing?.remove();
        continue;
      }

      const rawVal = (valEl?.textContent || container.textContent || "").replace(/\s+/g, " ").trim();
      const match = rawVal.match(/(-?\d[\d,]*(?:\.\d+)?)\s*eb/i) || rawVal.match(/(-?\d[\d,]*(?:\.\d+)?)/);
      if (!match) continue;

      const eb = Number(match[1].replace(/,/g, ""));
      if (!Number.isFinite(eb)) continue;

      const label = `≈ ${Math.round(eb * rate).toLocaleString("en-US")} ฿`;

      if (existing) {
        if (existing.textContent !== label) existing.textContent = label;
        continue;
      }

      const badge = document.createElement("span");
      badge.className = "cpr-baht-tag cpr-baht-exact-header-v26";
      badge.setAttribute("data-cpr-baht-injected", "exact-header-price-v26");
      badge.textContent = label;

      if (catEl) {
        catEl.insertAdjacentElement("afterend", badge);
      } else if (valEl) {
        valEl.insertAdjacentElement("afterend", badge);
      } else {
        container.append(" ", badge);
      }
    }
  } catch (err) {
    console.warn("cpr-baht-display | v26 exact header price skipped:", err);
  }
}

Hooks.on("renderItemSheet", (app, html) => {
  const root = html instanceof HTMLElement ? html : html?.[0];
  setTimeout(() => injectExactItemHeaderPriceBaht(root || document.body), 20);
});

Hooks.on("renderCPRItemSheet", (app, html) => {
  const root = html instanceof HTMLElement ? html : html?.[0];
  setTimeout(() => injectExactItemHeaderPriceBaht(root || document.body), 20);
});

Hooks.on("renderApplicationV2", (app, element) => {
  const root = element instanceof HTMLElement ? element : element?.[0];
  setTimeout(() => injectExactItemHeaderPriceBaht(root || document.body), 20);
});

Hooks.once("ready", () => {
  injectExactItemHeaderPriceBaht(document.body);
  const obs = new MutationObserver(() => {
    injectExactItemHeaderPriceBaht(document.body);
  });
  if (document.body) {
    obs.observe(document.body, { childList: true, subtree: true });
  }
});


(() => {
  const ATTR = "data-cpr-baht-price-value";
  const VER = "13.27";

  function getRate() {
    try {
      const v = Number(game?.settings?.get?.("cpr-baht-display", "bahtPerEb"));
      return Number.isFinite(v) && v > 0 ? v : 10;
    } catch {
      return 10;
    }
  }

  function isEnabled() {
    try {
      if (typeof isItemSheetBahtEnabled === "function") return Boolean(isItemSheetBahtEnabled());
      return true;
    } catch {
      return true;
    }
  }

  function walkShadowAndLight(root, selector, out = [], seen = new Set()) {
    if (!root || seen.has(root)) return out;
    seen.add(root);

    if (root instanceof Element) {
      if (root.matches?.(selector)) out.push(root);
      if (root.shadowRoot) walkShadowAndLight(root.shadowRoot, selector, out, seen);
    } else if (root instanceof ShadowRoot || root instanceof Document) {
      for (const el of root.querySelectorAll?.(selector) || []) {
        if (!out.includes(el)) out.push(el);
      }
    }

    const children = root.children || root.childNodes || [];
    for (const ch of children) {
      if (ch instanceof Element || ch instanceof ShadowRoot) {
        walkShadowAndLight(ch, selector, out, seen);
      }
    }
    return out;
  }

  function parseEbFromText(text) {
    if (!text) return null;
    const norm = String(text).replace(/\s+/g, " ").trim();
    const m = norm.match(/(-?\d[\d,]*(?:\.\d+)?)\s*eb/i);
    if (!m) return null;
    const n = Number(m[1].replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  }

  function syncPriceValueDirect(root = document.body) {
    try {
      if (!root) return;
      const enabled = isEnabled();
      const rate = getRate();

      const priceValues = walkShadowAndLight(root, ".item-header-price-value").filter(
        (el) => !el.closest?.(".window-header, header.window-header, input, select, textarea, button")
      );

      for (const el of priceValues) {
        const parent = el.parentElement;
        const existingInside = el.querySelector?.(`[${ATTR}="${VER}"]`);
        const existingAfter = parent?.querySelector?.(`[${ATTR}="${VER}"]`);

        if (!enabled) {
          existingInside?.remove();
          existingAfter?.remove();
          continue;
        }

        const eb = parseEbFromText(el.textContent) ?? parseEbFromText(parent?.textContent);
        if (eb === null) continue;

        const label = `≈ ${Math.round(eb * rate).toLocaleString("en-US")} ฿`;

        // Ensure badge is directly inside .item-header-price-value as requested
        if (existingAfter && existingAfter !== existingInside) existingAfter.remove();
        if (existingInside) {
          if (existingInside.textContent !== label) existingInside.textContent = label;
          continue;
        }

        const badge = document.createElement("span");
        badge.className = "cpr-baht-price-value-badge-v27";
        badge.setAttribute(ATTR, VER);
        badge.textContent = label;
        el.append(" ", badge);
      }
    } catch (err) {
      console.warn("cpr-baht-display | v27 syncPriceValueDirect error:", err);
    }
  }

  let debounceTimer = null;
  function scheduleSync(root = document.body) {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      requestAnimationFrame(() => syncPriceValueDirect(root || document.body));
    }, 80);
  }

  for (const hookName of ["renderApplicationV2", "renderItemSheet", "renderCPRItemSheet"]) {
    Hooks.on(hookName, (_app, html) => {
      const root = html instanceof HTMLElement ? html : html?.[0] || document.body;
      scheduleSync(root);
    });
  }

  Hooks.once("ready", () => {
    syncPriceValueDirect(document.body);
    try {
      const obs = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.type === "childList" && m.addedNodes?.length) {
            scheduleSync(document.body);
            break;
          }
        }
      });
      if (document.body) {
        obs.observe(document.body, { childList: true, subtree: true });
      }
    } catch {}
  });

  window.addEventListener("click", () => scheduleSync(document.body), { passive: true });
})();
