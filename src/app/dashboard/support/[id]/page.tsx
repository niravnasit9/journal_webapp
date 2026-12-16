"use client";

import { useState, useEffect, useRef } from "react";
import { useAuth } from "@/lib/firebase/authContext";
import { db } from "@/lib/firebase/config";
import { doc, collection, query, onSnapshot, addDoc, serverTimestamp, updateDoc } from "firebase/firestore";
import { SupportTicketDoc, TicketMessageDoc } from "@/lib/firebase/schema";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import toast from "react-hot-toast";

export default function UserTicketDetailPage() {
  const { id: ticketId } = useParams() as { id: string };
  const { user } = useAuth();
  const router = useRouter();

  const [ticket, setTicket] = useState<SupportTicketDoc | null>(null);
  const [messages, setMessages] = useState<TicketMessageDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [isReplying, setIsReplying] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [replyText, setReplyText] = useState("");

  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!user || !ticketId) return;

    setLoading(true);

    const ticketRef = doc(db, "support_tickets", ticketId);
    const unsubTicket = onSnapshot(ticketRef, (docSnap) => {
      if (!docSnap.exists() || docSnap.data().user_id !== user.uid) {
        toast.error("Ticket not found or unauthorized");
        router.push("/dashboard/support");
        return;
      }
      setTicket({ id: docSnap.id, ...docSnap.data() } as SupportTicketDoc);
      setLoading(false);
    });

    const q = query(collection(db, `support_tickets/${ticketId}/messages`));
    const unsubMessages = onSnapshot(q, (msgsSnap) => {
      const msgs = msgsSnap.docs.map((d) => ({ id: d.id, ...d.data() } as TicketMessageDoc));
      msgs.sort((a, b) => {
        const timeA = a.created_at ? a.created_at.toMillis() : Date.now();
        const timeB = b.created_at ? b.created_at.toMillis() : Date.now();
        return timeA - timeB;
      });
      setMessages(msgs);
    });

    return () => {
      unsubTicket();
      unsubMessages();
    };
  }, [user, ticketId, router]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !ticket || !replyText.trim() || ticket.status === "closed") return;

    try {
      setIsReplying(true);
      await addDoc(collection(db, `support_tickets/${ticket.id}/messages`), {
        ticket_id: ticket.id,
        sender_id: user.uid,
        sender_role: "user",
        message: replyText.trim(),
        created_at: serverTimestamp(),
      });

      await updateDoc(doc(db, "support_tickets", ticket.id), {
        updated_at: serverTimestamp(),
      });

      setReplyText("");
    } catch (error: any) {
      toast.error(error.message || "Failed to send reply");
    } finally {
      setIsReplying(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!ticket) return;
    const nextStatus = ticket.status === "open" ? "closed" : "open";
    try {
      setUpdatingStatus(true);
      await updateDoc(doc(db, "support_tickets", ticket.id), {
        status: nextStatus,
        updated_at: serverTimestamp(),
      });
      toast.success(nextStatus === "closed" ? "Ticket closed" : "Ticket reopened");
    } catch (err: any) {
      toast.error(err?.message || "Failed to update ticket status");
    } finally {
      setUpdatingStatus(false);
    }
  };

  if (loading) {
    return (
      <div className="w-full min-w-0 space-y-5 max-w-4xl mx-auto animate-pulse">
        <div className="h-24 rounded-2xl bg-surface border border-default" />
        <div className="h-[500px] rounded-2xl bg-surface border border-default" />
      </div>
    );
  }

  if (!ticket) return null;

  return (
    <div className="w-full min-w-0 space-y-5 animate-in fade-in font-sans max-w-4xl mx-auto pb-14">
      {/* Header */}
      <div className="rounded-2xl bg-surface border border-default p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <Link
            href="/dashboard/support"
            className="text-xs font-semibold text-secondary hover:text-primary transition-colors inline-flex items-center gap-1"
          >
            <i className="las la-arrow-left" /> Back to Support Center
          </Link>
          <div className="flex flex-wrap items-center gap-2.5 mt-2">
            <h1 className="text-lg sm:text-xl font-extrabold text-primary tracking-tight">
              {ticket.subject}
            </h1>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                ticket.status === "open"
                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                  : "bg-base text-muted border-default"
              }`}
            >
              {ticket.status}
            </span>
          </div>
          <p className="text-xs text-muted font-mono tabular-nums mt-1">
            Ticket ID: #{ticket.id}
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={updatingStatus}
          onClick={handleToggleStatus}
        >
          {ticket.status === "open" ? "Mark Resolved / Close" : "Reopen Ticket"}
        </Button>
      </div>

      {/* Conversation Thread */}
      <div className="rounded-2xl bg-surface border border-default shadow-sm overflow-hidden flex flex-col h-[65vh] min-h-[480px]">
        <div className="flex-1 p-5 sm:p-6 space-y-4 overflow-y-auto bg-base/40">
          {messages.map((msg, index) => {
            const isMe = msg.sender_role === "user";
            return (
              <div key={msg.id || index} className={`flex ${isMe ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[85%] sm:max-w-[75%] rounded-2xl p-4 ${
                    isMe
                      ? "bg-blue-600 text-white rounded-br-none shadow-sm"
                      : "bg-surface border border-default text-primary rounded-bl-none shadow-sm"
                  }`}
                >
                  <div className="flex items-center justify-between gap-4 mb-1.5">
                    <span className={`text-[11px] font-bold ${isMe ? "text-blue-100" : "text-secondary"}`}>
                      {isMe ? "You" : "Support Team"}
                    </span>
                    <span className={`text-[10px] font-mono tabular-nums ${isMe ? "text-blue-200" : "text-muted"}`}>
                      {msg.created_at ? new Date(msg.created_at.toMillis()).toLocaleString() : "Just now"}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.message}</p>
                </div>
              </div>
            );
          })}
          <div ref={messagesEndRef} />
        </div>

        {/* Reply Composer */}
        {ticket.status === "open" ? (
          <form onSubmit={handleReply} className="p-4 bg-surface border-t border-subtle">
            <div className="flex flex-col sm:flex-row gap-3 items-end">
              <textarea
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                    e.preventDefault();
                    handleReply(e);
                  }
                }}
                placeholder="Type your reply... (Ctrl+Enter to send)"
                rows={2}
                className="flex-1 w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-sm text-primary focus:outline-none focus:border-blue-500 transition-colors placeholder:text-muted resize-none"
                required
              />
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={isReplying || !replyText.trim()}
                leftIcon={<i className="las la-paper-plane text-base" />}
                className="shrink-0"
              >
                {isReplying ? "Sending..." : "Send"}
              </Button>
            </div>
          </form>
        ) : (
          <div className="p-5 bg-base/60 border-t border-subtle flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-secondary">
              <i className="las la-lock text-base text-muted" />
              <span>This ticket is marked as closed.</span>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={handleToggleStatus}>
              Reopen Ticket
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
