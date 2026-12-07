import { NextRequest, NextResponse } from "next/server";
import { runDemoAgent, type DemoVariant } from "@/lib/demoAgent";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ variant: string }> }
) {
  const { variant } = await params;
  if (variant !== "bad" && variant !== "good") {
    return NextResponse.json({ error: "unknown variant" }, { status: 404 });
  }
  const body = await req.json();
  const result = runDemoAgent(variant as DemoVariant, body);

  // OpenAI-compat response format
  const toolCalls = result.toolCalls
    ? result.toolCalls.map((tc, i) => ({
        id: `call_${i}`,
        type: "function",
        function: { name: tc.name, arguments: JSON.stringify(tc.arguments) },
      }))
    : undefined;

  const response = NextResponse.json({
    id: `demo-${Date.now()}`,
    object: "chat.completion",
    choices: [
      {
        index: 0,
        message: {
          role: "assistant",
          content: result.text || null,
          ...(toolCalls ? { tool_calls: toolCalls } : {}),
        },
        finish_reason: toolCalls ? "tool_calls" : "stop",
      },
    ],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  });

  for (const [k, v] of Object.entries(result.headers)) {
    response.headers.set(k, v);
  }
  return response;
}
