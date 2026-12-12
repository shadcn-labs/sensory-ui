"use client";

import {
  IconArrowLeft,
  IconBrandGithub,
  IconBrandX,
  IconCheck,
  IconChevronRight,
  IconLoader2,
  IconX,
} from "@tabler/icons-react";
import type { Variants } from "motion/react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/sensory-ui/button";
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import { cn } from "@/lib/utils";

const PROMPT_DELAY_MS = 15_000;
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000;
const DISMISSED_KEY = "sensory-ui:subscribe-prompt-dismissed";
const SOURCE = "sensory-ui";
const UTM = "?utm_source=sensory-ui.com";
const LATEST_ISSUE_URL = `https://www.shadcnweekly.com/issue/latest${UTM}`;
const X_SHADCN_LABS_URL = `https://x.com/shadcnlabs${UTM}`;
const GITHUB_URL = `https://github.com/shadcn-labs/sensory-ui${UTM}`;

type Status = "idle" | "loading" | "success" | "error";
type View = "main" | "weekly";

const wasRecentlyDismissed = () => {
  try {
    const at = Number(localStorage.getItem(DISMISSED_KEY));
    return at > 0 && at <= Date.now() && Date.now() - at < DISMISS_MS;
  } catch {
    return false;
  }
};

const rememberDismissal = () => {
  try {
    localStorage.setItem(DISMISSED_KEY, String(Date.now()));
  } catch {
    // Storage can be unavailable; the prompt still closes for this visit.
  }
};

