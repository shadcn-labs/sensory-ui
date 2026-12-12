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
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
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
    return at > 0 && Date.now() - at < DISMISS_MS;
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
 * The confirmation replaces the form (and its focused Subscribe button), so it
 * takes focus itself whenever it appears: screen readers announce it and the
 * next Tab reaches "Read the latest issue". A stable function, so React calls
 * it on mount only, not on every render.
 */
const focusOnMount = (node: HTMLElement | null) => {
  node?.focus({ preventScroll: true });
};

/*
 * How the views swap: clicks slide in the direction of travel, reduced motion
 * only fades, and keyboard (Escape, Enter/Space) swaps instantly. Movement is
 * a transform, so it runs on the compositor, and a 2px blur blends the
 * overlapping views into one motion. Exits are faster than entries.
 */
type ViewMode = "slide" | "fade" | "instant";
interface ViewCustom {
  direction: number;
  mode: ViewMode;
}

const viewVariants: Variants = {
  center: ({ mode }: ViewCustom) => ({
    filter: "blur(0px)",
    opacity: 1,
    transform: "translateX(0px)",
    transition:
      mode === "slide"
        ? { duration: 0.28, ease: easeOut }
        : { duration: mode === "fade" ? 0.15 : 0 },
  }),
  enter: ({ direction, mode }: ViewCustom) =>
    mode === "slide"
      ? {
          filter: "blur(2px)",
          opacity: 0,
          transform: `translateX(${direction * 40}px)`,
        }
      : { filter: "blur(0px)", opacity: 0, transform: "translateX(0px)" },
  exit: ({ direction, mode }: ViewCustom) =>
    mode === "slide"
      ? {
          filter: "blur(2px)",
          opacity: 0,
          transform: `translateX(${direction * -40}px)`,
          transition: { duration: 0.15, ease: easeOut },
        }
      : { opacity: 0, transition: { duration: mode === "fade" ? 0.1 : 0 } },
};

/**
 * Site-wide, non-modal "Liking sensory-ui so far?" prompt. It slides in after a
 * short delay with the site's overlay sound. The main view puts the project first (star the repo, follow
 * Shadcn Labs on X) with a Shadcn Weekly card below; the card moves the whole
 * prompt to a signup view, and back returns. Only the close button or Escape
 * on the main view dismisses it, which hides it for a week.
 */
export const SubscribePrompt = () => {
  const reduceMotion = useReducedMotion();
  const pathname = usePathname();
  const { playSound } = useSensoryUI();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("main");
  const [direction, setDirection] = useState(1);
  const [viewMode, setViewMode] = useState<ViewMode>("slide");
  /* going back returns focus to the card that opened the signup */
  const [weeklyCard, setWeeklyCard] = useState<HTMLButtonElement | null>(null);
  const returnFocus = useRef(false);
  /* the signup view is held at the main view's height, so the card never resizes */
  const [mainView, setMainView] = useState<HTMLDivElement | null>(null);
  const [mainHeight, setMainHeight] = useState<number>();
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

  /* `fromKeyboard`: Escape, or a click whose `detail` is 0 (Enter/Space) */
  const viewModeFor = (fromKeyboard: boolean): ViewMode => {
    if (fromKeyboard) {
      return "instant";
    }
    return reduceMotion ? "fade" : "slide";
  };

  const showWeekly = (fromKeyboard = false) => {
    setDirection(1);
    setViewMode(viewModeFor(fromKeyboard));
    setView("weekly");
    playSound("navigation.forward").catch(() => undefined);
  };

  const showMain = (fromKeyboard = false) => {
    setDirection(-1);
    setViewMode(viewModeFor(fromKeyboard));
    returnFocus.current = true;
    setView("main");
    playSound("navigation.backward").catch(() => undefined);
    if (status === "error") {
      setStatus("idle");
      setMessage("");
    }
  };

  useEffect(() => {
    if (weeklyCard && returnFocus.current) {
      returnFocus.current = false;
      weeklyCard.focus({ preventScroll: true });
    }
  }, [weeklyCard]);

  useEffect(() => {
    if (!mainView) {
      return;
    }
    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        setMainHeight(entry.borderBoxSize[0]?.blockSize);
      }
    });
    observer.observe(mainView);
    return () => observer.disconnect();
  }, [mainView]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      if (view === "weekly") {
        showMain(true);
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
    <div className="flex flex-col gap-3 p-4" ref={setMainView}>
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
        onClick={(event) => showWeekly(event.detail === 0)}
        ref={setWeeklyCard}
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
    <div className="flex flex-col gap-3 p-4" style={{ minHeight: mainHeight }}>
      <div className="flex h-6 items-center justify-center gap-2">
        <ShadcnWeeklyAppIcon className="size-5 shrink-0" />
        <span className="font-medium text-muted-foreground text-xs uppercase tracking-wider">
          Shadcn Weekly
        </span>
      </div>

      {status === "success" ? (
        /* the confirmation takes over the view, centred in the space the form used */
        <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
          <span className="grid size-10 place-items-center rounded-full bg-[#0082fb]/10 text-[#0082fb]">
            <IconCheck aria-hidden="true" className="size-5" stroke={2.5} />
          </span>
          <output className="flex flex-col gap-1">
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
        </div>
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
    <AnimatePresence>
      {open ? (
        <motion.dialog
          animate={{
            opacity: 1,
            transform: reduceMotion ? "none" : "translateY(0px) scale(1)",
            transition: reduceMotion
              ? { duration: 0.15 }
              : { duration: 0.35, ease: [0.32, 0.72, 0, 1] },
          }}
          aria-describedby="subscribe-prompt-description"
          aria-labelledby="subscribe-prompt-title"
          className="fixed right-4 bottom-4 left-auto z-50 m-0 max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] overflow-y-auto overflow-x-hidden rounded-2xl border bg-popover p-0 text-popover-foreground shadow-xl sm:right-6 sm:bottom-6 sm:max-h-[calc(100dvh-3rem)] sm:w-[22rem] print:hidden"
          exit={
            reduceMotion
              ? { opacity: 0, transition: { duration: 0.15 } }
              : {
                  opacity: 0,
                  transform: "translateY(16px) scale(0.98)",
                  transition: { duration: 0.2, ease: easeOut },
                }
          }
          initial={
            reduceMotion
              ? { opacity: 0 }
              : { opacity: 0, transform: "translateY(24px) scale(0.98)" }
          }
          open
        >
          {view === "weekly" ? (
            <button
              aria-label="Back"
              className={cn(cornerButton, "left-3")}
              onClick={(event) => showMain(event.detail === 0)}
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

          <div className="relative overflow-hidden">
            <AnimatePresence
              custom={{ direction, mode: viewMode }}
              initial={false}
              mode="popLayout"
            >
              <motion.div
                animate="center"
                custom={{ direction, mode: viewMode }}
                exit="exit"
                initial="enter"
                key={view}
                variants={viewVariants}
              >
                {view === "main" ? main : weekly}
              </motion.div>
            </AnimatePresence>
          </div>
        </motion.dialog>
      ) : null}
    </AnimatePresence>
  );
};
