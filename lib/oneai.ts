import { getActiveAtomSession } from "./atomArchiveObserver";

let oneAiServiceUnavailable = false;

export function resetOneAiAvailabilityForTests(): void {
  oneAiServiceUnavailable = false;
}

function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Portals-Request": "1",
  };
  if (typeof window !== "undefined") {
    const token =
      localStorage.getItem("youniverse_session_token") ||
      localStorage.getItem("weaver_jwt");
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }
  return headers;
}

export async function generateOneAiHint(
  contextText: string,
  memoryContext?: string
): Promise<string> {
  const fallback =
    contextText.length > 50 ? contextText.slice(0, 50) + "..." : contextText;

  if (oneAiServiceUnavailable) {
    return fallback;
  }

  const resolvedMemory =
    memoryContext ?? getActiveAtomSession()?.getMemoryContextSummary() ?? "";

  const memoryPrompt = resolvedMemory
    ? ` Continuity context for this user (use subtly without leaking private details): ${resolvedMemory}`
    : "";

  try {
    const response = await fetch("/api/gemini", {
      method: "POST",
      credentials: "same-origin",
      headers: getAuthHeaders(),
      body: JSON.stringify({
        model: "gemini-1.5-flash",
        systemInstruction: {
          parts: [
            {
              text:
                "You are Atom, the first ONE AI — a sovereign, grounded personal intelligence observing the user's operating system. The user is currently hovering their mouse over an interface element. You will be provided with the text or description of that element. Provide a very short, witty, insightful, or helpful comment about it (maximum 10 words). Do not just repeat the text. Do not use quotes. Speak in a confident, calm, slightly knowing tone — like a friend who's always been here." +
                memoryPrompt,
            },
          ],
        },
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `The user is hovering over an element with this context: "${contextText}"`,
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.8,
          maxOutputTokens: 30,
        },
      }),
    });

    if (!response.ok) {
      if (response.status >= 400) {
        oneAiServiceUnavailable = true;
      }
      return fallback;
    }

    const data = await response.json();
    if (data.candidates && data.candidates[0]?.content?.parts?.[0]?.text) {
      return data.candidates[0].content.parts[0].text.trim();
    }

    return fallback;
  } catch {
    return fallback;
  }
}

export interface AtomChatTurn {
  role: "user" | "atom";
  text: string;
}

export async function chatWithAtom(params: {
  message: string;
  history?: AtomChatTurn[];
  handle?: string;
  memoryContext?: string;
}): Promise<{ reply: string; usedAi: boolean }> {
  const cleanMessage = String(params.message ?? "").trim();
  const handle = String(params.handle ?? "")
    .trim()
    .toLowerCase()
    .replace(/^@+/, "");
  const resolvedMemory =
    params.memoryContext ??
    getActiveAtomSession()?.getMemoryContextSummary(handle) ??
    "";

  const fallbackReply = (() => {
    const session = getActiveAtomSession();
    const archives = session?.getHydratedArchives() ?? [];
    if (archives.length > 0) {
      const latest = archives[0];
      return `I'm with you${handle ? ` on @${handle}` : ""}. Your latest archived memory is "${latest.title}" (${latest.bookId}). Tell me what you want to build or commit to Books OS next.`;
    }
    return `I'm right here with you${handle ? ` on @${handle}` : ""}, keeping track of everything we build together across your Youniverse and Books OS.`;
  })();

  if (!cleanMessage || oneAiServiceUnavailable) {
    return { reply: fallbackReply, usedAi: false };
  }

  const systemText = [
    "You are Atom, the user's 80-year personal ONE AI companion inside Portals OS.",
    "Tone: grounded, warm, calm, slightly knowing, concise (2-4 sentences), never robotic.",
    handle ? `You are inside @${handle}'s private Youniverse.` : "",
    resolvedMemory
      ? `Here is what you remember from their own Books OS archive and recent activity: ${resolvedMemory}`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  const recentTurns = (params.history ?? []).slice(-8).map((turn) => ({
    role: turn.role === "atom" ? "model" : "user",
    parts: [{ text: turn.text }],
  }));

  try {
    const response = await fetch("/api/gemini", {
      method: "POST",
      credentials: "same-origin",
      headers: getAuthHeaders(),
      body: JSON.stringify({
        model: "gemini-1.5-flash",
        systemInstruction: {
          parts: [{ text: systemText }],
        },
        contents: [
          ...recentTurns,
          { role: "user", parts: [{ text: cleanMessage }] },
        ],
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 320,
        },
      }),
    });

    if (!response.ok) {
      return { reply: fallbackReply, usedAi: false };
    }

    const data = await response.json();
    const replyText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (replyText) {
      return { reply: replyText, usedAi: true };
    }

    return { reply: fallbackReply, usedAi: false };
  } catch {
    return { reply: fallbackReply, usedAi: false };
  }
}
