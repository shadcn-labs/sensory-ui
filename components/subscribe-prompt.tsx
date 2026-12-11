"use client";

import {
  IconArrowUpRight,
  IconBrandGithub,
  IconBrandX,
  IconCheck,
  IconLoader2,
  IconX,
} from "@tabler/icons-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/sensory-ui/button";
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";

const PROMPT_DELAY_MS = 15_000;
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000;
const DISMISSED_KEY = "sensory-ui:subscribe-prompt-dismissed";
const SOURCE = "sensory-ui";
const UTM = "?utm_source=sensory-ui.com";
const LATEST_ISSUE_URL = `https://www.shadcnweekly.com/issue/latest${UTM}`;
const X_SHADCN_LABS_URL = `https://x.com/shadcnlabs${UTM}`;
const GITHUB_URL = `https://github.com/shadcn-labs/sensory-ui${UTM}`;

type Status = "idle" | "loading" | "success" | "error";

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

/**
 * Site-wide, non-modal Shadcn Weekly prompt. It slides in after a short delay
 * with the site's overlay sound; only the close button or Escape dismisses it,
 * which hides it for a week. Subscribing posts to `/api/subscribe`, which
 * forwards to the central Shadcn Weekly API.
 */
export const SubscribePrompt = () => {
  const reduceMotion = useReducedMotion();
  const pathname = usePathname();
  const { playSound } = useSensoryUI();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState("");

  const dismiss = useCallback(() => {
    rememberDismissal();
    setOpen(false);
    void playSound("overlay.close");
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
        void playSound("overlay.open");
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

  useEffect(() => {
    if (!open) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        dismiss();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dismiss, open]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = email.trim();

    if (!value) {
      setStatus("error");
      setMessage("Enter your email address.");
      void playSound("notification.error");
      return;
    }

    setStatus("loading");
    setMessage("");

    try {
      const response = await fetch("/api/subscribe", {
        body: JSON.stringify({
          email: value,
          page: pathname,
          source: SOURCE,
          website,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = (await response.json().catch(() => null)) as {
        message?: string;
      } | null;
      const text = result?.message ?? "Something went wrong. Please try again.";

      if (!response.ok) {
        setStatus("error");
        setMessage(text);
        void playSound("notification.error");
        return;
      }

      setStatus("success");
      setMessage(text);
      setEmail("");
      rememberDismissal();
      void playSound("notification.success");
    } catch {
      setStatus("error");
      setMessage("Network error. Please try again.");
      void playSound("notification.error");
    }
  };

  return (
    <AnimatePresence>
      {open ? (
        <motion.dialog
          animate={{ opacity: 1, scale: 1, y: 0 }}
          aria-describedby="subscribe-prompt-description"
          aria-labelledby="subscribe-prompt-title"
          className="fixed right-4 bottom-4 left-auto z-50 m-0 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] flex-col gap-3 overflow-y-auto rounded-2xl border bg-popover p-4 text-popover-foreground shadow-xl sm:right-6 sm:bottom-6 sm:max-h-[calc(100dvh-3rem)] sm:w-[22rem] print:hidden"
          exit={
            reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 16 }
          }
          initial={
            reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 24 }
          }
          open
          transition={
            reduceMotion
              ? { duration: 0.15 }
              : { damping: 30, stiffness: 380, type: "spring" }
          }
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <span className="font-medium text-muted-foreground text-xs uppercase tracking-wider">
                Shadcn Weekly
              </span>
              <h2
                className="text-balance font-serif text-2xl leading-tight tracking-tight"
                id="subscribe-prompt-title"
              >
                The best of shadcn, every Monday
              </h2>
            </div>
            <Button
              aria-label="Dismiss"
              className="-mt-1 -mr-1 shrink-0"
              onClick={dismiss}
              size="icon"
              sound={false}
              type="button"
              variant="ghost"
            >
              <IconX aria-hidden="true" className="size-4" />
            </Button>
          </div>

          <p
            className="text-pretty text-muted-foreground text-sm"
            id="subscribe-prompt-description"
          >
            News, tutorials, projects, and tools from the ecosystem. Free, every
            Monday, no spam.
          </p>

          <a
            className="inline-flex w-fit items-center gap-1 font-medium text-muted-foreground text-xs transition-colors hover:text-foreground"
            href={LATEST_ISSUE_URL}
            rel="noreferrer"
            target="_blank"
          >
            Read the latest issue
            <IconArrowUpRight aria-hidden="true" className="size-3" />
          </a>

          {status === "success" ? (
            <output className="flex flex-col gap-1 rounded-lg bg-muted/60 p-3">
              <span className="flex items-center gap-1.5 font-medium text-sm">
                <IconCheck aria-hidden="true" className="size-4 text-primary" />
                Check your inbox
              </span>
              <span className="text-muted-foreground text-sm">{message}</span>
            </output>
          ) : (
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
              <div className="flex items-center gap-2">
                <Input
                  aria-invalid={status === "error"}
                  aria-label="Email address"
                  autoComplete="email"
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
                  placeholder="you@example.com"
                  required
                  type="email"
                  value={email}
                />
                <Button
                  className="shrink-0"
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
                      Joining
                    </>
                  ) : (
                    "Subscribe"
                  )}
                </Button>
              </div>
              {status === "error" && message ? (
                <p className="text-destructive text-xs" role="alert">
                  {message}
                </p>
              ) : null}
            </form>
          )}

          <div className="flex gap-2">
            <Button
              asChild
              className="flex-1 justify-center"
              size="sm"
              variant="outline"
            >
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
            <Button
              asChild
              className="flex-1 justify-center"
              size="sm"
              variant="outline"
            >
              <a
                aria-label="Star sensory-ui on GitHub"
                href={GITHUB_URL}
                rel="noreferrer"
                target="_blank"
              >
                <IconBrandGithub aria-hidden="true" className="size-3.5" />
                Star
              </a>
            </Button>
          </div>
        </motion.dialog>
      ) : null}
    </AnimatePresence>
  );
};
