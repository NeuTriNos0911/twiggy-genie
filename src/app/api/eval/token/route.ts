import { NextResponse } from "next/server";
import { extractClientIdentifier, readBoundedJsonBody, toAuthErrorResponse } from "@/lib/http-auth";
import { createEvalUserToken } from "@/services/auth";

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const body = await readBoundedJsonBody(request);
    const clientIdentifier = extractClientIdentifier(request);
    const provisioned = await createEvalUserToken(body, { clientIdentifier });

    return NextResponse.json(
      { token: provisioned.token },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error: unknown) {
    return toAuthErrorResponse(error);
  }
}
