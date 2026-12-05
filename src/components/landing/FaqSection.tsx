"use client";

import React, { useState } from "react";

const faqs = [
  {
    question: "Can I track both Global Forex/Crypto and Indian NSE/F&O accounts together?",
    answer:
      "Yes. ProfitPulse lets you create separate Global (USD or other currencies) and Indian Domestic (INR) portfolios inside one workspace, each with its own currency formatting, brokerage/tax handling, and analytics.",
  },
  {
    question: "How can I import my historical trades into ProfitPulse?",
    answer:
      "You can connect MetaTrader 5 accounts, upload CSV or Excel exports from major brokers, paste rows directly from a spreadsheet into the import table, or log individual trades manually with screenshots and setup tags.",
  },
  {
    question: "Does the platform calculate Indian brokerage, STT, and charges accurately?",
    answer:
      "Yes. Domestic equity, F&O, and MCX accounts support gross P&L alongside net realized P&L after brokerage, STT, exchange transaction charges, SEBI fees, and GST.",
  },
  {
    question: "What does the AI Mentor do and what languages does it support?",
    answer:
      "The AI Mentor analyzes your logged trades, win rates by session, drawdown streaks, and setup tags to surface actionable feedback. You can ask questions in English, Hindi, or Hinglish.",
  },
  {
    question: "Is there a free plan to get started?",
    answer:
      "Yes. You can create a free workspace to log trades, explore the analytics dashboard, and test the journal before upgrading for higher account limits and expanded AI Mentor usage.",
  },
];

export default function FaqSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section id="faq" className="py-20 sm:py-24 px-4 sm:px-6 lg:px-8 border-t border-subtle">
      <div className="max-w-3xl mx-auto">
        <div className="text-center mb-12">
          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-surface border border-default text-xs font-semibold text-secondary mb-4">
            <i className="las la-question-circle text-blue-600 dark:text-blue-400 text-sm" />
            Common Questions
          </span>
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-primary mb-3">
            Frequently asked questions
          </h2>
          <p className="text-base text-secondary">
            Everything you need to know about setting up your trading journal on ProfitPulse.
          </p>
        </div>

        <div className="space-y-3">
          {faqs.map((faq, index) => {
            const isOpen = openIndex === index;
            return (
              <div
                key={faq.question}
                className="rounded-xl bg-surface border border-default overflow-hidden transition-colors"
              >
                <button
                  type="button"
                  onClick={() => setOpenIndex(isOpen ? null : index)}
                  aria-expanded={isOpen}
                  className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 hover:bg-elevated/50 transition-colors cursor-pointer"
                >
                  <span className="text-sm sm:text-base font-semibold text-primary">
                    {faq.question}
                  </span>
                  <i
                    className={`las ${
                      isOpen ? "la-minus text-blue-600 dark:text-blue-400" : "la-plus text-muted"
                    } text-lg shrink-0 transition-transform`}
                  />
                </button>
                {isOpen && (
                  <div className="px-5 pb-4 pt-1 text-sm text-secondary leading-relaxed border-t border-subtle/60">
                    {faq.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
