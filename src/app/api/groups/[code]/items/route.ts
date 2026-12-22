import { NextResponse, type NextRequest } from "next/server";
import {
  readBoundedJsonBody,
  requireAuthenticatedRequest,
  toApiErrorResponse,
} from "@/lib/http-auth";
import { removeGroupOrderItem, upsertGroupOrderItem } from "@/services/group-orders";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ code: string }> },
): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    const { code } = await context.params;
    const body = await readBoundedJsonBody(request);
    const group = await upsertGroupOrderItem(auth, code, body);
    return NextResponse.json({ group }, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ code: string }> },
): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    const { code } = await context.params;
    const body = await readBoundedJsonBody(request);
    const group = await removeGroupOrderItem(auth, code, body);
    return NextResponse.json({ group }, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
