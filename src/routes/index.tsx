import { createFileRoute } from "@tanstack/react-router";
import { CalendarDashboard } from "@/components/CalendarDashboard";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Calendar · Business Blueprint" },
      {
        name: "description",
        content:
          "An interactive calendar dashboard with monthly and yearly views, day event badges and quick links to every event.",
      },
      { property: "og:title", content: "Calendar · Business Blueprint" },
      {
        property: "og:description",
        content:
          "An interactive calendar dashboard with monthly and yearly views, day event badges and quick links to every event.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  return (
    <main className="min-h-screen bg-background font-sans text-foreground">
      <CalendarDashboard />
    </main>
  );
}
