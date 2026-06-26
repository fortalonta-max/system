import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet, createRootRouteWithContext, HeadContent, Scripts,
} from "@tanstack/react-router";
import { Suspense, lazy } from "react";
import appCss from "../styles.css?url";

const ClientApp = lazy(() => import("@/components/ClientApp"));

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Sales & Inventory Management" },
      { name: "description", content: "Offline-first POS and inventory management." },
      { property: "og:title", content: "Sales & Inventory Management" },
      { name: "twitter:title", content: "Sales & Inventory Management" },
      { property: "og:description", content: "Offline-first POS and inventory management." },
      { name: "twitter:description", content: "Offline-first POS and inventory management." },
      { property: "og:image", content: "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/59394949-12ac-4d7b-ae1e-a81933b00e01/id-preview-8241a240--a349a575-1789-435b-925d-433ed4b0b422.lovable.app-1780054156300.png" },
      { name: "twitter:image", content: "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/59394949-12ac-4d7b-ae1e-a81933b00e01/id-preview-8241a240--a349a575-1789-435b-925d-433ed4b0b422.lovable.app-1780054156300.png" },
      { name: "twitter:card", content: "summary_large_image" },
      { property: "og:type", content: "website" },
    ],
    links: [{ rel: "stylesheet", href: appCss }],
  }),
  shellComponent: RootShell,
  component: RootComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head><HeadContent /></head>
      <body>{children}<Scripts /></body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  return (
    <QueryClientProvider client={queryClient}>
      <Suspense fallback={<div className="flex h-screen items-center justify-center text-muted-foreground">Loading…</div>}>
        <ClientApp>
          <Outlet />
        </ClientApp>
      </Suspense>
    </QueryClientProvider>
  );
}
