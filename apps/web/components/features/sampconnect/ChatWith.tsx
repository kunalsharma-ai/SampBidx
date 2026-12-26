"use client";
import { MessageCircle } from "lucide-react";
import { Button } from "@/components/ui";
import { openConnect, useConnect } from "@/lib/connect";
import { useMe } from "@/lib/hooks";

/** Opens the SampConnect panel on the chat with this colleague. Nothing is shown while SampConnect is off, or for oneself. */
export function ChatWith({ person, compact, onOpen }: { person: { id: string; name: string; status?: string }; compact?: boolean; onOpen?: () => void }) {
  const { data: me } = useMe();
  const { on } = useConnect();
  if (!on || !me || me.id === person.id || (person.status && person.status !== "ACTIVE")) return null;
  return (
    <Button size="sm" variant={compact ? "ghost" : "soft"} icon={<MessageCircle className="size-4" />} aria-label={`Chat with ${person.name}`} title="Chat"
      onClick={(e) => { e.stopPropagation(); onOpen?.(); openConnect({ withUserId: person.id }); }}>{compact ? undefined : "Chat"}</Button>
  );
}
