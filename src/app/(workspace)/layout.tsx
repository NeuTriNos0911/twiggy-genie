import { Suspense, type ReactNode } from "react";
import ChatWorkspace from "@/app/chat/ChatWorkspace";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <main className="flex h-dvh items-center justify-center text-sm text-[var(--workspace-muted)]">
          Opening workspace…
        </main>
      }
    >
      <ChatWorkspace>{children}</ChatWorkspace>
    </Suspense>
  );
}
