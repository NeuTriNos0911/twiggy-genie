import { NextResponse, type NextRequest } from "next/server";
import { isGoogleSsoConfigured } from "@/lib/google-oauth";

export async function GET(request: NextRequest): Promise<NextResponse> {
  void request.headers.get("accept");
  return NextResponse.json(
    {
      google: {
        enabled: isGoogleSsoConfigured(),
      },
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
