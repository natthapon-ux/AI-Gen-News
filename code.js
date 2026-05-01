figma.showUI(__html__, { width: 360, height: 100 });

let referenceFrame = null;
let rootWrapper = null;
const LOG_KEY = "AI_GEN_FORM_LOG";
const SHEET_LINK_KEY = "GOOGLE_SHEET_LINK";
const LOG_SYNC_ENABLED_KEY = "GOOGLE_SHEET_SYNC_ENABLED";
const CONNECTOR_CONFIRMED_KEY = "GOOGLE_SHEET_CONNECT_CONFIRMED";
const PENDING_SYNC_LOGS_KEY = "GOOGLE_SHEET_PENDING_LOGS";
const GENERATE_TYPE_KEY = "GENERATE_TYPE_PRODUCTION";
const OPENAI_API_KEY_KEY = "OPENAI_API_KEY";
const CONNECTOR_ENDPOINT = "https://mfmgdwbxztiprplkgpgc.supabase.co/functions/v1/google-sheet-connector";
const GENERATED_WRAPPER_GAP_Y = 200;

function isValidHttpUrl(value) {
  if (typeof value !== "string") return false;
  const v = value.trim();
  return /^https?:\/\/[\w.-]+(?:\:[0-9]+)?(?:\/.*)?$/i.test(v);
}

function isValidGoogleSheetUrl(value) {
  if (!isValidHttpUrl(value)) return false;
  return /^https:\/\/docs\.google\.com\/spreadsheets\/d\/[a-zA-Z0-9-_]+\/.+/i.test(value.trim());
}

// ── Message Types (must match CONFIG.MESSAGE_TYPES in ui.html) ───────────────
const MESSAGE_TYPES = {
  // Incoming (from ui.html)
  RESIZE:                    "resize",
  SELECT_FRAME:              "select-frame",
  LOGS_GET:                  "logs-get",
  LOGS_SAVE:                 "logs-save",
  API_KEY_GET:               "api-key-get",
  API_KEY_SET:               "api-key-set",
  GENERATE_TYPE_GET:         "generate-type-get",
  GENERATE_TYPE_SET:         "generate-type-set",
  CONNECTOR_CONFIG_GET:      "connector-config-get",
  CONNECTOR_CONFIG_SET:      "connector-config-set",
  CONNECTOR_SYNC_GET:        "connector-sync-get",
  CONNECTOR_SYNC_SET:        "connector-sync-set",
  CONNECTOR_PENDING_GET:     "connector-pending-get",
  CONNECTOR_PENDING_SET:     "connector-pending-set",
  CONNECTOR_LOG_SEND:        "connector-log-send",
  GENERATE:                  "generate",

  // Outgoing (to ui.html)
  SELECT_FRAME_RESULT:           "select-frame-result",
  LOGS_GET_RESULT:               "logs-get-result",
  LOGS_SAVE_RESULT:              "logs-save-result",
  API_KEY_GET_RESULT:            "api-key-get-result",
  API_KEY_SET_RESULT:            "api-key-set-result",
  GENERATE_TYPE_GET_RESULT:      "generate-type-get-result",
  GENERATE_TYPE_SET_RESULT:      "generate-type-set-result",
  CONNECTOR_CONFIG_GET_RESULT:   "connector-config-get-result",
  CONNECTOR_CONFIG_SET_RESULT:   "connector-config-set-result",
  CONNECTOR_SYNC_GET_RESULT:     "connector-sync-get-result",
  CONNECTOR_SYNC_SET_RESULT:     "connector-sync-set-result",
  CONNECTOR_PENDING_GET_RESULT:  "connector-pending-get-result",
  CONNECTOR_PENDING_SET_RESULT:  "connector-pending-set-result",
  CONNECTOR_LOG_SEND_RESULT:     "connector-log-send-result",
};

async function postToConnector(payload) {
  if (!CONNECTOR_ENDPOINT) {
    throw new Error("Connector endpoint is not configured");
  }

  const res = await fetch(CONNECTOR_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    throw new Error(`Connector request failed: HTTP ${res.status}`);
  }
}

// ── Create / Get Wrapper ─────────────────────────────────────────────────────
function getOrCreateWrapper() {
  try {
    if (
      rootWrapper &&
      rootWrapper.type === "FRAME" &&
      rootWrapper.parent
    ) {
      return rootWrapper;
    }
  } catch (e) {
    rootWrapper = null;
  }

  const existing = figma.currentPage.findOne(
    (n) => n.type === "FRAME" && n.name === "AI Generated News"
  );

  if (existing) {
    rootWrapper = existing;
    return rootWrapper;
  }

  const frame = figma.createFrame();
  frame.name = "AI Generated News";

  frame.layoutMode = "VERTICAL";
  frame.primaryAxisSizingMode = "AUTO";
  frame.counterAxisSizingMode = "AUTO";
  frame.itemSpacing = 100;
  frame.paddingTop = 40;
  frame.paddingBottom = 40;
  frame.paddingLeft = 40;
  frame.paddingRight = 40;

  figma.currentPage.appendChild(frame);

  rootWrapper = frame;
  return frame;
}

function placeWrapperBelowReferenceFrame(wrapper, reference) {
  if (!wrapper || !reference) return;

  const referenceX = reference.absoluteTransform[0][2];
  const referenceY = reference.absoluteTransform[1][2];

  wrapper.x = referenceX;
  wrapper.y = referenceY + reference.height + GENERATED_WRAPPER_GAP_Y;
}

