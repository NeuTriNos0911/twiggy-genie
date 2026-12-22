import type { NextRequest } from "next/server";
import { createTwiggyMcpHttpHandler } from "@/mcp/handler";

const handleMcpRequest = createTwiggyMcpHttpHandler();

export async function POST(request: NextRequest): Promise<Response> {
  return handleMcpRequest(request);
}

export async function GET(request: NextRequest): Promise<Response> {
  return handleMcpRequest(request);
}

export async function DELETE(request: NextRequest): Promise<Response> {
  return handleMcpRequest(request);
}
