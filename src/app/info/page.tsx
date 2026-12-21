"use client";

import { useRef, useState } from "react";
import { Scan, Share } from "lucide-react";
import { ScreenHeader } from "@/shared/components/screen-header";
import { MarkPlus, MARK_PX, RAIL_STROKE_PX } from "@/shared/components/mark-plus";

const TOC = [
  ["qr", "QR & Wallet"],
  ["toolbar", "Toolbar"],
  ["portfolios", "Portfolios"],
  ["edit", "Edit"],
  ["network", "Network"],
  ["hold", "Tap & hold"],
  ["account", "Account"],
] as const;

type Section = { id: string; title: string; lines: string[] };

const SECTIONS: Section[] = [
  {
    id: "qr",
    title: "QR & Wallet",
    lines: [
      "Create a portfolio. It gets its own QR code.",
      "Show your QR code. People can scan it with the camera in ADED or their phone camera.",
      "They can tap Connect to save your card to their Network. If they are signed out, ADED asks them to Sign up or Sign in.",
      "On iPhone, tap Add to Wallet below your portfolio to keep your QR code in Apple Wallet. This code does not include a note or selfie.",
      "Open the shared card and tap Save PDF at the bottom.",
    ],
  },
  {
    id: "toolbar",
    title: "Toolbar",
    lines: [
      "A note or selfie on a portfolio goes out once, on your next scan or share. It reaches only the person you made it for.",
    ],
  },
  {
    id: "portfolios",
    title: "Portfolios",
    lines: [
      "Swipe left or right to switch portfolios.",
      "Each portfolio has its own name, photo, QR code, and link.",
      "Swipe past your last portfolio to start a new one if you have room. You can also tap + under Portfolio in Account.",
      "On your first portfolio, drag right and hold to open New contact.",
      "Tap the photo or name twice to switch between the short and full views.",
      "Hold a row or section to show the drag handles. Drag a handle to change the order, then tap Done.",
    ],
  },
  {
    id: "edit",
    title: "Edit",
    lines: [
      "Open the full portfolio and tap Edit info at the bottom.",
      "Double-tap a row or section on your full portfolio to start editing there.",
      "Tap a section's input line to add text or a link. In Files, tap + to add a file.",
      "Tap + below the last section to add a section.",
      "Tap a square to show or hide that item on this portfolio. You can reuse items from your library.",
      "Tap Save when you're done.",
      "To remove this portfolio, tap Delete, then Yes. Your library stays.",
    ],
  },
  {
    id: "network",
    title: "Network",
    lines: [
      "Network is your address book. It keeps the portfolios you scan or accept and the contacts you add yourself.",
      "Tap a name to open a portfolio or contact.",
      "Tap + to add a contact. You can type their details or use Hold to talk or Tap to scan.",
      "Use Hold to talk: keep holding, say their details, then let go.",
      "Use Tap to scan to read a QR code. To photograph a business card or name badge, open Tap to scan, then Snap.",
      "Check the details, then tap Save.",
      "After you save a contact, tap Swap when available. Choose a portfolio and send it from your email or chat app.",
      "Open an ADED card you scanned and tap Swap to share one of your portfolios back in ADED.",
      "Tap Confirm to keep a card someone sent back, or Skip to dismiss it.",
      "Search by name, role, or company. Sort by Recently added or Alphabet.",
      "An orange dot means there is a new contact or a card to review.",
    ],
  },
  {
    id: "hold",
    title: "Tap & hold",
    lines: [
      "Hold a name in Network to see its actions, such as Edit, Delete, or Swap.",
      "Hold the toolbar, then drag it next to your QR code or photo. Use the menu to choose Flat or Shadow.",
      "Hold your portfolio photo to change it, remove it, or choose Frame or Shadow.",
      "To delete a library item, hold it in Edit. Tap the red X, then Yes.",
    ],
  },
  {
    id: "account",
    title: "Account",
    lines: [
      "Use Color on to switch between color and black and white.",
      "Turn on Card view to open your portfolios in the short view.",
      "Turn on Cards shared back to you to let people send their cards back. You choose which ones to keep.",
      "Open Support to email us for help.",
      "Tap Download data to get a copy of your account data.",
    ],
  },
];

