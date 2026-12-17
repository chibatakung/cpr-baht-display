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

function injectItemSheetBaht(root, item = null) {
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
