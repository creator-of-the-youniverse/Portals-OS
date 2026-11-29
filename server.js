import express from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenerativeAI } from "@google/generative-ai";
import dotenv from "dotenv";
import rateLimit from "express-rate-limit";
import { verifyJwt } from "./middleware/verifyJwt.js";
import { weaverGenerateHandler } from "./controllers/weaverController.js";
import {
  saveWeaverArtifactHandler,
  getWeavedWidgetsHandler,
  updateWeaverArtifactHandler,
  publishWeaverWidgetHandler,
  unpublishWeaverWidgetHandler,
  archiveWeaverArtifactHandler,
} from "./controllers/notNotesController.js";
import { getYouniversePublicDataHandler } from "./controllers/youniversePublicController.js";
import notNotesSubmissionsHandler from "./lib/handlers/not-notes/submissions.ts";
import { proxyBrowserHandler } from "./controllers/browserProxyController.js";
import claimHandler from "./api/claim.ts";
import youniverseIdentityHandler from "./api/youniverseIdentity.ts";
import verifyHandler from "./api/v1/auth/verify.ts";
import verifyTokenHandler from "./api/verify-token.ts";
import contextHandler from "./api/youniverse/[handle]/context.ts";
import passwordLoginHandler from "./api/auth/password/login.ts";
import logoutHandler from "./api/auth/logout.ts";
import passkeyOptionsHandler from "./api/auth/passkey/options.ts";
import passkeyVerifyHandler from "./api/auth/passkey/verify.ts";
import enrollHandler from "./api/auth/enroll.ts";
import passwordRecoverHandler from "./api/auth/password/recover.ts";
import passwordResetHandler from "./api/auth/password/reset.ts";
import passwordSetHandler from "./api/auth/password/set.ts";
import recoveryCodesHandler from "./api/auth/recovery/codes.ts";
import recoveryRedeemHandler from "./api/auth/recovery/redeem.ts";
import manualRecoveryHandler from "./api/auth/recovery/manual.ts";
import homeverseRelinquishHandler from "./api/auth/homeverse/relinquish.ts";
import homeverseCancelHandler from "./api/auth/homeverse/cancel.ts";
import homeverseStatusHandler from "./api/auth/homeverse/status.ts";
import processRelinquishmentsCronHandler from "./api/cron/process-relinquishments.ts";
import starsHandler from "./lib/handlers/youniverse/stars.ts";
import constellationsHandler from "./lib/handlers/youniverse/constellations.ts";
import { isolatedLocalDb } from "./lib/localTestDb.ts";

dotenv.config({ path: ".env.local", override: true });
dotenv.config(); // fallback to .env for other keys

// STRICT GOVERNANCE: Local development strictly targets isolated in-memory test database.
// Primary Neon and Local Test Neon are strictly disconnected to prevent unapproved writes.
process.env.DATABASE_URL = "postgresql://isolated_local_test:mock@127.0.0.1:5432/portals_isolated_test_db";
const localSql = isolatedLocalDb.sql;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "dist")));

const apiKey = process.env.GEMINI_API_KEY;
const anthropicKey = process.env.ANTHROPIC_API_KEY;
const localAssistantUrl =
  process.env.LOCAL_ASSISTANT_URL || "http://127.0.0.1:8000/generate";
const lmStudioUrl = process.env.LM_STUDIO_URL || "http://172.20.20.20:1234/v1/chat/completions";

console.log("=== Server Startup ===");
console.log("LM Studio URL:", lmStudioUrl);
console.log("API Key present:", !!apiKey);
console.log(
  "API Key starts with:",
  apiKey ? apiKey.substring(0, 10) + "..." : "NOT SET"
);
console.log("Anthropic Key present:", !!anthropicKey);

const genAI = new GoogleGenerativeAI(apiKey);