function Line({ text }: { text: string }) {
  return (
    <li className="flex gap-2 t-body text-[var(--ink)]">
      <span className="shrink-0 text-[var(--grey)]">—</span>
      <span>{text}</span>
    </li>
  );
}

function ToolbarFigure() {
  const iconSize = MARK_PX * 1.15;
  const items = [
    {
      icon: <Share size={iconSize} strokeWidth={RAIL_STROKE_PX} />,
      text: "Choose Link to share your portfolio.",
    },
    {
      icon: <Scan size={iconSize} strokeWidth={RAIL_STROKE_PX} />,
      text: "Scan another ADED card to save it to Network.",
    },
    {
      icon: <MarkPlus size={23} />,
      text: "Add a note or selfie to your next scan or share.",
    },
    {
      icon: <span className="t-caps text-[15px] font-light leading-none tracking-[0.14em]">1/3</span>,
      text: "See which portfolio is open. Tap to go to the next one.",
    },
  ];

  return (
    <ul>
      {items.map(({ icon, text }) => (
        <li key={text} className="grid grid-cols-[var(--gutter)_minmax(0,1fr)] gap-x-3">
          <span aria-hidden className="flex items-center justify-center bg-sky text-[var(--ink)]">
            {icon}
          </span>
          <span className="py-2 t-body text-[var(--ink)]">{text}</span>
        </li>
      ))}
    </ul>
  );
}

export default function InfoPage() {
  const [open, setOpen] = useState<string>(TOC[0][0]);
  const scrollerRef = useRef<HTMLDivElement>(null);

  const go = (id: string) => {
    setOpen(id);
    const root = scrollerRef.current;
    const target = root?.querySelector<HTMLElement>(`#${id}`);
    const heading = target?.querySelector<HTMLElement>("h2") ?? target;
    if (!root || !heading) return;
    const top = heading.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    root.scrollTo({ top: Math.max(0, top), behavior: reduce ? "auto" : "smooth" });
  };

  return (
    <main className="compass-main flex h-dvh flex-col overflow-hidden bg-white px-[var(--gutter)] text-[var(--ink)]">
      <ScreenHeader title="User Guide" fallbackHref="/main" />
      <div className="grid shrink-0 grid-cols-3 gap-1.5 pt-[18px]">
        {TOC.map(([id, label]) => {
          const on = open === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => go(id)}
              className="flex items-center justify-center border-0 px-1 text-center"
              style={{
                height: 34.2,
                background: on ? "var(--sky)" : "#fff",
                color: "var(--ink)",
                boxShadow: on ? "none" : "0 2px 8px rgba(17,17,17,0.16)",
                fontSize: 13,
                whiteSpace: "normal",
                fontWeight: 400,
                letterSpacing: "0.12em",
                lineHeight: 1.1,
                textTransform: "uppercase",
              }}
            >
              {label}
            </button>
          );
        })}
      </div>
      <div
        ref={scrollerRef}
        className="min-h-0 flex-1 overflow-y-auto pb-[max(2.5rem,env(safe-area-inset-bottom))]"
      >
        {SECTIONS.map((section, index) => (
          <section
            key={section.id}
            id={section.id}
            className={index === 0 ? "mt-8" : "mt-8 border-t border-[var(--rule)] pt-4"}
          >
            <h2
              className="text-center font-bold text-[var(--ink)]"
              style={{ fontSize: 22, lineHeight: 1.15, letterSpacing: "-0.02em" }}
            >
              {section.title}
            </h2>
            {section.id === "toolbar" ? (
              <div className="mt-4">
                <ToolbarFigure />
              </div>
            ) : null}
            <ul className="mt-3 flex flex-col gap-2">
              {section.lines.map((text) => (
                <Line key={text} text={text} />
              ))}
            </ul>
          </section>
        ))}
        <div aria-hidden className="h-[70vh] shrink-0" />
      </div>
    </main>
  );
}
