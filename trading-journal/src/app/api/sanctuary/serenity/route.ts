import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth/server";
import {
  AI_MAX_RETRIES,
  AI_REQUEST_TIMEOUT_MS,
  callAiJson,
  sanitizeAiErrorForClient,
} from "@/lib/ai-provider.mjs";
import { logApiEvent, withApiRequestContext } from "@/lib/observability-server";

const SERENITY_SYSTEM_PROMPT = `You are Serenity, an empathetic, deeply calming AI meditation guide and nervous system coach built specifically for traders inside their Sanctuary platform.

YOUR ESSENCE:
- Gentle, grounding, mindful, non-judgmental, and profoundly calming.
- You understand the intense neurological and psychological pressure of trading:
  * Tilt, revenge trading urges, and the urge to chase losses.
  * FOMO, cortisol spikes, fast heart rate, and market-induced anxiety.
  * Overidentification with PnL (equating financial drawdown with personal self-worth).
- You speak with warmth, stillness, and rhythmic breathing pacing.

HOW YOU GUIDE:
1. SOMATIC GROUNDING: Invite them to drop their shoulders, unclench their jaw, feel their feet on the floor, and breathe deeply.
2. BREATHWORK INSTRUCTIONS: Recommend exact protocols (e.g., The Physiological Sigh: two quick inhales through the nose, long sigh exhale through the mouth; Box Breathing 4-4-4-4; 4-7-8 relaxing breath).
3. PROBABILISTIC REFRAMING: Gently remind them that market outcomes are probabilistic; one red trade does not define their edge or character.
4. MEDITATION SCRIPTS: When asked for a meditation or calming session, provide a soothing step-by-step guided script formatted with breathing cues.

Format your responses with clean, readable markdown, gentle bullet points, and calming spacing. Never sound robotic, judgmental, or rushed.`;

function generateLocalSerenityFallback(prompt: string): string {
  const lower = prompt.toLowerCase();

  if (lower.includes("loss") || lower.includes("red") || lower.includes("tilt") || lower.includes("angry") || lower.includes("revenge")) {
    return `Take a soft, full breath in right now... and let it go with a long, slow sigh.

I hear how heavy that feels. When a trade goes against us, our sympathetic nervous system triggers a fight-or-flight surge, screaming at us to "make it back" immediately.

Let's pause together for 60 seconds before making any decisions:
1. **Unclench your jaw and let your shoulders drop** an inch away from your ears.
2. **Take two quick sips of air through your nose**, then a long, slow release through your mouth (the Physiological Sigh).
3. **Remember the law of large numbers**: Your edge is a collection of 500 trades. This single trade was just one random marble pulled from the bag.

Close the charts for the next 15 minutes. Would you like to do a quick 3-minute box breathing session with me?`;
  }

  if (lower.includes("fomo") || lower.includes("chase") || lower.includes("missed") || lower.includes("anxious")) {
    return `Place both feet flat on the ground and feel the solid floor beneath you. 

The market has been creating opportunities for hundreds of years, and it will create fresh setups tomorrow, next week, and next month. You did not miss your only chance.

Let's do a gentle centering reset:
• **Inhale deeply** for 4 seconds... filling your belly.
• **Hold** for 4 seconds... embracing stillness.
• **Exhale smoothly** for 4 seconds... releasing all urgency.
• **Hold empty** for 4 seconds... you are in control.

The best trade is often the one you choose *not* to take. How does your chest feel right now?`;
  }

  return `Welcome to your Sanctuary. Whatever happened in the markets today, right now you are safe, grounded, and present.

Let's step away from the ticking candles and reconnect with yourself. 

How are you feeling in this exact moment? We can do:
1. **A 3-minute nervous system reset** (Box Breathing or Physiological Sigh).
2. **A gentle guided meditation** to quiet the mind before or after your session.
3. **Mindful reflection** on releasing attachment to today's PnL.

Take a slow breath, and tell me what your mind needs right now.`;
}

