import { ATOM_OBSERVER_INSTRUCTION } from "../core/prompt";

export interface GenerateAtomHintOptions {
  apiEndpoint?: string;
  token?: string | null;
  model?: string;
}

export async function generateAtomAiHint(
  contextText: string,
  options?: GenerateAtomHintOptions
): Promise<string> {
  try {
    const endpoint = options?.apiEndpoint || "/api/gemini";
    let token = options?.token;

    if (!token && typeof window !== "undefined") {
      token =
        localStorage.getItem("youniverse_session_token") ||
        localStorage.getItem("weaver_jwt");
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(endpoint, {
      method: "POST",
      credentials: "same-origin",
      headers,
      body: JSON.stringify({
        model: options?.model || "gemini-1.5-flash",
        systemInstruction: {
          parts: [{ text: ATOM_OBSERVER_INSTRUCTION }],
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
      throw new Error(`API error: ${response.statusText}`);
    }

    const data = await response.json();
    if (data.candidates && data.candidates[0]?.content?.parts?.[0]?.text) {
      return data.candidates[0].content.parts[0].text.trim();
    }

    return contextText.length > 50 ? contextText.slice(0, 50) + "..." : contextText;
  } catch (error) {
    console.error("Atom Hint generation failed:", error);
    return contextText.length > 50 ? contextText.slice(0, 50) + "..." : contextText;
  }
}
