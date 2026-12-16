"use client";

import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/lib/firebase/authContext";
import { db } from "@/lib/firebase/config";
import { collection, query, where, onSnapshot, addDoc, serverTimestamp } from "firebase/firestore";
import { SupportTicketDoc } from "@/lib/firebase/schema";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import toast from "react-hot-toast";

const TICKET_TOPICS = [
  "Account Sync / MT5",
  "Billing & Subscription",
  "Broker CSV Import",
  "Bug Report",
  "General Question",
] as const;

export default function UserSupportPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [tickets, setTickets] = useState<SupportTicketDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "open" | "closed">("all");

  // New ticket form
  const [topic, setTopic] = useState<string>(TICKET_TOPICS[0]);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!user) return;

    setLoading(true);
    const q = query(
      collection(db, "support_tickets"),
      where("user_id", "==", user.uid)
    );

    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const fetched = snap.docs.map((d) => ({ id: d.id, ...d.data() } as SupportTicketDoc));
        fetched.sort((a, b) => (b.updated_at?.toMillis?.() || 0) - (a.updated_at?.toMillis?.() || 0));
        setTickets(fetched);
        setLoading(false);
      },
      (error) => {
        console.error("Failed to fetch tickets", error);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [user]);

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !subject.trim() || !message.trim()) return;

    try {
      setIsSubmitting(true);
      const formattedSubject = `[${topic}] ${subject.trim()}`;
      const ticketRef = await addDoc(collection(db, "support_tickets"), {
        user_id: user.uid,
        user_email: user.email,
        subject: formattedSubject,
        status: "open",
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });

      await addDoc(collection(db, `support_tickets/${ticketRef.id}/messages`), {
        ticket_id: ticketRef.id,
        sender_id: user.uid,
        sender_role: "user",
        message: message.trim(),
        created_at: serverTimestamp(),
      });

      toast.success("Support ticket created!");
      setIsModalOpen(false);
      setSubject("");
      setMessage("");
      router.push(`/dashboard/support/${ticketRef.id}`);
    } catch (error: any) {
      toast.error(error.message || "Failed to create ticket");
    } finally {
      setIsSubmitting(false);
    }
  };

  const stats = useMemo(() => {
    const open = tickets.filter((t) => t.status === "open").length;
    const closed = tickets.length - open;
    return { total: tickets.length, open, closed };
  }, [tickets]);

  const filteredTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tickets.filter((t) => {
      const matchStatus = statusFilter === "all" || t.status === statusFilter;
      const matchQuery =
        !q ||
        t.subject.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q);
      return matchStatus && matchQuery;
    });
  }, [tickets, statusFilter, searchQuery]);

  return (
    <div className="w-full min-w-0 space-y-5 max-w-6xl mx-auto animate-in fade-in font-sans pb-14">
      {/* Header Banner */}
      <div className="rounded-2xl bg-surface border border-default p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center shrink-0 text-blue-600 dark:text-blue-400">
            <i className="las la-life-ring text-2xl" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-primary tracking-tight">
              Support Center
            </h1>
            <p className="text-xs sm:text-sm text-secondary mt-0.5">
              Open a ticket for broker sync, billing receipts, or platform assistance.
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={() => setIsModalOpen(true)}
          leftIcon={<i className="las la-plus text-base" />}
        >
          Open New Ticket
        </Button>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-3.5">
        <div className="rounded-2xl bg-surface border border-default p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">Total Tickets</span>
          <span className="text-xl font-mono tabular-nums font-extrabold text-primary mt-1 block">
            {stats.total}
          </span>
        </div>
        <div className="rounded-2xl bg-surface border border-default p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">Open</span>
          <span className="text-xl font-mono tabular-nums font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 block">
            {stats.open}
          </span>
        </div>
        <div className="rounded-2xl bg-surface border border-default p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">Resolved</span>
          <span className="text-xl font-mono tabular-nums font-extrabold text-secondary mt-1 block">
            {stats.closed}
          </span>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="rounded-2xl bg-surface border border-default p-3 sm:p-3.5 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-between gap-2.5 shadow-sm">
        <div className="w-full sm:flex-1 sm:min-w-[200px]">
          <Input
            placeholder="Search tickets by subject or ID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            leftIcon={<i className="las la-search text-base" />}
          />
        </div>

        <div className="w-full sm:w-auto grid grid-cols-3 sm:inline-flex items-center bg-base border border-default rounded-xl p-0.5 text-xs font-semibold">
          {(["all", "open", "closed"] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg capitalize transition-colors cursor-pointer ${
                statusFilter === st
                  ? "bg-blue-600 text-white"
                  : "text-secondary hover:text-primary"
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Tickets List */}
      <Card className="overflow-hidden border-default shadow-sm">
        {loading ? (
          <div className="p-6 space-y-3 animate-pulse">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 rounded-xl bg-elevated" />
            ))}
          </div>
        ) : filteredTickets.length === 0 ? (
          <div className="p-12 text-center flex flex-col items-center space-y-3">
            <div className="w-14 h-14 bg-elevated border border-default rounded-2xl flex items-center justify-center text-muted">
              <i className="las la-inbox text-3xl" />
            </div>
            <div>
              <h3 className="text-base font-bold text-primary">
                {tickets.length > 0 ? "No Matching Tickets" : "No Support Tickets Yet"}
              </h3>
              <p className="text-xs sm:text-sm text-secondary mt-1 max-w-md">
                {tickets.length > 0
                  ? "Try clearing your search or status filter."
                  : "Have a question about an account sync, payment receipt, or feature? Start a conversation with our team."}
              </p>
            </div>
            {tickets.length > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearchQuery("");
                  setStatusFilter("all");
                }}
              >
                Reset Filters
              </Button>
            ) : (
              <Button type="button" variant="primary" size="sm" onClick={() => setIsModalOpen(true)}>
                Open New Ticket
              </Button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm border-collapse">
                <thead className="bg-elevated text-[11px] font-bold text-secondary uppercase tracking-wider border-b border-subtle">
                  <tr>
                    <th className="px-5 py-3.5">Ticket ID</th>
                    <th className="px-5 py-3.5">Subject</th>
                    <th className="px-5 py-3.5">Status</th>
                    <th className="px-5 py-3.5">Last Updated</th>
                    <th className="px-5 py-3.5 text-right">Thread</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle">
                  {filteredTickets.map((ticket) => (
                    <tr
                      key={ticket.id}
                      onClick={() => router.push(`/dashboard/support/${ticket.id}`)}
                      className="hover:bg-elevated/60 transition-colors cursor-pointer"
                    >
                      <td className="px-5 py-3.5 font-mono tabular-nums text-xs text-muted">
                        #{ticket.id.slice(0, 8)}
                      </td>
                      <td className="px-5 py-3.5 font-bold text-primary">
                        {ticket.subject}
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                            ticket.status === "open"
                              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                              : "bg-base text-muted border-default"
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${ticket.status === "open" ? "bg-emerald-500" : "bg-muted"}`} />
                          {ticket.status}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-xs font-mono tabular-nums text-secondary">
                        {ticket.updated_at ? new Date(ticket.updated_at.toMillis()).toLocaleString() : "Just now"}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <Link
                          href={`/dashboard/support/${ticket.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 px-3 py-1.5 bg-base border border-default hover:border-strong text-primary text-xs font-semibold rounded-lg transition-colors"
                        >
                          Open <i className="las la-arrow-right" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden space-y-3 p-3">
              {filteredTickets.map((ticket) => (
                <Link
                  key={ticket.id}
                  href={`/dashboard/support/${ticket.id}`}
                  className="block rounded-xl bg-base/40 border border-default p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono tabular-nums text-[11px] text-muted">
                      #{ticket.id.slice(0, 8)}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                        ticket.status === "open"
                          ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                          : "bg-base text-muted border-default"
                      }`}
                    >
                      {ticket.status}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-primary">{ticket.subject}</p>
                  <p className="text-[11px] font-mono tabular-nums text-muted">
                    {ticket.updated_at ? new Date(ticket.updated_at.toMillis()).toLocaleString() : "Just now"}
                  </p>
                </Link>
              ))}
            </div>
          </>
        )}
      </Card>

      {/* Create Ticket Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="bg-surface rounded-2xl shadow-2xl border border-default w-full max-w-lg overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center p-5 border-b border-subtle">
              <h3 className="text-lg font-bold text-primary flex items-center gap-2 tracking-tight">
                <i className="las la-life-ring text-xl text-blue-600 dark:text-blue-400" />
                Open Support Ticket
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="w-8 h-8 rounded-lg bg-base border border-default text-secondary hover:text-primary flex items-center justify-center cursor-pointer"
                aria-label="Close modal"
              >
                <i className="las la-times" />
              </button>
            </div>

            <form onSubmit={handleCreateTicket} className="p-5 sm:p-6 space-y-4">
              <div>
                <label className="block text-[11px] font-bold text-muted uppercase tracking-wider mb-1.5">
                  Topic
                </label>
                <select
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-sm font-semibold text-primary focus:outline-none focus:border-blue-500 cursor-pointer"
                >
                  {TICKET_TOPICS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-muted uppercase tracking-wider mb-1.5">
                  Subject
                </label>
                <Input
                  placeholder="e.g. Issue connecting Exness MT5 account"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  required
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-muted uppercase tracking-wider mb-1.5">
                  Details
                </label>
                <textarea
                  placeholder="Describe your issue or question in detail..."
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  rows={4}
                  className="w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-sm text-primary focus:outline-none focus:border-blue-500 transition-colors placeholder:text-muted resize-none"
                  required
                />
              </div>

              <div className="pt-2 flex justify-end gap-2.5 border-t border-subtle">
                <Button type="button" variant="outline" size="sm" onClick={() => setIsModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={isSubmitting}>
                  {isSubmitting ? "Submitting..." : "Submit Ticket"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
