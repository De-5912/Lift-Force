import Link from "next/link";
import {
  selectConversation,
  messagePageSize,
  messagePageOffset,
} from "@/lib/conversations";
import { requireUser } from "@/lib/data";
import { db } from "@/lib/supabase/server";
import { PageTitle, Empty, Field, Badge } from "@/components/ui";
import { ActionForm, CommandButton } from "@/components/action-form";
type Conversation = {
  id: string;
  job_id: string;
  company_id: string;
  applicant_id: string;
  jobs: { title: string };
  profiles: { name: string };
  conversation_participants: { user_id: string; last_read_at: string }[];
};
export default async function Messages({
  searchParams,
}: {
  searchParams: Promise<{
    id?: string;
    job?: string;
    applicant?: string;
    page?: string;
  }>;
}) {
  const user = await requireUser(),
    query = await searchParams,
    client = await db();
  const { data, error } = await client
    .from("conversations")
    .select(
      "*,jobs(title),profiles!conversations_applicant_id_fkey(name),conversation_participants(user_id,last_read_at)",
    )
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  const conversations = data as unknown as Conversation[];
  const selected = selectConversation(conversations, query);
  const offset = messagePageOffset(query.page);
  const [window, counts] = await Promise.all([
    selected
      ? client
          .from("messages")
          .select("*")
          .eq("conversation_id", selected.id)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(offset, offset + messagePageSize)
      : Promise.resolve({ data: [], error: null }),
    client.rpc("unread_conversation_counts"),
  ]);
  if (window.error || counts.error)
    throw new Error("Could not load project messages.");
  const hasOlder = (window.data?.length ?? 0) > messagePageSize;
  const messages = (window.data ?? []).slice(0, messagePageSize).reverse();
  const unreadById = new Map<string, number>(
    (counts.data ?? []).map(
      (row: { conversation_id: string; unread: number }) => [
        row.conversation_id,
        row.unread,
      ],
    ),
  );
  return (
    <>
      <PageTitle
        title="Project messages"
        description="Conversations are available after an application, proposal or vendor invitation."
      />
      {!selected ? (
        <Empty
          title={
            conversations.length
              ? "Conversation unavailable"
              : "No conversations"
          }
          body={
            conversations.length
              ? "Open your inbox to choose the right recipient."
              : "Apply, invite a vendor or receive a submission to start a project conversation."
          }
          href={conversations.length ? "/dashboard/messages" : undefined}
          action={conversations.length ? "Open inbox" : undefined}
        />
      ) : (
        <div className="message-layout">
          <div className="conversation-list">
            {conversations.map((c) => {
              const unread = unreadById.get(c.id) ?? 0;
              return (
                <Link
                  key={c.id}
                  className="conversation-link"
                  href={`/dashboard/messages?id=${c.id}`}
                >
                  <strong>{c.jobs.title}</strong>
                  {c.profiles.name}{" "}
                  {unread > 0 && <Badge tone="green">{unread} unread</Badge>}
                </Link>
              );
            })}
          </div>
          <div className="panel">
            <h2>{selected.jobs.title}</h2>
            <CommandButton
              op="read_conversation"
              values={{ id: selected.id }}
              label="Mark as read"
            />
            <div className="message-list">
              {hasOlder && (
                <Link
                  href={`/dashboard/messages?id=${selected.id}&page=${offset / messagePageSize + 2}`}
                >
                  Older messages
                </Link>
              )}
              {offset > 0 && (
                <Link
                  href={`/dashboard/messages?id=${selected.id}&page=${offset / messagePageSize}`}
                >
                  Newer messages
                </Link>
              )}
              {messages.map((m) => (
                <article
                  className={`message ${m.sender_id === user.id ? "mine" : ""}`}
                  key={m.id}
                >
                  <p>{m.body}</p>
                  <small>
                    {m.sender_id === user.id
                      ? "You"
                      : m.sender_id === selected.company_id
                        ? "Company"
                        : selected.profiles.name}{" "}
                    ·{" "}
                    {new Date(m.created_at).toLocaleString("en-IN", {
                      timeZone: "Asia/Kolkata",
                    })}
                  </small>
                </article>
              ))}
            </div>
            <ActionForm
              op="message"
              values={{ conversation_id: selected.id }}
              submit="Send message"
            >
              <Field label="Message">
                <textarea
                  name="body"
                  required
                  maxLength={5000}
                  placeholder="Discuss scope, availability or mobilization…"
                />
              </Field>
            </ActionForm>
            <p>
              <small>
                <Link href={`/dashboard/documents?job=${selected.job_id}`}>
                  View shared project documents →
                </Link>
              </small>
            </p>
          </div>
        </div>
      )}
    </>
  );
}