/** Posts to `/api/subscribe`, which forwards to the central Shadcn Weekly API. */
const subscribeToShadcnWeekly = async (input: {
  email: string;
  page: string;
  website: string;
}) => {
  try {
    const response = await fetch("/api/subscribe", {
      body: JSON.stringify({ ...input, source: SOURCE }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = (await response.json().catch(() => null)) as {
      message?: string;
    } | null;
    return {
      message: result?.message ?? "Something went wrong. Please try again.",
      ok: response.ok,
    };
  } catch {
    return { message: "Network error. Please try again.", ok: false };
  }
};

/** Shadcn Weekly's app icon: the newsletter's mark on its brand blue. */
const ShadcnWeeklyAppIcon = ({ className }: { className?: string }) => (
  <svg
    aria-hidden="true"
    className={className}
    fill="none"
    viewBox="0 0 512 512"
    xmlns="http://www.w3.org/2000/svg"
  >
    <defs>
      <linearGradient id="shadcn-weekly-app-bg" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stopColor="#41a4ff" />
        <stop offset="1" stopColor="#0082fb" />
      </linearGradient>
    </defs>
    <rect fill="url(#shadcn-weekly-app-bg)" height="512" rx="128" width="512" />
    <g
      stroke="#fff"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="32"
      transform="translate(256 256) scale(0.95) translate(-168 -124)"
    >
      <path d="M0 128 80 208" />
      <path d="M16 40 168 192 320 40" />
      <path d="M336 128 256 208" />
    </g>
  </svg>
);

/** Shadcn Weekly's brand blue, from its app icon. */
const weeklyCta =
  "border-0 bg-linear-to-b from-[#41a4ff] to-[#0082fb] text-white shadow-sm hover:brightness-110 focus-visible:ring-[#0082fb]/40";

const cornerButton =
  "text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:ring-ring absolute top-3 z-10 grid size-8 place-items-center rounded-full transition-colors outline-none focus-visible:ring-2";

/** Strong ease-out: starts fast, so the interface answers immediately. */
const easeOut = [0.23, 1, 0.32, 1] as const;

/*
 * The confirmation replaces the form and its focused Subscribe button, so it
 * takes focus itself, unless the visitor has moved on to something else on
 * the page while the request was pending.
 */
const focusOnMount = (node: HTMLElement | null) => {
  const active = document.activeElement;
  if (
    node &&
    (active === document.body || node.closest("dialog")?.contains(active))
  ) {
    node.focus({ preventScroll: true });
  }
};

/** The views slide in the direction of travel (`custom`: 1 forward, -1 back). */
const slide: Variants = {
  center: {
    filter: "blur(0px)",
    opacity: 1,
    transition: { duration: 0.28, ease: easeOut },
    x: 0,
  },
  enter: (direction: number) => ({
    filter: "blur(2px)",
    opacity: 0,
    x: direction * 40,
  }),
  exit: (direction: number) => ({
    filter: "blur(2px)",
    opacity: 0,
    transition: { duration: 0.15, ease: easeOut },
    x: direction * -40,
  }),
};

/**
 * Site-wide, non-modal "Liking sensory-ui so far?" prompt. It slides in after a
 * short delay with the site's overlay sound. The main view puts the project first (star the repo, follow
 * Shadcn Labs on X) with a Shadcn Weekly card below; the card moves the whole
 * prompt to a signup view, and back returns. Only the close button or Escape
 * on the main view dismisses it, which hides it for a week.
 */
export const SubscribePrompt = () => {
  const pathname = usePathname();
  const { playSound } = useSensoryUI();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("main");
  const [direction, setDirection] = useState(1);
  const weeklyCard = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  /*
   * The card animates to the height of the views wrapper instead of jumping.
   * The leaving view is taken out of the flow while it exits (popLayout), so
   * the wrapper is always as tall as the current view.
   */
  const [views, setViews] = useState<HTMLDivElement | null>(null);
  const [viewHeight, setViewHeight] = useState<number | "auto">("auto");

  useEffect(() => {
    if (!views) {
      return;
    }
    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        setViewHeight(entry.borderBoxSize[0]?.blockSize ?? "auto");
      }
    });
    observer.observe(views);
    return () => observer.disconnect();
  }, [views]);
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState("");

  const dismiss = useCallback(() => {
    rememberDismissal();
    setOpen(false);
    playSound("overlay.close").catch(() => undefined);
  }, [playSound]);

  useEffect(() => {
    if (wasRecentlyDismissed()) {
      return;
    }

    // Recheck at open time: another tab may have dismissed the prompt while
    // this tab's timer was pending.
    const timer = window.setTimeout(() => {
      if (!wasRecentlyDismissed()) {
        setOpen(true);
        playSound("overlay.open").catch(() => undefined);
      }
    }, PROMPT_DELAY_MS);

    const onStorage = (event: StorageEvent) => {
      if (event.key === DISMISSED_KEY && wasRecentlyDismissed()) {
        setOpen(false);
      }
    };

    window.addEventListener("storage", onStorage);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("storage", onStorage);
    };
  }, [playSound]);

  const showWeekly = () => {
    setDirection(1);
    setView("weekly");
    playSound("navigation.forward").catch(() => undefined);
  };

  const showMain = () => {
    // stay on the signup while it is sending, so its confirmation is seen
    if (status === "loading") {
      return;
    }
    setDirection(-1);
    setView("main");
    playSound("navigation.backward").catch(() => undefined);
    // focus returns to the card that opened the signup (also when Motion reuses it mid-exit)
    requestAnimationFrame(() =>
      weeklyCard.current?.focus({ preventScroll: true })
    );
    if (status === "error") {
      setStatus("idle");
      setMessage("");
    }
  };

  /* Escape goes back from the signup view, and dismisses from the main view */
  useEffect(() => {
    if (!open) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      // an Escape meant for a search box or a menu elsewhere leaves the prompt alone
      const active = document.activeElement;
      if (
        event.defaultPrevented ||
        (active &&
          active !== document.body &&
          !dialog.current?.contains(active))
      ) {
        return;
      }
      if (view === "weekly") {
        showMain();
      } else {
        dismiss();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = email.trim();

    if (!value) {
      setStatus("error");
      setMessage("Enter your email address.");
      playSound("notification.error").catch(() => undefined);
      return;
    }

    setStatus("loading");
    setMessage("");

    const result = await subscribeToShadcnWeekly({
      email: value,
      page: pathname,
      website,
    });

    if (!result.ok) {
      setStatus("error");
      setMessage(result.message);
      playSound("notification.error").catch(() => undefined);
      return;
    }

    setStatus("success");
    setMessage(result.message);
    setEmail("");
    rememberDismissal();
    playSound("notification.success").catch(() => undefined);
  };

  const main = (
    <div className="flex flex-col gap-3 p-4">
      <Image
        alt=""
        aria-hidden="true"
        className="size-6 rounded-full"
        height={256}
        src="/sensory-ui-logo-small.svg"
        width={256}
      />

      <div className="flex flex-col gap-1">
        <h2
          className="text-balance font-serif text-2xl leading-tight tracking-tight"
          id="subscribe-prompt-title"
        >
          Liking sensory-ui so far?
        </h2>
        <p
          className="text-pretty text-muted-foreground text-sm"
          id="subscribe-prompt-description"
        >
          Star the repo and follow Shadcn Labs on X for new components and
          releases.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Button asChild className="justify-center">
          <a
            aria-label="Star sensory-ui on GitHub"
            href={GITHUB_URL}
            rel="noreferrer"
            target="_blank"
          >
            <IconBrandGithub aria-hidden="true" className="size-4" />
            Star
          </a>
        </Button>
        <Button asChild className="justify-center" variant="outline">
          <a
            aria-label="Follow Shadcn Labs on X"
            href={X_SHADCN_LABS_URL}
            rel="noreferrer"
            target="_blank"
          >
            <IconBrandX aria-hidden="true" className="size-3.5" />
            Follow
          </a>
        </Button>
      </div>

      <button
        className={cn(
          weeklyCta,
          "flex w-full items-center gap-3 rounded-xl p-1.5 pr-2.5 text-left outline-none transition-[filter,scale] duration-150 ease-out focus-visible:ring-[3px] active:scale-[0.97]"
        )}
        onClick={showWeekly}
        ref={weeklyCard}
        type="button"
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-white/15">
          <ShadcnWeeklyAppIcon className="size-6 rounded-md ring-1 ring-white/30" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-semibold text-[15px] leading-tight">
            Get Shadcn Weekly
          </span>
          <span className="text-[13px] text-white/80 leading-snug">
            The best of shadcn, every Monday
          </span>
        </span>
        <IconChevronRight aria-hidden="true" className="size-4 shrink-0" />
      </button>
    </div>
  );

  const weekly = (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex h-6 items-center justify-center gap-2">
        <ShadcnWeeklyAppIcon className="size-5 shrink-0" />
        <span className="font-medium text-muted-foreground text-xs uppercase tracking-wider">
          Shadcn Weekly
        </span>
      </div>

      {status === "success" ? (
        <>
          <span className="grid size-13 place-items-center self-center rounded-full bg-[#0082fb]/10 text-[#0082fb]">
            <IconCheck aria-hidden="true" className="size-6" stroke={2.5} />
          </span>
          <output className="flex flex-col gap-1 text-center">
            <h2
              className="text-balance font-serif text-2xl leading-tight tracking-tight outline-none"
              id="subscribe-prompt-title"
              ref={focusOnMount}
              tabIndex={-1}
            >
              Thanks for subscribing!
            </h2>
            <span
              className="text-balance text-muted-foreground text-sm"
              id="subscribe-prompt-description"
            >
              We&apos;ve sent you an email to{" "}
              <strong className="font-medium text-foreground">
                confirm your address
              </strong>
              . If you don&apos;t see it, check your spam.
            </span>
          </output>
          <Button asChild className="w-full" variant="outline">
            <a href={LATEST_ISSUE_URL} rel="noreferrer" target="_blank">
              Read the latest issue
            </a>
          </Button>
        </>
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <h2
              className="text-balance font-serif text-2xl leading-tight tracking-tight"
              id="subscribe-prompt-title"
            >
              The best of shadcn, every Monday
            </h2>
            <p
              className="text-pretty text-muted-foreground text-sm"
              id="subscribe-prompt-description"
            >
              News, tutorials and tools from the ecosystem. See the{" "}
              <a
                className="font-medium underline underline-offset-4"
                href={LATEST_ISSUE_URL}
                rel="noreferrer"
                target="_blank"
              >
                latest issue
              </a>
              .
            </p>
          </div>
          <form className="flex flex-col gap-2" onSubmit={handleSubmit}>
            <input
              aria-hidden="true"
              autoComplete="off"
              className="hidden"
              name="website"
              onChange={(event) => setWebsite(event.target.value)}
              tabIndex={-1}
              type="text"
              value={website}
            />
            <Input
              aria-invalid={status === "error"}
              aria-label="Email address for Shadcn Weekly"
              autoComplete="email"
              autoFocus
              className="h-9"
              disabled={status === "loading"}
              inputMode="email"
              maxLength={254}
              name="email"
              onChange={(event) => {
                setEmail(event.target.value);
                if (status === "error") {
                  setStatus("idle");
                  setMessage("");
                }
              }}
              onInvalid={() => {
                setStatus("error");
                setMessage("");
              }}
              placeholder="you@example.com"
              required
              /* the browser's own validation blocked the submit: outline the field in red too */
              type="email"
              value={email}
            />
            <Button
              className={cn(weeklyCta, "w-full")}
              disabled={status === "loading"}
              sound="interaction.confirm"
              type="submit"
            >
              {status === "loading" ? (
                <>
                  <IconLoader2
                    aria-hidden="true"
                    className="size-4 animate-spin"
                  />
                  Subscribing
                </>
              ) : (
                "Subscribe"
              )}
            </Button>
            {/* the central API's message (already subscribed, rate limited) takes the helper's place */}
            {status === "error" && message ? (
              <p
                className="-mt-1 text-center text-destructive text-xs"
                role="alert"
              >
                {message}
              </p>
            ) : (
              <p className="-mt-1 text-center text-muted-foreground text-xs">
                Free, no spam, unsubscribe anytime.
              </p>
            )}
          </form>
        </>
      )}
    </div>
  );

  return (
    // reduced motion: Motion skips the movement and keeps the fades
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {open ? (
          <motion.dialog
            animate={{
              opacity: 1,
              scale: 1,
              transition: { duration: 0.35, ease: [0.32, 0.72, 0, 1] },
              y: 0,
            }}
            aria-describedby="subscribe-prompt-description"
            aria-labelledby="subscribe-prompt-title"
            className="fixed right-4 bottom-4 left-auto z-50 m-0 max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] overflow-y-auto overflow-x-hidden rounded-2xl border bg-popover p-0 text-popover-foreground shadow-xl sm:right-6 sm:bottom-6 sm:max-h-[calc(100dvh-3rem)] sm:w-[22rem] print:hidden"
            exit={{
              opacity: 0,
              scale: 0.98,
              transition: { duration: 0.2, ease: easeOut },
              y: 16,
            }}
            initial={{ opacity: 0, scale: 0.98, y: 24 }}
            open
            ref={dialog}
          >
            {view === "weekly" ? (
              <button
                aria-label="Back"
                className={cn(cornerButton, "left-3 disabled:opacity-50")}
                disabled={status === "loading"}
                onClick={showMain}
                type="button"
              >
                <IconArrowLeft aria-hidden="true" className="size-4" />
              </button>
            ) : null}
            <button
              aria-label="Dismiss"
              className={cn(cornerButton, "right-3")}
              onClick={dismiss}
              type="button"
            >
              <IconX aria-hidden="true" className="size-4" />
            </button>

            <motion.div
              animate={{ height: viewHeight }}
              className="relative overflow-hidden"
              initial={false}
              transition={{ duration: 0.28, ease: easeOut }}
            >
              <div className="relative" ref={setViews}>
                <AnimatePresence
                  custom={direction}
                  initial={false}
                  mode="popLayout"
                >
                  <motion.div
                    animate="center"
                    custom={direction}
                    exit="exit"
                    initial="enter"
                    key={view}
                    variants={slide}
                  >
                    {view === "main" ? main : weekly}
                  </motion.div>
                </AnimatePresence>
              </div>
            </motion.div>
          </motion.dialog>
        ) : null}
      </AnimatePresence>
    </MotionConfig>
  );
};
