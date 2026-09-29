"use client";
import { useCallback, useEffect, useRef } from "react";
import Script from "next/script";
type Turnstile = {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
function provider() {
  return (window as Window & { turnstile?: Turnstile }).turnstile;
}
export function Captcha({
  siteKey,
  onToken,
  resetKey = 0,
}: {
  siteKey: string;
  onToken: (token: string) => void;
  resetKey?: number;
}) {
  const el = useRef<HTMLDivElement>(null),
    widget = useRef<string | null>(null);
  const render = useCallback(() => {
    const api = provider();
    if (api && el.current && widget.current === null)
      widget.current = api.render(el.current, {
        sitekey: siteKey,
        size: "compact",
        callback: onToken,
        "expired-callback": () => onToken(""),
        "error-callback": () => onToken(""),
      });
  }, [siteKey, onToken]);
  useEffect(() => {
    render();
    return () => {
      if (widget.current !== null) {
        provider()?.remove(widget.current);
        widget.current = null;
      }
    };
  }, [render]);
  useEffect(() => {
    if (widget.current !== null) {
      provider()?.reset(widget.current);
      onToken("");
    }
  }, [resetKey, onToken]);
  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        onReady={render}
      />
      <div ref={el} />
    </>
  );
}