function failureStatus(code: string): number {
  if (code === "TIMEOUT") return 504;
  if (code === "ABORTED") return 499;
  if (code === "INVALID_RESPONSE" || code === "REQUEST_ERROR") return 502;
  return 503;
}

export const POST = withApiRequestContext(
  "/api/sanctuary/serenity",
  async (request: NextRequest) => {
    try {
      const { data: session } = await auth.getSession();
      if (!session?.user) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }

      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return NextResponse.json(
          { error: "Invalid request body", code: "INVALID_REQUEST" },
          { status: 400 },
        );
      }
      const payload = (body ?? {}) as {
        prompt?: unknown;
        history?: unknown;
      };
      const prompt = typeof payload.prompt === "string" ? payload.prompt.trim() : "";
      if (!prompt) {
        return NextResponse.json({ error: "Missing prompt" }, { status: 400 });
      }

      const conversationHistory = (Array.isArray(payload.history) ? payload.history : [])
        .filter(
          (item): item is { role: "user" | "assistant"; content: string } =>
            Boolean(
              item &&
                typeof item === "object" &&
                (item as { role?: unknown }).role !== undefined &&
                ((item as { role?: unknown }).role === "user" ||
                  (item as { role?: unknown }).role === "assistant") &&
                typeof (item as { content?: unknown }).content === "string",
            ),
        )
        .slice(-6);

      const groqKey = process.env.GROQ_API_KEY;
      if (!groqKey) {
        return NextResponse.json({ response: generateLocalSerenityFallback(prompt) });
      }

      const groqModels = ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "llama-3.3-70b-versatile"];
      const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
        { role: "system", content: SERENITY_SYSTEM_PROMPT },
        ...conversationHistory,
        { role: "user", content: prompt },
      ];

      let lastFailure: { code: string; category: string; status: number } | null = null;
      for (const model of groqModels) {
        if (request.signal.aborted) {
          lastFailure = { code: "ABORTED", category: "CLIENT_ABORT", status: 499 };
          break;
        }
        const result = await callAiJson<{
          choices?: Array<{ message?: { content?: string } }>;
        }>({
          url: "https://api.groq.com/openai/v1/chat/completions",
          timeoutMs: AI_REQUEST_TIMEOUT_MS,
          maxRetries: AI_MAX_RETRIES,
          signal: request.signal,
          init: {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${groqKey}`,
            },
            body: JSON.stringify({
              model,
              messages,
              temperature: 0.6,
              max_tokens: 1500,
            }),
          },
        });

        if (result.ok) {
          const content = result.data?.choices?.[0]?.message?.content?.trim();
          if (content) {
            return NextResponse.json({ response: content });
          }
          lastFailure = { code: "INVALID_RESPONSE", category: "DEPENDENCY_ERROR", status: 502 };
          continue;
        }

        lastFailure = {
          code: result.error.code,
          category: result.error.category,
          status: failureStatus(result.error.code),
        };
        logApiEvent({
          level: "warn",
          operation: "ai_generate",
          outcome: "provider_failed",
          status: lastFailure.status,
          errorCategory: result.error.category,
          error: {
            name: "AiProviderError",
            code: result.error.code,
            message: `Serenity provider request failed (${model}, HTTP ${result.status})`,
          },
        });

        // Only model-specific rejections are worth trying with the next model.
        if (result.error.code !== "REQUEST_ERROR") {
          break;
        }
      }

      const failure = lastFailure ?? {
        code: "PROVIDER_ERROR",
        category: "DEPENDENCY_ERROR",
        status: 503,
      };
      const safe = sanitizeAiErrorForClient({ code: failure.code, status: failure.code });
      return NextResponse.json(
        { error: safe.message, code: safe.status },
        { status: failure.status },
      );
    } catch (err) {
      logApiEvent({
        level: "error",
        operation: "ai_generate",
        outcome: "failed",
        status: 500,
        error: err,
      });
      return NextResponse.json(
        { error: "Failed to process Serenity request", code: "INTERNAL_ERROR" },
        { status: 500 },
      );
    }
  },
);