// ── Main Message Handler ──────────────────────────────────────────────────────
figma.ui.onmessage = async (msg) => {
  // ── Resize UI ──
  if (msg.type === MESSAGE_TYPES.RESIZE) {
    figma.ui.resize(360, msg.height);
    return;
  }

  // ── Select Reference Frame ──
  if (msg.type === MESSAGE_TYPES.SELECT_FRAME) {
    const node = figma.currentPage.selection[0];
    if (!node || node.type !== "FRAME") {
      figma.notify("Please select a Frame");
      figma.ui.postMessage({
        type: MESSAGE_TYPES.SELECT_FRAME_RESULT,
        selected: false
      });
      return;
    }
    referenceFrame = node;
    figma.notify("Reference frame selected");
    figma.ui.postMessage({
      type: MESSAGE_TYPES.SELECT_FRAME_RESULT,
      selected: true
    });
  }

  // ── Get Stored Logs ──
  if (msg.type === MESSAGE_TYPES.LOGS_GET) {
    try {
      const logs = await figma.clientStorage.getAsync(LOG_KEY);
      figma.ui.postMessage({
        type: MESSAGE_TYPES.LOGS_GET_RESULT,
        reqId: msg.reqId,
        logs: Array.isArray(logs) ? logs : []
      });
    } catch (err) {
      figma.ui.postMessage({
        type: MESSAGE_TYPES.LOGS_GET_RESULT,
        reqId: msg.reqId,
        logs: [],
        error: err.message || "Failed to read logs"
      });
    }
    return;
  }

  // ── Save Log Entry ──
  if (msg.type === MESSAGE_TYPES.LOGS_SAVE) {
    try {
      const entry = msg.entry;
      if (!entry || typeof entry !== "object") {
        figma.ui.postMessage({
          type: MESSAGE_TYPES.LOGS_SAVE_RESULT,
          reqId: msg.reqId,
          ok: false,
          error: "Invalid log entry"
        });
        return;
      }

      const current = await figma.clientStorage.getAsync(LOG_KEY);
      const logs = Array.isArray(current) ? current : [];
      logs.push(entry);
      await figma.clientStorage.setAsync(LOG_KEY, logs);

      figma.ui.postMessage({
        type: MESSAGE_TYPES.LOGS_SAVE_RESULT,
        reqId: msg.reqId,
        ok: true
      });
    } catch (err) {
      figma.ui.postMessage({
        type: MESSAGE_TYPES.LOGS_SAVE_RESULT,
        reqId: msg.reqId,
        ok: false,
        error: err.message || "Failed to save log"
      });
    }
    return;
  }

  // ── Get API Key ──
  if (msg.type === MESSAGE_TYPES.API_KEY_GET) {
    try {
      const apiKey = await figma.clientStorage.getAsync(OPENAI_API_KEY_KEY);
      figma.ui.postMessage({
        type: MESSAGE_TYPES.API_KEY_GET_RESULT,
        reqId: msg.reqId,
        apiKey: typeof apiKey === "string" ? apiKey : ""
      });
    } catch (err) {
      figma.ui.postMessage({
        type: MESSAGE_TYPES.API_KEY_GET_RESULT,
        reqId: msg.reqId,
        apiKey: "",
        error: err.message || "Failed to read API key"
      });
    }
    return;
  }

  // ── Save API Key ──
  if (msg.type === MESSAGE_TYPES.API_KEY_SET) {
    try {
      const apiKey = typeof msg.apiKey === "string" ? msg.apiKey.trim() : "";
      await figma.clientStorage.setAsync(OPENAI_API_KEY_KEY, apiKey);
      figma.ui.postMessage({
        type: MESSAGE_TYPES.API_KEY_SET_RESULT,
        reqId: msg.reqId,
        ok: true
      });
    } catch (err) {
      figma.ui.postMessage({
        type: MESSAGE_TYPES.API_KEY_SET_RESULT,
        reqId: msg.reqId,
        ok: false,
        error: err.message || "Failed to save API key"
      });
    }
    return;
  }

  // ── Get Generate Type ──
  if (msg.type === MESSAGE_TYPES.GENERATE_TYPE_GET) {
    try {
      const enabled = await figma.clientStorage.getAsync(GENERATE_TYPE_KEY);
      figma.ui.postMessage({
        type: MESSAGE_TYPES.GENERATE_TYPE_GET_RESULT,
        reqId: msg.reqId,
        enabled: enabled === undefined ? true : Boolean(enabled)
      });
    } catch (err) {
      figma.ui.postMessage({
        type: MESSAGE_TYPES.GENERATE_TYPE_GET_RESULT,
        reqId: msg.reqId,
        enabled: true,
        error: err.message || "Failed to read generate type setting"
      });
    }
    return;
  }

  // ── Save Generate Type ──
  if (msg.type === MESSAGE_TYPES.GENERATE_TYPE_SET) {
    try {
      const enabled = Boolean(msg.enabled);
      await figma.clientStorage.setAsync(GENERATE_TYPE_KEY, enabled);
      figma.ui.postMessage({
        type: MESSAGE_TYPES.GENERATE_TYPE_SET_RESULT,
        reqId: msg.reqId,
        ok: true,
        enabled
      });
    } catch (err) {
      figma.ui.postMessage({
        type: MESSAGE_TYPES.GENERATE_TYPE_SET_RESULT,
        reqId: msg.reqId,
        ok: false,
        error: err.message || "Failed to save generate type setting"
      });
    }
    return;
  }

  // ── Get Connector Config ──
  if (msg.type === MESSAGE_TYPES.CONNECTOR_CONFIG_GET) {
    try {
      const sheetUrl = await figma.clientStorage.getAsync(SHEET_LINK_KEY);
      const connected = await figma.clientStorage.getAsync(CONNECTOR_CONFIRMED_KEY);
      figma.ui.postMessage({
        type: MESSAGE_TYPES.CONNECTOR_CONFIG_GET_RESULT,
        reqId: msg.reqId,
        sheetUrl: typeof sheetUrl === "string" ? sheetUrl : "",
        connected: Boolean(connected)
      });
    } catch (err) {
      figma.ui.postMessage({
        type: MESSAGE_TYPES.CONNECTOR_CONFIG_GET_RESULT,
        reqId: msg.reqId,
        sheetUrl: "",
        connected: false,
        error: err.message || "Failed to read connector config"
      });
    }
    return;
  }

  // ── Save Connector Config ──
  if (msg.type === MESSAGE_TYPES.CONNECTOR_CONFIG_SET) {
    try {
      const sheetUrl = typeof msg.sheetUrl === "string" ? msg.sheetUrl.trim() : "";
      if (!sheetUrl || !isValidGoogleSheetUrl(sheetUrl)) {
        figma.ui.postMessage({
          type: MESSAGE_TYPES.CONNECTOR_CONFIG_SET_RESULT,
          reqId: msg.reqId,
          ok: false,
          error: "Invalid Google Sheet link"
        });
        return;
      }

      await postToConnector({
        type: "connect-check",
        sheetUrl,
        source: "ai-gen-news-plugin",
        timestamp: new Date().toISOString()
      });
      await figma.clientStorage.setAsync(SHEET_LINK_KEY, sheetUrl);
      await figma.clientStorage.setAsync(CONNECTOR_CONFIRMED_KEY, true);

      figma.ui.postMessage({
        type: MESSAGE_TYPES.CONNECTOR_CONFIG_SET_RESULT,
        reqId: msg.reqId,
        ok: true,
        sheetUrl
      });
    } catch (err) {
      figma.ui.postMessage({
        type: MESSAGE_TYPES.CONNECTOR_CONFIG_SET_RESULT,
        reqId: msg.reqId,
        ok: false,
        error: err.message || "Failed to connect Google Sheet"
      });
    }
    return;
  }

  // ── Get Sync Toggle ──
  if (msg.type === MESSAGE_TYPES.CONNECTOR_SYNC_GET) {
    try {
      const enabled = await figma.clientStorage.getAsync(LOG_SYNC_ENABLED_KEY);
      figma.ui.postMessage({
        type: MESSAGE_TYPES.CONNECTOR_SYNC_GET_RESULT,
        reqId: msg.reqId,
        enabled: Boolean(enabled)
      });
    } catch (err) {
      figma.ui.postMessage({
        type: MESSAGE_TYPES.CONNECTOR_SYNC_GET_RESULT,
        reqId: msg.reqId,
        enabled: false,
        error: err.message || "Failed to read connector sync setting"
      });
    }
    return;
  }

  // ── Save Sync Toggle ──
  if (msg.type === MESSAGE_TYPES.CONNECTOR_SYNC_SET) {
    try {
      const enabled = Boolean(msg.enabled);
      await figma.clientStorage.setAsync(LOG_SYNC_ENABLED_KEY, enabled);
      if (!enabled) {
        await figma.clientStorage.setAsync(CONNECTOR_CONFIRMED_KEY, false);
      }
      figma.ui.postMessage({
        type: MESSAGE_TYPES.CONNECTOR_SYNC_SET_RESULT,
        reqId: msg.reqId,
        ok: true,
        enabled
      });
    } catch (err) {
      figma.ui.postMessage({
        type: MESSAGE_TYPES.CONNECTOR_SYNC_SET_RESULT,
        reqId: msg.reqId,
        ok: false,
        error: err.message || "Failed to save connector sync setting"
      });
    }
    return;
  }

  // ── Get Pending Sync Logs ──
  if (msg.type === MESSAGE_TYPES.CONNECTOR_PENDING_GET) {
    try {
      const logs = await figma.clientStorage.getAsync(PENDING_SYNC_LOGS_KEY);
      figma.ui.postMessage({
        type: MESSAGE_TYPES.CONNECTOR_PENDING_GET_RESULT,
        reqId: msg.reqId,
        logs: Array.isArray(logs) ? logs : []
      });
    } catch (err) {
      figma.ui.postMessage({
        type: MESSAGE_TYPES.CONNECTOR_PENDING_GET_RESULT,
        reqId: msg.reqId,
        logs: [],
        error: err.message || "Failed to read pending logs"
      });
    }
    return;
  }

  // ── Save Pending Sync Logs ──
  if (msg.type === MESSAGE_TYPES.CONNECTOR_PENDING_SET) {
    try {
      const logs = Array.isArray(msg.logs) ? msg.logs : [];
      await figma.clientStorage.setAsync(PENDING_SYNC_LOGS_KEY, logs);
      figma.ui.postMessage({
        type: MESSAGE_TYPES.CONNECTOR_PENDING_SET_RESULT,
        reqId: msg.reqId,
        ok: true,
        count: logs.length
      });
    } catch (err) {
      figma.ui.postMessage({
        type: MESSAGE_TYPES.CONNECTOR_PENDING_SET_RESULT,
        reqId: msg.reqId,
        ok: false,
        error: err.message || "Failed to save pending logs"
      });
    }
    return;
  }

  // ── Send Connector Log ──
  if (msg.type === MESSAGE_TYPES.CONNECTOR_LOG_SEND) {
    try {
      const entry = msg.entry;
      if (!entry || typeof entry !== "object") {
        figma.ui.postMessage({
          type: MESSAGE_TYPES.CONNECTOR_LOG_SEND_RESULT,
          reqId: msg.reqId,
          ok: false,
          error: "Invalid log entry"
        });
        return;
      }

      const sheetUrl = await figma.clientStorage.getAsync(SHEET_LINK_KEY);
      if (!sheetUrl || typeof sheetUrl !== "string") {
        figma.ui.postMessage({
          type: MESSAGE_TYPES.CONNECTOR_LOG_SEND_RESULT,
          reqId: msg.reqId,
          ok: false,
          error: "Google Sheet is not configured"
        });
        return;
      }

      await postToConnector({
        type: "log",
        sheetUrl,
        source: "ai-gen-news-plugin",
        entry
      });

      figma.ui.postMessage({
        type: MESSAGE_TYPES.CONNECTOR_LOG_SEND_RESULT,
        reqId: msg.reqId,
        ok: true
      });
    } catch (err) {
      figma.ui.postMessage({
        type: MESSAGE_TYPES.CONNECTOR_LOG_SEND_RESULT,
        reqId: msg.reqId,
        ok: false,
        error: err.message || "Failed to send log via connector"
      });
    }
    return;
  }

  // ── Generate News From JSON ──
  if (msg.type === MESSAGE_TYPES.GENERATE) {
    try {
      if (!referenceFrame) {
        figma.notify("No reference frame selected");
        return;
      }

      // Validate selected reference frame still exists
      if (!referenceFrame.parent) {
        figma.notify("Reference frame was deleted");
        referenceFrame = null;
        figma.ui.postMessage({
          type: MESSAGE_TYPES.SELECT_FRAME_RESULT,
          selected: false
        });
        return;
      }

      const wrapper = getOrCreateWrapper();
      placeWrapperBelowReferenceFrame(wrapper, referenceFrame);

      const clean = msg.json
        .replace(/```json/g, "")
        .replace(/```/g, "")
        .trim();

      let parsed;
      try {
        parsed = JSON.parse(clean);
      } catch (parseErr) {
        figma.notify(`Invalid JSON: ${parseErr.message}`);
        console.error("[Generate] JSON parse error:", parseErr.message);
        return;
      }

      const normalizedPayload = normalizeNewsPayload(parsed);
      if (!normalizedPayload.ok) {
        figma.notify(normalizedPayload.error);
        console.error("[Generate] Payload validation error:", normalizedPayload.error);
        return;
      }

      const newFrame = referenceFrame.clone();
      newFrame.name = msg.filename || "Generated News";

      const warnings = [];
      const filledBlocks = await fillNewsFrameFromPayload(newFrame, normalizedPayload.payload, warnings);

      if (filledBlocks === 0) {
        newFrame.remove();
        figma.notify("No matching content blocks found in reference frame");
        return;
      }

      wrapper.appendChild(newFrame);

      if (warnings.length > 0) {
        figma.notify(`Generated with warnings (${warnings.length})`);
        console.warn("[Generate] Warnings:", warnings);
      } else {
        figma.notify("Generated ✅");
      }
    } catch (err) {
      console.error("[Generate] Unexpected error:", err.message, err);
      figma.notify(`Error: ${err.message || "Unknown error"}`);
    }
  }
};

