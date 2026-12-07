import { connection } from "next/server";
import { serverAllowsPrivate } from "@/lib/net/ssrfGuard";

/** 前端据此决定是否显示「允许扫描私网」开关 */
export async function GET() {
  // 运行时读取环境变量，避免构建期预渲染固化
  await connection();
  return Response.json({ allowPrivateNetwork: serverAllowsPrivate() });
}
