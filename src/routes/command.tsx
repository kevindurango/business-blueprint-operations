import { createFileRoute } from "@tanstack/react-router";
import { CommandCentre } from "@/components/cc/CommandCentre";

export const Route = createFileRoute("/command")({
  head: () => ({
    meta: [
      { title: "Command Centre · Business Blueprint" },
      {
        name: "description",
        content: "Business Blueprint's projects, milestones and team worklists.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CommandPage,
});

function CommandPage() {
  return (
    <main className="min-h-screen bg-background font-sans text-foreground">
      <CommandCentre />
    </main>
  );
}