function normalizeName(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
}

function toText(value) {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value.trim() : String(value).trim();
}

function isTemplatePlaceholderLabel(value) {
  const v = normalizeName(value);
  return [
    "textlabel",
    "textdetail",
    "textcontent",
    "label",
    "detail",
    "row",
    "header"
  ].includes(v);
}

function sanitizeSectionRows(rows) {
  if (!Array.isArray(rows)) return [];

  return rows
    .map((row) => ({
      label: toText(row && row.label),
      detail: toText(row && row.detail)
    }))
    .filter((row) => row.label || row.detail)
    .filter((row) => {
      // Drop placeholder rows that come from schema/template artifacts.
      if (isTemplatePlaceholderLabel(row.label) && !row.detail) {
        return false;
      }
      return true;
    });
}

function isRemarkLikeLabel(value) {
  const raw = toText(value).toLowerCase();
  const normalized = normalizeName(value).replace(/[:：]/g, "");

  return (
    raw === "remark" ||
    raw === "remark:" ||
    normalized === "remark" ||
    normalized === "หมายเหตุ"
  );
}

function normalizeRowsForTemplate(rows) {
  const out = [];

  for (const row of rows) {
    const label = toText(row && row.label);
    const detail = toText(row && row.detail);

    // Match the common wireframe pattern: "Remark/หมายเหตุ" title row,
    // followed by a full-width detail row.
    if (isRemarkLikeLabel(label) && detail) {
      out.push({ type: "header", label, detail: "" });
      out.push({ type: "detail", label: "", detail });
      continue;
    }

    out.push({
      type: label ? "row" : "detail",
      label,
      detail
    });
  }

  return out;
}

