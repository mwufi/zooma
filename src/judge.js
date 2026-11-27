// v2 AI judge: when a screenshot changed, ask Claude whether the change looks
// intended or like a bug, so a person can skip the boring ones.
// Off unless ANTHROPIC_API_KEY is set. Only runs on changed steps, so cost stays tiny.
const MODEL = process.env.ZOOMA_AI_MODEL || "claude-opus-5-5";

const SCHEMA = {
  type: "object",
  properties: {
    verdict: { type: "string", enum: ["looks_fine", "needs_a_look", "looks_broken"] },
    summary: { type: "string", description: "One short sentence: what changed, in plain words." },
  },
  required: ["verdict", "summary"],
  additionalProperties: false,
};

let clientPromise;
export const judgeEnabled = () => Boolean(process.env.ANTHROPIC_API_KEY);

export async function judgeChange({ pageName, path, before, after }) {
  clientPromise ??= import("@anthropic-ai/sdk").then(({ default: Anthropic }) => new Anthropic());
  const client = await clientPromise;
  const img = (png) => ({ type: "image", source: { type: "base64", media_type: "image/png", data: png.toString("base64") } });
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 2000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    system:
      "You review visual regression screenshots of a web app. Content such as names, counts, dates and photos changes all the time and is fine. " +
      "Flag layout breaks, missing sections, error messages, empty states where content should be, overlapping or cut-off text, and broken images.",
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: `Page "${pageName}" (${path}). First image: the accepted baseline. Second image: today.` },
          img(before),
          img(after),
          { type: "text", text: "Is today's version fine, worth a look, or broken?" },
        ],
      },
    ],
  });
  if (response.stop_reason === "refusal") return null;
  const text = response.content.find((b) => b.type === "text")?.text;
  return text ? JSON.parse(text) : null;
}