// LM Studio Proxy
app.post("/api/lmstudio:generate", async (req, res) => {
  try {
    const { model, contents, systemInstruction, tools } = req.body;
    console.log("=== LM Studio API Request ===");
    console.log("Model:", model);

    // Convert Google Gemini format to OpenAI/LM Studio format
    const messages = [];

    // Add system instruction if present
    if (systemInstruction && systemInstruction.parts) {
      messages.push({
        role: "system",
        content: systemInstruction.parts.map(p => p.text).join("\n")
      });
    }

    // Convert contents
    if (contents) {
      contents.forEach(item => {
        const role = item.role === "model" ? "assistant" : item.role;
        const text = item.parts.map(p => p.text).join("\n");
        messages.push({ role, content: text });
      });
    }

    // Helper to fix Gemini Schema types (UPPERCASE) to OpenAI Schema types (lowercase)
    const fixSchema = (schema) => {
      if (!schema) return schema;
      const newSchema = { ...schema };
      if (newSchema.type && typeof newSchema.type === 'string') {
        newSchema.type = newSchema.type.toLowerCase();
      }
      if (newSchema.properties) {
        newSchema.properties = { ...newSchema.properties };
        for (const key in newSchema.properties) {
          newSchema.properties[key] = fixSchema(newSchema.properties[key]);
        }
      }
      if (newSchema.items) {
        newSchema.items = fixSchema(newSchema.items);
      }
      return newSchema;
    };

    // Convert Tools (Gemini -> OpenAI)
    let openAiTools = undefined;
    if (tools && tools.length > 0) {
      openAiTools = [];
      tools.forEach(toolGroup => {
        if (toolGroup.functionDeclarations) {
          toolGroup.functionDeclarations.forEach(decl => {
            openAiTools.push({
              type: "function",
              function: {
                name: decl.name,
                description: decl.description,
                parameters: fixSchema(decl.parameters)
              }
            });
          });
        }
      });
      console.log(`Included ${openAiTools.length} tools in request`);
    }

    const lmRequest = {
      model: model,
      messages: messages,
      temperature: 0.7,
      max_tokens: -1,
      stream: false,
      tools: openAiTools
    };

    console.log("Sending to LM Studio:", JSON.stringify({ ...lmRequest, messages: "[...]" }, null, 2));

    const lmRes = await fetch(lmStudioUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(lmRequest)
    });

    if (!lmRes.ok) {
      const errorText = await lmRes.text();
      console.error("LM Studio Error Body:", errorText);
      throw new Error(`LM Studio responded with ${lmRes.status}: ${lmRes.statusText} - ${errorText}`);
    }

    const lmData = await lmRes.json();
    console.log("LM Studio response received");

    // Convert back to Gemini format
    const candidates = lmData.choices.map(choice => {
      const parts = [];

      // Handle text content
      if (choice.message.content) {
        parts.push({ text: choice.message.content });
      }

      // Handle tool calls
      if (choice.message.tool_calls) {
        choice.message.tool_calls.forEach(tc => {
          let args = {};
          try {
            args = JSON.parse(tc.function.arguments);
          } catch (e) {
            console.error("Failed to parse tool arguments:", tc.function.arguments);
          }
          parts.push({
            functionCall: {
              name: tc.function.name,
              args: args
            }
          });
        });
      }

      return {
        content: {
          parts: parts,
          role: "model"
        },
        finishReason: choice.finish_reason === "stop" ? "STOP" : "OTHER"
      };
    });

    res.json({ candidates });

  } catch (error) {
    console.error("=== LM Studio Proxy Error ===");
    console.error(error);
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/gemini:generate", async (req, res) => {
  try {
    const {
      model: modelName,
      contents,
      generationConfig,
      tools,
      systemInstruction,
    } = req.body;

    console.log("=== Gemini API Request ===");
    console.log("Model:", modelName || "gemini-pro");
    console.log("API Key available:", !!apiKey);
    console.log("Contents length:", contents?.length);
    console.log(
      "Contents preview:",
      JSON.stringify(contents?.slice(0, 2), null, 2)
    );
    console.log(
      "Full request body:",
      JSON.stringify(
        { model: modelName, contents, generationConfig, systemInstruction },
        null,
        2
      )
    );
    // If the requested model is an Anthropic/Claude model, route to Anthropic API
    if (modelName && modelName.toLowerCase().startsWith("claude")) {
      // If the requested model is a local assistant, proxy to the configured local endpoint
      if (
        modelName === "local-assistant" ||
        (modelName && modelName.toLowerCase().startsWith("local:"))
      ) {
        try {
          console.log(
            "Routing request to local assistant at",
            localAssistantUrl
          );

          // If callers used modelName like 'local:my-assistant', include that name in the body
          const localBody = {
            model: modelName,
            contents,
            generationConfig,
            systemInstruction,
          };

          const localRes = await fetch(localAssistantUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(localBody),
          });

          const localData = await localRes.json();

          // Expect local server to return either { candidates: [...] } or { text: '...' }
          if (localData.candidates) {
            return res.json(localData);
          }

          const text = localData.text || localData.completion || "";
          return res.json({
            candidates: [{ content: { parts: [{ text }], role: "assistant" } }],
          });
        } catch (err) {
          console.error("Error calling local assistant:", err);
          return res
            .status(500)
            .json({ error: "Local assistant request failed." });
        }
      }

      if (!anthropicKey) {
        console.error("Anthropic API key not set but Claude model requested");
        return res
          .status(500)
          .json({ error: "Anthropic API key not configured on server." });
      }

      // Convert the Google-style contents array into a single prompt string suitable for Anthropic
      const buildText = (items) => {
        return (
          items
            .map((c) => {
              const roleLabel =
                c.role === "user"
                  ? "Human"
                  : c.role === "model"
                    ? "Assistant"
                    : c.role || "System";
              const partText = (c.parts || [])
                .map((p) => p.text || "")
                .join("\n");
              return `${roleLabel}: ${partText}`;
            })
            .join("\n") + "\nAssistant:"
        );
      };

      const prompt = buildText(contents || []);

      const anthropicBody = {
        model: modelName,
        prompt,
        max_tokens_to_sample: generationConfig?.maxOutputTokens || 1024,
        temperature: generationConfig?.temperature ?? 0.0,
      };

      const anthRes = await fetch("https://api.anthropic.com/v1/complete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": anthropicKey,
        },
        body: JSON.stringify(anthropicBody),
      });

      const anthData = await anthRes.json();

      // Anthropic returns a `completion` field (string). Normalize to the same response shape.
      const completionText =
        anthData.completion || anthData.completion?.content || "";

      const candidates = [
        {
          content: {
            parts: [{ text: completionText }],
            role: "assistant",
          },
        },
      ];

      return res.json({ candidates });
    }

    // Default: use Google Generative AI
    const model = genAI.getGenerativeModel({
      model: modelName || "gemini-1.5-flash",
      generationConfig,
      tools,
      systemInstruction,
    });

    const result = await model.generateContent(contents);
    const response = await result.response;

    // Handle different response types
    const candidates = [];
    if (response.candidates) {
      for (const candidate of response.candidates) {
        const parts = [];
        if (candidate.content && candidate.content.parts) {
          for (const part of candidate.content.parts) {
            if (part.text) {
              parts.push({ text: part.text });
            } else if (part.functionCall) {
              parts.push({ functionCall: part.functionCall });
            } else if (part.inlineData) {
              parts.push({ inlineData: part.inlineData });
            }
          }
        }
        candidates.push({
          content: {
            parts,
            role: candidate.content?.role,
          },
          finishReason: candidate.finishReason,
          groundingMetadata: candidate.groundingMetadata,
        });
      }
    }

    console.log("=== Gemini API Success ===");
    res.json({
      candidates,
      error: response.error ? { message: response.error.message } : undefined,
    });
  } catch (error) {
    console.error("=== Gemini API Error ===");
    console.error("Error message:", error.message);
    console.error("Error stack:", error.stack);
    console.error("Full error:", error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================================
// NEON NATIVE AUTH & CLAIM ENDPOINTS (LOCAL DEV DELEGATION)
// ============================================================================

// POST /api/claim — Neon DB Claim Handler
app.post("/api/claim", async (req, res) => {
  return claimHandler(req, res, { sql: localSql });
});

// GET /api/youniverseIdentity — Neon DB Identity Lookup
app.get("/api/youniverseIdentity", async (req, res) => {
  return youniverseIdentityHandler(req, res, { sql: localSql });
});

// GET /api/v1/auth/verify — Neon-native hash-backed session & email verification
app.get("/api/v1/auth/verify", async (req, res) => {
  return verifyHandler(req, res, { sql: localSql });
});

// POST /api/verify-token — RS256 handoff verification & Neon session establishment
app.post("/api/verify-token", async (req, res) => {
  return verifyTokenHandler(req, res, { sql: localSql });
});

// ============================================================================
// HUMAN CONTINUITY AUTHENTICATION ENDPOINTS (LOCAL DEV DELEGATION)
// ============================================================================

// POST /api/auth/password/login — Human continuity password authentication
app.post("/api/auth/password/login", async (req, res) => {
  return passwordLoginHandler(req, res, { sql: localSql });
});

// POST /api/auth/login — Alias compatibility
app.post("/api/auth/login", async (req, res) => {
  return passwordLoginHandler(req, res, { sql: localSql });
});

// POST /api/auth/logout — Session revocation & cookie clearance
app.post("/api/auth/logout", async (req, res) => {
  return logoutHandler(req, res, { sql: localSql });
});

// POST /api/auth/enroll — Password enrollment
app.post("/api/auth/enroll", async (req, res) => {
  return enrollHandler(req, res, { sql: localSql });
});

// POST /api/auth/password/recover — Password recovery request
app.post("/api/auth/password/recover", async (req, res) => {
  return passwordRecoverHandler(req, res, { sql: localSql });
});

// POST /api/auth/passkey/options — WebAuthn options generation
app.post("/api/auth/passkey/options", async (req, res) => {
  return passkeyOptionsHandler(req, res, { sql: localSql });
});

// POST /api/auth/passkey/verify — WebAuthn verification
app.post("/api/auth/passkey/verify", async (req, res) => {
  return passkeyVerifyHandler(req, res, { sql: localSql });
});

// GET & POST /api/auth/recovery/codes — Offline recovery codes management
app.all("/api/auth/recovery/codes", async (req, res) => {
  return recoveryCodesHandler(req, res, { sql: localSql });
});

// POST /api/auth/recovery/redeem — Recovery code redemption
app.post("/api/auth/recovery/redeem", async (req, res) => {
  return recoveryRedeemHandler(req, res, { sql: localSql });
});

// POST /api/auth/password/reset — Single-use password reset token consumption
app.post("/api/auth/password/reset", async (req, res) => {
  return passwordResetHandler(req, res, { sql: localSql });
});

// POST /api/auth/password/set — Set or update human continuity password
app.post("/api/auth/password/set", async (req, res) => {
  return passwordSetHandler(req, res, { sql: localSql });
});

// GET & POST /api/auth/recovery/manual — Layer 3 controlled manual recovery
app.all("/api/auth/recovery/manual", async (req, res) => {
  return manualRecoveryHandler(req, res, { sql: localSql });
});

// POST /api/auth/homeverse/relinquish — Initiate 30-day Homeverse cooldown
app.post("/api/auth/homeverse/relinquish", async (req, res) => {
  return homeverseRelinquishHandler(req, res, { sql: localSql });
});

// POST /api/auth/homeverse/cancel — Cancel pending Homeverse relinquishment
app.post("/api/auth/homeverse/cancel", async (req, res) => {
  return homeverseCancelHandler(req, res, { sql: localSql });
});

// GET /api/auth/homeverse/status — Check Homeverse relinquishment cooldown status
app.get("/api/auth/homeverse/status", async (req, res) => {
  return homeverseStatusHandler(req, res, { sql: localSql });
});

// GET & POST /api/cron/process-relinquishments — Scheduled expired relinquishment sweep
app.all("/api/cron/process-relinquishments", async (req, res) => {
  return processRelinquishmentsCronHandler(req, res, { sql: localSql });
});

// ============================================================================
// WEAVER — AI COMPONENT GENERATION ENGINE
// POST /api/weaver/generate
// ============================================================================

/**
 * Rate limiter scoped exclusively to the Weaver endpoint.
 *
 * Limits:
 *   - 10 requests per 10-minute window per IP.
 *   - Responds with 429 and a Retry-After header on breach.
 *
 * This is a hard budget guard in addition to the JWT auth layer.
 * Adjust WEAVER_RATE_LIMIT_MAX / WEAVER_RATE_LIMIT_WINDOW_MS in .env
 * to tune without a code deploy.
 */
const weaverRateLimiter = rateLimit({
  windowMs: parseInt(process.env.WEAVER_RATE_LIMIT_WINDOW_MS ?? "600000", 10), // 10 min
  max: parseInt(process.env.WEAVER_RATE_LIMIT_MAX ?? "10", 10),
  standardHeaders: true,   // Return rate-limit headers (RateLimit-*)
  legacyHeaders: false,     // Disable X-RateLimit-* legacy headers
  keyGenerator: (req) => {
    // Prefer the verified userId so the limit is per-user (not per-proxy IP).
    return req.user?.userId ?? req.ip;
  },
  handler: (req, res) => {
    console.warn(`[Weaver] Rate limit breached — key=${req.user?.userId ?? req.ip}`);
    return res.status(429).json({
      success: false,
      error: "rate_limit_exceeded",
      message: "Too many generation requests. Please wait before trying again.",
    });
  },
});

// Bind localSql explicitly so local dev verification never queries unreachable DATABASE_URL.
const verifyLocalJwt = (req, res, next) => verifyJwt(req, res, next, { sql: localSql });

// Note: verifyLocalJwt runs BEFORE weaverRateLimiter so the keyGenerator
// can use req.user.userId for per-user bucketing.
app.post(
  "/api/weaver/generate",
  verifyLocalJwt,
  weaverRateLimiter,
  weaverGenerateHandler
);

// ============================================================================
// NOTNOTES — ARTIFACT PERSISTENCE & PUBLISHING LIFECYCLE
// POST / PUT / PATCH /api/not-notes/artifact, update, publish, unpublish, widgets
// ============================================================================
app.post(
  "/api/not-notes/artifact",
  verifyLocalJwt,
  (req, res) => {
    const action = req.body?.action;
    if (action === "update") return updateWeaverArtifactHandler(req, res, { sql: localSql });
    if (action === "publish") return publishWeaverWidgetHandler(req, res, { sql: localSql });
    if (action === "unpublish") return unpublishWeaverWidgetHandler(req, res, { sql: localSql });
    if (action === "archive") return archiveWeaverArtifactHandler(req, res, { sql: localSql });
    return saveWeaverArtifactHandler(req, res, { sql: localSql });
  }
);

app.put(
  "/api/not-notes/artifact",
  verifyLocalJwt,
  (req, res) => updateWeaverArtifactHandler(req, res, { sql: localSql })
);

app.patch(
  "/api/not-notes/artifact",
  verifyLocalJwt,
  (req, res) => {
    const action = req.body?.action;
    if (action === "publish") return publishWeaverWidgetHandler(req, res, { sql: localSql });
    if (action === "unpublish") return unpublishWeaverWidgetHandler(req, res, { sql: localSql });
    if (action === "archive") return archiveWeaverArtifactHandler(req, res, { sql: localSql });
    return updateWeaverArtifactHandler(req, res, { sql: localSql });
  }
);

app.post(
  "/api/not-notes/update",
  verifyLocalJwt,
  (req, res) => updateWeaverArtifactHandler(req, res, { sql: localSql })
);

app.post(
  "/api/not-notes/publish",
  verifyLocalJwt,
  (req, res) => publishWeaverWidgetHandler(req, res, { sql: localSql })
);

app.post(
  "/api/not-notes/unpublish",
  verifyLocalJwt,
  (req, res) => unpublishWeaverWidgetHandler(req, res, { sql: localSql })
);

app.get(
  "/api/not-notes/archive",
  verifyLocalJwt,
  (req, res) => archiveWeaverArtifactHandler(req, res, { sql: localSql })
);

app.post(
  "/api/not-notes/archive",
  verifyLocalJwt,
  (req, res) => archiveWeaverArtifactHandler(req, res, { sql: localSql })
);

app.get(
  "/api/not-notes/widgets",
  verifyLocalJwt,
  (req, res) => getWeavedWidgetsHandler(req, res, { sql: localSql })
);

app.get(
  "/api/not-notes/submissions",
  (req, res) => notNotesSubmissionsHandler(req, res, { sql: localSql })
);

// ============================================================================
// YOUNIVERSE STARFIELD & CONSTELLATIONS
// GET /api/youniverse/stars
// GET / PUT /api/youniverse/constellations
// ============================================================================
app.get("/api/youniverse/stars", async (req, res) => {
  return starsHandler(req, res, { sql: localSql });
});

app.get("/api/youniverse/constellations", async (req, res) => {
  return constellationsHandler(req, res, { sql: localSql });
});

app.put("/api/youniverse/constellations", async (req, res) => {
  return constellationsHandler(req, res, { sql: localSql });
});

// ============================================================================
// YOUNIVERSE CONTEXT — SERVER-VERIFIED OWNER GATE
// GET /api/youniverse/:handle/context
// Uses Neon-native hash-backed session & identity verification
// ============================================================================
app.get("/api/youniverse/:handle/context", async (req, res) => {
  return contextHandler(req, res, { sql: localSql });
});

// ============================================================================
// YOUNIVERSE PUBLIC DATA & COLLECTION POINT CAPTURE
// GET / POST /api/youniverse/:handle/public
// ============================================================================
app.get(
  "/api/youniverse/:handle/public",
  async (req, res) => {
    return getYouniversePublicDataHandler(req, res, { sql: localSql });
  }
);

app.post(
  "/api/youniverse/:handle/public",
  async (req, res) => {
    return getYouniversePublicDataHandler(req, res, { sql: localSql });
  }
);

// ============================================================================
// BROWSER PROXY — Frame-Stripping Sovereign Web Fetcher
// GET /api/browser/proxy?url=<encoded-url>
// Fetches remote pages server-side, strips X-Frame-Options/CSP headers,
// and injects a <base> tag so relative links resolve correctly.
// ============================================================================
app.get("/api/browser/proxy", proxyBrowserHandler);

// Serve the React app for any non-API routes
app.use((req, res, next) => {
  if (req.path.startsWith("/api")) return next();
  res.sendFile(path.join(__dirname, "dist", "index.html"));
});

const server = app.listen(3002, () => {
  console.log("Server running on http://localhost:3002");
});

// Set timeout to 10 minutes to allow for slow local LLM responses
server.setTimeout(600000);