function findAllByName(root, targetName) {
  if (!root || typeof root.findAll !== "function") return [];
  const target = normalizeName(targetName);
  return root.findAll((n) => normalizeName(n.name) === target);
}

function findOneByName(root, targetName) {
  if (!root || typeof root.findOne !== "function") return null;
  const target = normalizeName(targetName);
  return root.findOne((n) => normalizeName(n.name) === target);
}

function nodeHasTextAlias(root, aliases) {
  if (!root || typeof root.findOne !== "function") return false;
  if (!Array.isArray(aliases) || aliases.length === 0) return false;

  return Boolean(
    root.findOne(
      (n) =>
        n.type === "TEXT" &&
        (aliases.includes(n.name) || (n.characters && aliases.includes(n.characters.trim())))
    )
  );
}

function ensureNodeCount(nodes, targetCount) {
  const out = [...nodes];

  if (out.length === 0 || targetCount <= 0) {
    return out;
  }

  const parent = out[0].parent;
  if (!parent) return out;

  while (out.length < targetCount) {
    const clone = out[out.length - 1].clone();
    parent.appendChild(clone);
    out.push(clone);
  }

  while (out.length > targetCount) {
    const node = out.pop();
    if (node) node.remove();
  }

  return out;
}

function normalizeNewsPayload(input) {
  const root =
    input &&
    typeof input === "object" &&
    !Array.isArray(input) &&
    Array.isArray(input.news_blocks)
      ? input
      : Array.isArray(input)
        ? { news_blocks: input }
        : null;

  if (!root) {
    return {
      ok: false,
      error: "Response must be an object with news_blocks"
    };
  }

  const objectToRows = (obj) => {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return [];
    return Object.entries(obj)
      .map(([label, detail]) => ({
        label: toText(label),
        detail: toText(detail)
      }))
      .filter((row) => row.label || row.detail);
  };

  const dedupePairs = (pairs) => {
    const seen = new Set();
    const out = [];

    for (const pair of pairs) {
      const label = toText(pair.label);
      const detail = toText(pair.detail);
      if (!label && !detail) continue;
      const key = `${label}|||${detail}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ label, detail });
    }

    return out;
  };

  const collectPairsDeep = (node, acc = []) => {
    if (Array.isArray(node)) {
      for (const item of node) {
        collectPairsDeep(item, acc);
      }
      return acc;
    }

    if (!node || typeof node !== "object") return acc;

    const label = toText(node.label || node.key || node.title || node.name || "");
    const detail = toText(node.detail || node.value || node.content || node.text || node.description || "");

    if (label || detail) {
      acc.push({ label, detail });
    }

    for (const value of Object.values(node)) {
      if (value && typeof value === "object") {
        collectPairsDeep(value, acc);
      }
    }

    return acc;
  };

  const blocks = root.news_blocks
    .map((block) => {
      if (!block || typeof block !== "object") return null;

      const blockName = toText(block.block_name || block.name || block.language);
      if (!blockName) return null;

      const topPairsRaw =
        Array.isArray(block.top_pairs) ? block.top_pairs :
        Array.isArray(block.pairs) ? block.pairs :
        [];

      const titlesRaw =
        Array.isArray(block.free_text_titles) ? block.free_text_titles :
        Array.isArray(block.text_titles) ? block.text_titles :
        typeof block.free_text_title === "string" ? [block.free_text_title] :
        [];

      const sectionsRaw =
        Array.isArray(block.sections) ? block.sections :
        Array.isArray(block.tables) ? block.tables :
        Array.isArray(block.detail_sections) ? block.detail_sections :
        Array.isArray(block.details) ? [{ section_title: "", rows: block.details }] :
        Array.isArray(block.detail_rows) ? [{ section_title: "", rows: block.detail_rows }] :
        Array.isArray(block.body_rows) ? [{ section_title: "", rows: block.body_rows }] :
        Array.isArray(block.rows)
          ? [{ section_title: "", rows: block.rows }]
          : block.rows && typeof block.rows === "object"
            ? [{ section_title: "", rows: objectToRows(block.rows) }]
            :
        [];

      const top_pairs = topPairsRaw
        .map((pair) => {
          if (!pair || typeof pair !== "object") return null;
          const label = toText(pair.label);
          const detail = toText(pair.detail);
          if (!label && !detail) return null;
          return { label, detail };
        })
        .filter(Boolean);

      const free_text_titles = titlesRaw
        .map((title) => toText(title))
        .filter(Boolean);

      let sections = sectionsRaw
        .map((section) => {
          if (!section || typeof section !== "object") return null;
          const section_title = toText(section.section_title || section.title || section.header);
          const rowsRaw =
            Array.isArray(section.rows) ? section.rows :
            Array.isArray(section.items) ? section.items :
            Array.isArray(section.table_rows) ? section.table_rows :
            section.rows && typeof section.rows === "object"
              ? objectToRows(section.rows)
              : section.kv && typeof section.kv === "object"
                ? objectToRows(section.kv)
                :
            [];

          const rows = rowsRaw
            .map((row) => {
              if (!row || typeof row !== "object") return null;
              const label = toText(row.label || row.key || row.title);
              const detail = toText(row.detail || row.value || row.content || row.text);
              if (!label && !detail) return null;
              return { label, detail };
            })
            .filter(Boolean);

          return {
            section_title,
            rows
          };
        })
        .filter(Boolean);

      if (sections.length > 1) {
        const merged = [];
        for (const sec of sections) {
          const title = toText(sec.section_title);
          const rows = Array.isArray(sec.rows) ? sec.rows : [];

          if (merged.length > 0 && !title) {
            merged[merged.length - 1].rows.push(...rows);
            continue;
          }

          merged.push({
            section_title: title,
            rows: [...rows]
          });
        }
        sections = merged;
      }

      if (sections.length === 0) {
        const deepPairs = dedupePairs(collectPairsDeep(block));
        const topPairKeys = new Set(top_pairs.map((pair) => `${pair.label}|||${pair.detail}`));
        const bodyPairs = deepPairs.filter((pair) => !topPairKeys.has(`${pair.label}|||${pair.detail}`));

        if (bodyPairs.length > 0) {
          sections.push({
            section_title: "",
            rows: bodyPairs
          });
        }
      }

      return {
        block_name: blockName,
        top_pairs,
        free_text_titles,
        sections
      };
    })
    .filter(Boolean);

  if (blocks.length === 0) {
    return {
      ok: false,
      error: "No valid news blocks were found"
    };
  }

  return {
    ok: true,
    payload: {
      news_blocks: blocks
    }
  };
}

function getLanguageAliases(blockName) {
  const normalized = normalizeName(blockName);

  if (normalized.includes("thai")) {
    return [normalized, "thaicontent", "thai"];
  }

  if (normalized.includes("english") || normalized.includes("eng")) {
    return [normalized, "englishcontent", "english", "eng"];
  }

  return [normalized];
}

function findLanguageBlockNode(root, blockName) {
  if (!root || typeof root.findOne !== "function") return null;
  const aliases = getLanguageAliases(blockName);

  return root.findOne((n) => aliases.includes(normalizeName(n.name)));
}

async function fillTopPairs(contentNode, topPairs, warnings, blockName) {
  if (!Array.isArray(topPairs) || topPairs.length === 0) return;

  const groups = findAllByName(contentNode, "Text_Group");
  if (groups.length === 0) {
    warnings.push(`${blockName}: missing Text_Group`);
    return;
  }

  const targetGroups = ensureNodeCount(groups, topPairs.length);

  for (let i = 0; i < targetGroups.length; i++) {
    const group = targetGroups[i];
    const pair = topPairs[i] || { label: "", detail: "" };
    await setTextByAliases(group, ["Text_Label", "{LabelName}"], pair.label || "");
    await setTextByAliases(group, ["Text_Detail", "{Placeholder}", "Text_Content"], pair.detail || "");
  }
}

function pickNamedNodes(primaryRoot, fallbackRoot, nodeName) {
  const primary = findAllByName(primaryRoot, nodeName);
  if (primary.length > 0) return primary;

  if (fallbackRoot && fallbackRoot !== primaryRoot) {
    const secondary = findAllByName(fallbackRoot, nodeName);
    if (secondary.length > 0) return secondary;
  }

  return [];
}

async function fillFreeTextTitles(contentNode, fallbackNode, titles, warnings, blockName) {
  if (!Array.isArray(titles) || titles.length === 0) return;

  const textBlocks = pickNamedNodes(contentNode, fallbackNode, "Text");
  if (textBlocks.length === 0) {
    warnings.push(`${blockName}: missing Text block for free_text_titles`);
    return;
  }

  const count = Math.min(titles.length, textBlocks.length);
  for (let i = 0; i < count; i++) {
    await setTextByAliases(textBlocks[i], ["Text_Label", "{LabelName}"], titles[i]);
  }
}

async function fillTableSection(tableNode, section, warnings, blockName, sectionIndex) {
  // --- Only keep the first Header, remove others ---
  const headerNodes = findAllByName(tableNode, "Header");
  let headerNode = null;
  let remarkHeaderTemplateSource = null;
  let remarkHeaderTemplateCopy = null;
  if (headerNodes.length === 0) {
    warnings.push(`${blockName}: section ${sectionIndex + 1} missing Header`);
  } else {
    headerNode = headerNodes[0];
    remarkHeaderTemplateSource = headerNodes[1] || headerNode;
    // Clone template before removing duplicate Header nodes.
    remarkHeaderTemplateCopy = remarkHeaderTemplateSource.clone();
    // Remove all Header nodes except the first
    for (let i = 1; i < headerNodes.length; i++) {
      headerNodes[i].remove();
    }
    await setTextByAliases(headerNode, ["Text_Label", "{LabelName}"], section.section_title || "");
  }

  const rowTemplates = findAllByName(tableNode, "Row");
  if (rowTemplates.length === 0) {
    warnings.push(`${blockName}: section ${sectionIndex + 1} missing Row template`);
    return;
  }

  const rowParent = rowTemplates[0].parent;
  if (!rowParent) {
    warnings.push(`${blockName}: section ${sectionIndex + 1} row parent not found`);
    return;
  }

  const rowTemplateWithLabel =
    rowTemplates.find((row) => findOneByName(row, "Label") || nodeHasTextAlias(row, ["Text_Label", "{LabelName}"])) ||
    rowTemplates[0];

  const rowTemplateDetailOnly =
    rowTemplates.find((row) => {
      const hasLabel = Boolean(findOneByName(row, "Label") || nodeHasTextAlias(row, ["Text_Label", "{LabelName}"]));
      const hasDetail = Boolean(findOneByName(row, "Detail") || nodeHasTextAlias(row, ["Text_Detail", "{Placeholder}", "Text_Content"]));
      return !hasLabel && hasDetail;
    }) ||
    rowTemplateWithLabel;

  // Clone safe template copies before mutating/removing original nodes.
  const rowTemplateWithLabelCopy = rowTemplateWithLabel.clone();
  const rowTemplateDetailOnlyCopy =
    rowTemplateDetailOnly === rowTemplateWithLabel
      ? rowTemplateWithLabelCopy
      : rowTemplateDetailOnly.clone();

  for (const existing of [...rowTemplates]) {
    existing.remove();
  }

  const rowsData = normalizeRowsForTemplate(sanitizeSectionRows(section.rows));

  for (const row of rowsData) {
    let template = rowTemplateWithLabelCopy;

    if (row.type === "header") {
      template = remarkHeaderTemplateCopy || rowTemplateWithLabelCopy;
    } else if (row.type === "detail") {
      template = rowTemplateDetailOnlyCopy;
    } else {
      template = toText(row.label) !== "" ? rowTemplateWithLabelCopy : rowTemplateDetailOnlyCopy;
    }

    const rowNode = template.clone();
    rowParent.appendChild(rowNode);

    const labelScope = findOneByName(rowNode, "Label") || rowNode;
    const detailScope = findOneByName(rowNode, "Detail") || rowNode;

    await setTextByAliases(labelScope, ["Text_Label", "{LabelName}"], row.label || "");
    await setTextByAliases(detailScope, ["Text_Detail", "{Placeholder}", "Text_Content"], row.detail || "");
  }

  // Remove detached working template copies after use.
  if (rowTemplateWithLabelCopy.parent) rowTemplateWithLabelCopy.remove();
  if (rowTemplateDetailOnlyCopy !== rowTemplateWithLabelCopy && rowTemplateDetailOnlyCopy.parent) {
    rowTemplateDetailOnlyCopy.remove();
  }
  if (remarkHeaderTemplateCopy && remarkHeaderTemplateCopy.parent) {
    remarkHeaderTemplateCopy.remove();
  }
}

async function fillNewsBlock(languageNode, block, warnings) {
  const contentNode = findOneByName(languageNode, "content") || languageNode;

  const topPairGroups = pickNamedNodes(contentNode, languageNode, "Text_Group");
  if (Array.isArray(block.top_pairs) && block.top_pairs.length > 0) {
    if (topPairGroups.length === 0) {
      warnings.push(`${block.block_name}: missing Text_Group`);
    } else {
      const targetGroups = ensureNodeCount(topPairGroups, block.top_pairs.length);
      for (let i = 0; i < targetGroups.length; i++) {
        const group = targetGroups[i];
        const pair = block.top_pairs[i] || { label: "", detail: "" };
        await setTextByAliases(group, ["Text_Label", "{LabelName}"], pair.label || "");
        await setTextByAliases(group, ["Text_Detail", "{Placeholder}", "Text_Content"], pair.detail || "");
      }
    }
  }

  await fillFreeTextTitles(contentNode, languageNode, block.free_text_titles, warnings, block.block_name);

  if (!Array.isArray(block.sections) || block.sections.length === 0) {
    return;
  }

  const tableTemplates = pickNamedNodes(contentNode, languageNode, "Table");
  if (tableTemplates.length === 0) {
    warnings.push(`${block.block_name}: missing Table template`);
    return;
  }

  const tables = ensureNodeCount(tableTemplates, block.sections.length);
  for (let i = 0; i < tables.length; i++) {
    await fillTableSection(tables[i], block.sections[i], warnings, block.block_name, i);
  }
}

async function fillNewsFrameFromPayload(frameNode, payload, warnings) {
  if (!payload || !Array.isArray(payload.news_blocks)) return 0;

  let filled = 0;

  for (const block of payload.news_blocks) {
    const languageNode = findLanguageBlockNode(frameNode, block.block_name);
    if (!languageNode) {
      warnings.push(`Missing language block: ${block.block_name}`);
      continue;
    }

    await fillNewsBlock(languageNode, block, warnings);
    filled += 1;
  }

  return filled;
}

// ── Value Variant ─────────────────────────────────────────────────────────────
function applyValueVariant(instance, hasValue) {
  try {
    const target = instance.findOne(
      (n) =>
        n.type === "INSTANCE" &&
        (n.name === "Textfield" || n.name === "Textarea")
    );

    if (!target) return;

    const props = target.componentProperties;
    if (!props) return;

    const valueKey = Object.keys(props).find((key) =>
      key.toLowerCase().includes("value")
    );

    if (!valueKey) return;

    const prop = props[valueKey];

    if (typeof prop.value === "string") {
      target.setProperties({
        [valueKey]: hasValue ? "True" : "False"
      });
    } else {
      target.setProperties({
        [valueKey]: hasValue
      });
    }

  } catch (e) {}
}

// ── Text Helpers ──────────────────────────────────────────────────────────────
async function loadFont(node) {
  if (node.fontName !== figma.mixed) {
    try {
      await figma.loadFontAsync(node.fontName);
    } catch (err) {
      console.warn(`[Font] Could not load ${node.fontName}: ${err.message}`);
      // Fallback to system font if loading fails
    }
  }
}

async function setText(instance, name, value) {
  return setTextByAliases(instance, [name], value);
}

async function setTextByAliases(instance, aliases, value) {
  if (!Array.isArray(aliases) || aliases.length === 0) return false;

  const node = instance.findAll(
    (n) =>
      n.type === "TEXT" &&
      (
        aliases.includes(n.name) ||
        (n.characters && aliases.includes(n.characters.trim()))
      )
  )[0];

  if (!node) return false;

  await loadFont(node);
  node.characters =
    typeof value === "string"
      ? value
      : value === undefined || value === null
        ? ""
        : String(value);

  return true;
}

// ── Choice Helpers ────────────────────────────────────────────────────────────
function normalizeChoices(choices) {
  if (!choices) return [];
  return choices
    .map((c) => {
      if (typeof c === "string") {
        const raw = c.trim();
        if (!raw) return null;

        let checked;
        let label = raw;

        if (/^\[(x|X)\]\s*/.test(raw) || /^[☑✅]\s*/.test(raw)) {
          checked = true;
          label = raw.replace(/^(\[(x|X)\]|[☑✅])\s*/, "").trim();
        } else if (/^\[\s\]\s*/.test(raw) || /^[☐]\s*/.test(raw)) {
          checked = false;
          label = raw.replace(/^(\[\s\]|[☐])\s*/, "").trim();
        }

        if (!label) return null;
        return { label, checked };
      }

      if (c && typeof c === "object") {
        const labelRaw =
          typeof c.label === "string"
            ? c.label
            : typeof c.text === "string"
              ? c.text
              : "";
        const label = labelRaw.trim();
        if (!label) return null;

        let checked;

        if (typeof c.checked === "boolean") {
          checked = c.checked;
        } else if (typeof c.selected === "boolean") {
          checked = c.selected;
        } else if (typeof c.value === "string") {
          const value = c.value.trim().toLowerCase();
          if (value === "checked" || value === "true") checked = true;
          if (value === "unchecked" || value === "false") checked = false;
        }

        return { label, checked };
      }

      return null;
    })
    .filter(Boolean);
}

function findFirstInstanceByName(root, targetName) {
  if (!root || typeof root.findOne !== "function") return null;
  return root.findOne(
    (n) =>
      n.type === "INSTANCE" &&
      typeof n.name === "string" &&
      n.name.trim().toLowerCase() === targetName.trim().toLowerCase()
  );
}

function setChoicePropertyState(target, propertyName, checked, truthyValue, falsyValue) {
  if (!target || !target.componentProperties || typeof checked !== "boolean") return false;

  const propKey = Object.keys(target.componentProperties).find(
    (key) => key.toLowerCase().includes(propertyName.toLowerCase())
  );
  if (!propKey) return false;

  const currentProp = target.componentProperties[propKey];

  if (currentProp && typeof currentProp.value === "string") {
    const rawCurrentValue = currentProp.value.trim();
    const normalizedCurrentValue = rawCurrentValue.toLowerCase();
    const nextValue =
      rawCurrentValue === "True" || rawCurrentValue === "False"
        ? checked ? "True" : "False"
        : rawCurrentValue === "true" || rawCurrentValue === "false"
          ? checked ? "true" : "false"
          : normalizedCurrentValue === "true" || normalizedCurrentValue === "false"
            ? checked ? truthyValue : falsyValue
            : checked
              ? truthyValue
              : falsyValue;

    target.setProperties({
      [propKey]: nextValue
    });
    return true;
  }

  target.setProperties({
    [propKey]: checked
  });
  return true;
}

function setCheckboxChoiceCheckedState(item, checked) {
  if (typeof checked !== "boolean") return;

  try {
    const checkboxElement = findFirstInstanceByName(item, "Checkbox Element");
    const applied = setChoicePropertyState(
      checkboxElement,
      "value",
      checked,
      "Checked",
      "Unchecked"
    );
    if (!applied) {
      console.warn("[Choices] Checkbox Element state was not applied", {
        checked
      });
    }
  } catch (e) {}
}

function setRadioChoiceCheckedState(item, checked) {
  if (typeof checked !== "boolean") return;

  try {
    const radioElement = findFirstInstanceByName(item, "Radiobutton Element");
    const applied = setChoicePropertyState(
      radioElement,
      "checked",
      checked,
      "True",
      "False"
    );

    if (!applied) {
      console.warn("[Choices] Radiobutton Element state was not applied", {
        checked
      });
    }
  } catch (e) {}
}

function setChoiceCheckedState(item, fieldType, checked) {
  if (typeof checked !== "boolean") return;

  if (fieldType === "Input_Checkbox") {
    setCheckboxChoiceCheckedState(item, checked);
    return;
  }

  if (fieldType === "Input_RadioButton") {
    setRadioChoiceCheckedState(item, checked);
    return;
  }

  try {
    const checkboxElement = findFirstInstanceByName(item, "Checkbox Element");
    if (checkboxElement) {
      setCheckboxChoiceCheckedState(item, checked);
      return;
    }

    const radioElement = findFirstInstanceByName(item, "Radiobutton Element");
    if (radioElement) {
      setRadioChoiceCheckedState(item, checked);
      return;
    }

    console.warn("[Choices] No selectable element found for choice", {
    });
  } catch (e) {}
}

async function buildChoices(instance, field) {
  const choices = normalizeChoices(field.choices);
  if (!choices.length) return;

  const group = instance.findOne((n) => n.name === "Group");
  if (!group) return;

  const templates = group.children.filter(
    (n) => n.type === "INSTANCE" || n.type === "FRAME"
  );
  if (!templates.length) return;

  const builtItems = [];

  for (let i = 0; i < choices.length; i++) {
    const choice = choices[i];
    const sourceTemplate = templates[i] || templates[templates.length - 1];

    let item = sourceTemplate.clone();

    if (item.type === "INSTANCE") {
      item = item.detachInstance();
    }

    const text = item.findOne((n) => n.type === "TEXT");

    if (text) {
      await loadFont(text);
      text.characters = choice.label;
    }

    setChoiceCheckedState(item, field.type, choice.checked);
    builtItems.push(item);
  }

  for (const child of [...group.children]) child.remove();
  for (const item of builtItems) {
    group.appendChild(item);
  }
}